// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * The connection to an MQTT broker (Mosquitto…) from the browser: MQTT 3.1.1 over WebSocket, written without any
 * dependency. The application gives the topic filters it wants to follow; the messages that match them are emitted on
 * the bus (and so recorded in the timeline, as every event); it can also publish.
 *
 * ```javascript
 * import {secrets} from 'ricochet/ricochet.mjs'
 * import {Mqtt} from 'ricochet/adapters/mqtt.mjs'
 *
 * const mqtt = new Mqtt({url: 'wss://broker.example.net:8081', username: 'sweethome', password: secrets.get('mqtt')})
 * mqtt.setSubscriptions(['zigbee2mqtt/Salon thermomètre', 'zigbee2mqtt/+/availability'])
 * await mqtt.connect()
 * // bus: mqttMessage {topic: 'zigbee2mqtt/Salon thermomètre', payload: '{"temperature":21.5,…}', retained: true}
 * mqtt.publish('zigbee2mqtt/Salon radiateur/set', '{"state":"ON"}')
 * ```
 *
 * ## The connection
 *
 * - **Address**: `wss://…` (or `ws://…` from a page served in HTTP); the socket asks for the sub-protocol `mqtt`. A
 *   page served in HTTPS can only open `wss://`: the broker is put behind a TLS proxy (`tailscale serve`, a reverse
 *   proxy) or has its own certificate.
 * - **Identification**: a user and a password, optional; the application keeps the password in the store of secrets
 *   (`secrets`), never in an item. A client identifier is drawn at random (`ricochet-xxxxxxxx`) unless given; the
 *   session is always clean: the subscriptions are sent again at each connection.
 * - **`connect()`**: opens the socket, sends `CONNECT`, waits for `CONNACK`, subscribes to the filters wanted; resolves
 *   then. **Reconnection**: a socket closed (broker restarted, network lost, no answer to `PINGREQ`) is opened again
 *   after `retryDelay`, doubled at each failure up to one minute; `disconnect()` stops it. A user or a password refused
 *   (return code 4 or 5) stops it too: state `unauthorized`.
 * - **Keep alive**: `PINGREQ` every `keepAlive` seconds when nothing was sent; without any packet from the broker until
 *   the next one, the socket is closed and opened again.
 * - **State of the connection** (`status`): `disconnected`, `connecting`, `connected`, `unauthorized`; each change emits
 *   `mqttConnection {state}`.
 *
 * ## The subscriptions
 *
 * `setSubscriptions(filters)` gives the whole list of the filters wanted (`+`: one level, `#`: all the levels below,
 * last only); connected, only the differences are sent (`SUBSCRIBE`, `UNSUBSCRIBE`). All in QoS 0: a message may be
 * lost, never repeated; enough to watch. A filter that is not valid (`validFilter`) is ignored. On subscription, the
 * broker sends at once the last message kept (`retained`) of each matching topic: the current value of a sensor.
 *
 * ## The messages
 *
 * Each message received emits `mqttMessage {topic, payload, retained}`; the payload is decoded as UTF-8 text (JSON is
 * text: the application parses it if it wants). `topicMatches(filter, topic)` tells whether a topic matches a filter,
 * to sort the messages on the application's side.
 *
 * ## Publishing
 *
 * `publish(topic, payload, {retain})`: QoS 0, the topic without wildcard (`validTopic`), the payload a text (encoded
 * as UTF-8).
 *
 * @fires {{state: string}} mqttConnection - The state of the connection changed.
 * @fires {{topic: string, payload: string, retained: boolean}} mqttMessage - A message of a subscribed topic.
 * @module mqtt
 */

import {bus} from '../core/bus.mjs'

const MAX_RETRY = 60000
const MAX_LENGTH = 65535 // the longest text of MQTT (topic, user…), in UTF-8 bytes

// the types of the packets (first 4 bits of the first byte)
const CONNECT = 1
const CONNACK = 2
const PUBLISH = 3
const PUBACK = 4
const SUBSCRIBE = 8
const SUBACK = 9
const UNSUBSCRIBE = 10
const UNSUBACK = 11
const PINGREQ = 12
const PINGRESP = 13
const DISCONNECT = 14

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * Tells whether a topic filter is valid: not empty, `+` alone in its level, `#` alone in the last level, at most
 * 65535 bytes, no null character.
 * @param {string} filter - The filter (`zigbee2mqtt/+/availability`, `homeassistant/#`).
 * @returns {boolean} True if valid.
 */
export const validFilter = filter => {
  if (typeof filter !== 'string' || filter === '' || filter.includes('\u0000')) { return false }
  if (encoder.encode(filter).length > MAX_LENGTH) { return false }
  const levels = filter.split('/')
  return levels.every((level, index) => {
    if (level === '#') { return index === levels.length - 1 }
    if (level === '+') { return true }
    return !level.includes('#') && !level.includes('+')
  })
}

/**
 * Tells whether a topic name, to publish, is valid: a valid filter without wildcard.
 * @param {string} topic - The topic (`zigbee2mqtt/Salon radiateur/set`).
 * @returns {boolean} True if valid.
 */
export const validTopic = topic => validFilter(topic) && !topic.includes('+') && !topic.includes('#')

/**
 * Tells whether a topic matches a filter, as the broker does: `+` stands for one level, `#` for all the levels below
 * (and the parent level itself); a topic beginning with `$` (`$SYS/…`) is not matched by a wildcard in first level.
 * @param {string} filter - The filter.
 * @param {string} topic - The topic of a message.
 * @returns {boolean} True if it matches.
 */
export const topicMatches = (filter, topic) => {
  const wanted = filter.split('/')
  const levels = topic.split('/')
  if (topic.startsWith('$') && (wanted[0] === '+' || wanted[0] === '#')) { return false }
  for (let i = 0; i < wanted.length; i++) {
    if (wanted[i] === '#') { return true }
    if (i >= levels.length) { return false }
    if (wanted[i] !== '+' && wanted[i] !== levels[i]) { return false }
  }
  return wanted.length === levels.length
}

// ------------------------------------------------------------------ the packets

// a text of MQTT: its length on two bytes, then its UTF-8 bytes
const text = value => {
  const bytes = encoder.encode(value)
  return [bytes.length >> 8, bytes.length & 255, ...bytes]
}

const twoBytes = value => [value >> 8, value & 255]

// a packet: the first byte, the remaining length (1 to 4 bytes, 7 bits each), the rest
const packet = (first, rest) => {
  const length = []
  let remaining = rest.length
  do {
    let byte = remaining % 128
    remaining = Math.floor(remaining / 128)
    if (remaining > 0) { byte |= 128 }
    length.push(byte)
  } while (remaining > 0)
  const bytes = new Uint8Array(1 + length.length + rest.length)
  bytes[0] = first
  bytes.set(length, 1)
  bytes.set(rest, 1 + length.length)
  return bytes
}

/**
 * The packet `CONNECT` (MQTT 3.1.1, clean session).
 * @param {object} options
 * @param {string} options.clientId - The identifier of the client.
 * @param {string} [options.username] - The user; empty: none.
 * @param {string} [options.password] - The password; empty: none (only with a user).
 * @param {number} options.keepAlive - In seconds.
 * @returns {Uint8Array} The bytes.
 */
export const connectPacket = ({clientId, username = '', password = '', keepAlive}) => {
  const user = username !== ''
  const pass = user && password !== ''
  const flags = (user ? 128 : 0) | (pass ? 64 : 0) | 2
  return packet(CONNECT << 4, [...text('MQTT'), 4, flags, ...twoBytes(keepAlive), ...text(clientId),
    ...(user ? text(username) : []), ...(pass ? text(password) : [])])
}

/**
 * The packet `PUBLISH`, QoS 0.
 * @param {string} topic - The topic.
 * @param {string} payload - The text sent.
 * @param {boolean} [retain=false] - Kept by the broker as the last value of the topic.
 * @returns {Uint8Array} The bytes.
 */
export const publishPacket = (topic, payload, retain = false) =>
  packet((PUBLISH << 4) | (retain ? 1 : 0), [...text(topic), ...encoder.encode(payload)])

/**
 * Cuts the bytes received into packets; a packet not complete yet is left for the next bytes.
 * @param {Uint8Array} bytes - The bytes received, after those left the previous time.
 * @returns {{packets: {type: number, flags: number, body: Uint8Array}[], rest: Uint8Array}} The complete packets, and
 *   the bytes left.
 */
export const readPackets = bytes => {
  const packets = []
  let start = 0
  while (start < bytes.length) {
    let length = 0
    let factor = 1
    let index = start + 1
    let complete = false
    while (index < bytes.length && index < start + 5) {
      const byte = bytes[index++]
      length += (byte & 127) * factor
      factor *= 128
      if ((byte & 128) === 0) {
        complete = true
        break
      }
    }
    if (!complete || index + length > bytes.length) { break }
    packets.push({type: bytes[start] >> 4, flags: bytes[start] & 15, body: bytes.subarray(index, index + length)})
    start = index + length
  }
  return {packets, rest: bytes.slice(start)}
}

/**
 * Reads the body of a packet `PUBLISH`.
 * @param {number} flags - The 4 low bits of its first byte (retain, QoS, dup).
 * @param {Uint8Array} body - Its body.
 * @returns {{topic: string, payload: string, retained: boolean, qos: number, id: number}} The message; `id`: its
 *   identifier (QoS 1 or 2), 0 otherwise.
 */
export const readPublish = (flags, body) => {
  const qos = (flags >> 1) & 3
  const length = (body[0] << 8) | body[1]
  const topic = decoder.decode(body.subarray(2, 2 + length))
  let index = 2 + length
  let id = 0
  if (qos > 0) {
    id = (body[index] << 8) | body[index + 1]
    index += 2
  }
  return {topic, payload: decoder.decode(body.subarray(index)), retained: (flags & 1) === 1, qos, id}
}

// ------------------------------------------------------------------ the connection

/**
 * The connection to an MQTT broker.
 */
export class Mqtt {
  #url
  #username
  #password
  #clientId
  #keepAlive
  #Socket
  #retryDelay
  #delay
  #socket = null
  #state = 'disconnected'
  #wanted = false // connect() called, disconnect() not: reconnect when closed
  #filters = new Set() // the filters wanted
  #subscribed = new Set() // the filters sent to the broker
  #next = 1 // the next packet identifier
  #rest = new Uint8Array(0)
  #retryTimer = null
  #pingTimer = null
  #heard = false // a packet came from the broker since the last ping
  #ready = null // {resolve, reject, promise} of the connect() under way

  /**
   * @param {object} options
   * @param {string} options.url - The address of the broker (`wss://host:port/path`).
   * @param {string} [options.username] - The user; empty: none.
   * @param {string} [options.password] - The password.
   * @param {string} [options.clientId] - The identifier of the client; default: drawn at random.
   * @param {number} [options.keepAlive=60] - In seconds; 0: no keep alive.
   * @param {Function} [options.WebSocket] - The class of the socket (a fake one in the tests).
   * @param {number} [options.retryDelay=5000] - The first delay before opening a closed socket again (ms).
   */
  constructor ({url, username = '', password = '', clientId = '', keepAlive = 60, WebSocket = globalThis.WebSocket, retryDelay = 5000}) {
    this.#url = url
    this.#username = username ?? ''
    this.#password = password ?? ''
    this.#clientId = clientId || `ricochet-${Math.random().toString(16).slice(2, 10).padEnd(8, '0')}`
    this.#keepAlive = keepAlive
    this.#Socket = WebSocket
    this.#retryDelay = retryDelay
    this.#delay = retryDelay
  }

  /** The state of the connection: `disconnected`, `connecting`, `connected` or `unauthorized`. */
  get status () { return this.#state }

  /** @returns {string[]} The filters wanted. */
  get subscriptions () { return [...this.#filters] }

  /**
   * Opens the connection, and keeps it open (reconnection) until `disconnect()`.
   * @returns {Promise<void>} Resolved when connected and subscribed; rejected if the user is refused or if the first
   *   opening fails (the reconnection goes on).
   */
  connect () {
    this.#wanted = true
    if (this.#state === 'connected') { return Promise.resolve() }
    if (this.#ready !== null) { return this.#ready.promise }
    const ready = {}
    ready.promise = new Promise((resolve, reject) => Object.assign(ready, {resolve, reject}))
    this.#ready = ready
    if (this.#socket === null) {
      clearTimeout(this.#retryTimer)
      this.#open()
    }
    return ready.promise
  }

  /** Closes the connection (`DISCONNECT`), without reconnecting. */
  disconnect () {
    this.#wanted = false
    clearTimeout(this.#retryTimer)
    if (this.#state === 'connected') { this.#write(packet(DISCONNECT << 4, [])) }
    this.#close()
    this.#setState('disconnected')
    if (this.#ready !== null) {
      this.#ready.promise.catch(() => {})
      this.#ready.reject(new Error('MQTT: disconnected'))
      this.#ready = null
    }
  }

  /**
   * Gives the filters to follow, all of them: connected, those removed are unsubscribed, those added subscribed.
   * The filters that are not valid are ignored.
   * @param {string[]} filters - The filters.
   */
  setSubscriptions (filters) {
    this.#filters = new Set(filters.filter(validFilter))
    if (this.#state === 'connected') { this.#sync() }
  }

  /**
   * Publishes a message, QoS 0.
   * @param {string} topic - The topic, without wildcard.
   * @param {string} payload - The text.
   * @param {object} [options]
   * @param {boolean} [options.retain=false] - Kept by the broker as the last value of the topic.
   * @returns {boolean} True if sent; false if not connected or the topic is not valid.
   */
  publish (topic, payload, {retain = false} = {}) {
    if (this.#state !== 'connected' || !validTopic(topic)) { return false }
    this.#write(publishPacket(topic, String(payload ?? ''), retain))
    return true
  }

  // ------------------------------------------------------------------ the socket

  #open () {
    this.#setState('connecting')
    let socket
    try {
      socket = new this.#Socket(this.#url, 'mqtt')
    } catch (error) {
      this.#failed(error)
      return
    }
    this.#socket = socket
    this.#rest = new Uint8Array(0)
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      if (this.#socket !== socket) { return }
      this.#write(connectPacket({clientId: this.#clientId, username: this.#username, password: this.#password,
        keepAlive: this.#keepAlive}))
    }
    socket.onmessage = event => { if (this.#socket === socket) { this.#received(event.data) } }
    socket.onclose = () => { if (this.#socket === socket) { this.#lost() } }
    socket.onerror = () => {} // onclose follows
  }

  #write (bytes) {
    if (this.#socket !== null && this.#socket.readyState === 1) { this.#socket.send(bytes) }
  }

  #close () {
    clearTimeout(this.#pingTimer)
    const socket = this.#socket
    this.#socket = null
    this.#subscribed.clear()
    if (socket !== null) {
      socket.onclose = null
      try { socket.close() } catch {}
    }
  }

  // the socket closed: open it again later, unless disconnect() was called or the user was refused
  #lost () {
    this.#close()
    if (this.#state === 'unauthorized') { return }
    this.#setState('disconnected')
    this.#failed(new Error('MQTT: connection lost'))
  }

  #failed (error) {
    this.#socket = null
    if (this.#ready !== null) {
      this.#ready.reject(error)
      this.#ready = null
    }
    if (!this.#wanted || this.#state === 'unauthorized') { return }
    clearTimeout(this.#retryTimer)
    this.#retryTimer = setTimeout(() => { if (this.#wanted && this.#socket === null) { this.#open() } }, this.#delay)
    this.#delay = Math.min(this.#delay * 2, MAX_RETRY)
  }

  #received (data) {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer ?? data)
    const all = new Uint8Array(this.#rest.length + bytes.length)
    all.set(this.#rest)
    all.set(bytes, this.#rest.length)
    const {packets, rest} = readPackets(all)
    this.#rest = rest
    this.#heard = true
    for (const {type, flags, body} of packets) {
      if (this.#socket === null) { return }
      if (type === CONNACK) {
        this.#connack(body[1])
      } else if (type === PUBLISH) {
        this.#publishReceived(flags, body)
      }
      // SUBACK, UNSUBACK, PINGRESP: nothing to do (QoS 0, the keep alive only needs a packet)
    }
  }

  #connack (code) {
    if (code === 0) {
      this.#delay = this.#retryDelay
      this.#setState('connected')
      this.#sync()
      this.#beat()
      if (this.#ready !== null) {
        this.#ready.resolve()
        this.#ready = null
      }
      return
    }
    const refused = code === 4 || code === 5
    if (refused) { this.#setState('unauthorized') }
    this.#close()
    if (!refused) { this.#setState('disconnected') }
    this.#failed(new Error(`MQTT: connection refused (code ${code})`))
  }

  #publishReceived (flags, body) {
    const {topic, payload, retained, qos, id} = readPublish(flags, body)
    if (qos === 1) { this.#write(packet(PUBACK << 4, twoBytes(id))) } // not asked for (QoS 0), answered anyway
    bus.emit('mqttMessage', {topic, payload, retained})
  }

  // the subscriptions sent to the broker made equal to those wanted
  #sync () {
    const removed = [...this.#subscribed].filter(filter => !this.#filters.has(filter))
    const added = [...this.#filters].filter(filter => !this.#subscribed.has(filter))
    if (removed.length > 0) {
      this.#write(packet((UNSUBSCRIBE << 4) | 2, [...twoBytes(this.#id()), ...removed.flatMap(text)]))
      for (const filter of removed) { this.#subscribed.delete(filter) }
    }
    if (added.length > 0) {
      this.#write(packet((SUBSCRIBE << 4) | 2, [...twoBytes(this.#id()), ...added.flatMap(filter => [...text(filter), 0])]))
      for (const filter of added) { this.#subscribed.add(filter) }
    }
  }

  // a packet identifier: 1 to 65535
  #id () {
    const id = this.#next
    this.#next = this.#next === 65535 ? 1 : this.#next + 1
    return id
  }

  // the keep alive: a PINGREQ each period; no packet from the broker during a whole period: the socket is lost
  #beat () {
    if (this.#keepAlive <= 0) { return }
    clearTimeout(this.#pingTimer)
    this.#heard = false
    const socket = this.#socket
    this.#write(packet(PINGREQ << 4, []))
    this.#pingTimer = setTimeout(() => {
      if (this.#socket !== socket) { return }
      if (this.#heard) {
        this.#beat()
      } else {
        this.#lost()
      }
    }, this.#keepAlive * 1000)
  }

  #setState (state) {
    if (state === this.#state) { return }
    this.#state = state
    bus.emit('mqttConnection', {state})
  }
}

export const MQTT_PACKET_TYPES = {CONNECT, CONNACK, PUBLISH, PUBACK, SUBSCRIBE, SUBACK, UNSUBSCRIBE, UNSUBACK, PINGREQ, PINGRESP, DISCONNECT}
