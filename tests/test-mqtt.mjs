// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

// tests/test-mqtt.mjs — node tests/run.mjs Mqtt
// The MQTT adapter: the filters and their matching, the packets (written and read, cut anywhere), the connection, the
// subscriptions kept equal to those wanted, the messages, publishing, the reconnection, the keep alive,
// a user refused; a fake broker answers behind a fake WebSocket.

import {describe, assert} from './kernel.mjs'
import {Mqtt, validFilter, validTopic, topicMatches, connectPacket, publishPacket, readPackets, readPublish,
  MQTT_PACKET_TYPES as T} from '../src/adapters/mqtt.mjs'
import {bus} from '../src/core/bus.mjs'

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))
const decoder = new TextDecoder()

// reads the texts of MQTT (length on two bytes) of a body, from an index
const texts = (body, index, count) => {
  const found = []
  for (let n = 0; n < count && index < body.length; n++) {
    const length = (body[index] << 8) | body[index + 1]
    found.push(decoder.decode(body.subarray(index + 2, index + 2 + length)))
    index += 2 + length
  }
  return found
}

// the fake broker: one per test; `code` is the return code of CONNACK; every packet received is noted
const broker = ({code = 0, answerPing = true, retained = {}} = {}) => {
  const fake = {sockets: [], packets: [], answerPing, subscribed: new Set()}
  fake.WebSocket = class {
    constructor (url, protocol) {
      this.url = url
      this.protocol = protocol
      this.readyState = 0
      fake.sockets.push(this)
      setTimeout(() => {
        this.readyState = 1
        this.onopen?.()
      })
    }

    // sends bytes to the client, in one frame
    deliver (bytes) { this.onmessage?.({data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)}) }

    send (bytes) {
      for (const {type, flags, body} of readPackets(bytes).packets) {
        fake.packets.push({type, flags, body})
        if (type === T.CONNECT) {
          setTimeout(() => this.deliver(new Uint8Array([T.CONNACK << 4, 2, 0, code])))
        } else if (type === T.SUBSCRIBE) {
          const filters = []
          let index = 2
          while (index < body.length) {
            const [filter] = texts(body, index, 1)
            filters.push(filter)
            index += 2 + new TextEncoder().encode(filter).length + 1
          }
          for (const filter of filters) { fake.subscribed.add(filter) }
          setTimeout(() => {
            this.deliver(new Uint8Array([T.SUBACK << 4, 2 + filters.length, body[0], body[1], ...filters.map(() => 0)]))
            for (const [topic, payload] of Object.entries(retained)) {
              if (filters.some(filter => topicMatches(filter, topic))) {
                const message = publishPacket(topic, payload, true)
                this.deliver(message)
              }
            }
          })
        } else if (type === T.UNSUBSCRIBE) {
          for (const filter of texts(body, 2, 100)) { fake.subscribed.delete(filter) }
        } else if (type === T.PINGREQ && fake.answerPing) {
          setTimeout(() => this.deliver(new Uint8Array([T.PINGRESP << 4, 0])))
        }
      }
    }

    close () {
      this.readyState = 3
      setTimeout(() => this.onclose?.({}))
    }
  }
  fake.socket = () => fake.sockets.at(-1)
  fake.of = type => fake.packets.filter(p => p.type === type)
  return fake
}

const listen = names => {
  const seen = []
  for (const name of names) { bus.on(name, payload => seen.push([name, payload])) }
  return seen
}

await describe('Mqtt — filters and topics', async () => {
  assert('valid filters', ['a', 'a/b', 'zigbee2mqtt/Salon thermomètre', '+', '#', 'a/+/c', 'a/#', '+/+/#', '/a', 'a//b'].every(validFilter))
  assert('not valid: empty, # not last or not alone, + not alone, not a text', !['', 'a/#/b', 'a#', 'a/b#', 'a+/b', 'a/+b', '\u0000'].some(validFilter) &&
    !validFilter(undefined) && !validFilter(12))
  assert('a topic to publish: no wildcard', validTopic('a/b/set') && !validTopic('a/+/set') && !validTopic('a/#') && !validTopic(''))
  assert('matching: exact, +, #', topicMatches('a/b', 'a/b') && !topicMatches('a/b', 'a/b/c') && topicMatches('a/+/c', 'a/x/c') &&
    !topicMatches('a/+/c', 'a/x/y/c') && topicMatches('a/#', 'a/b/c') && topicMatches('a/#', 'a') && topicMatches('#', 'a/b') &&
    !topicMatches('a/+', 'a') && topicMatches('+/+', '/a'))
  assert('… $SYS not matched by a wildcard in first level', !topicMatches('#', '$SYS/uptime') && !topicMatches('+/uptime', '$SYS/uptime') &&
    topicMatches('$SYS/#', '$SYS/uptime'))
})

await describe('Mqtt — packets', async () => {
  const connect = connectPacket({clientId: 'c1', username: 'didier', password: 'secret', keepAlive: 60})
  const [{type, body}] = readPackets(connect).packets
  assert('CONNECT: MQTT 3.1.1, user and password, clean session, keep alive, the texts', type === T.CONNECT &&
    texts(body, 0, 1)[0] === 'MQTT' && body[6] === 4 && body[7] === (128 | 64 | 2) && ((body[8] << 8) | body[9]) === 60 &&
    texts(body, 10, 3).join() === 'c1,didier,secret')
  const anonymous = readPackets(connectPacket({clientId: 'c2', keepAlive: 0})).packets[0].body
  assert('… without user: neither flag', anonymous[7] === 2 && texts(anonymous, 10, 3).join() === 'c2')
  const payload = 'é'.repeat(200) // 400 bytes: a remaining length on two bytes
  const publish = publishPacket('maison/salon', payload, true)
  const read = readPackets(publish).packets[0]
  const message = readPublish(read.flags, read.body)
  assert('PUBLISH: a long payload in UTF-8, retain', read.type === T.PUBLISH && publish[2] !== 0 && message.topic === 'maison/salon' &&
    message.payload === payload && message.retained && message.qos === 0)
  const two = new Uint8Array([...publishPacket('a', '1'), ...publishPacket('b', '2')])
  const cut = readPackets(two.subarray(0, 8))
  const end = readPackets(new Uint8Array([...cut.rest, ...two.subarray(8)]))
  assert('packets cut anywhere: the complete ones read, the rest kept', cut.packets.length === 1 && cut.rest.length > 0 &&
    end.packets.length === 1 && end.rest.length === 0 && readPublish(end.packets[0].flags, end.packets[0].body).payload === '2')
  const qos1 = new Uint8Array([(T.PUBLISH << 4) | 2, 7, 0, 1, 97, 0, 42, 104, 105])
  const one = readPublish(qos1[0] & 15, qos1.subarray(2))
  assert('PUBLISH QoS 1: its identifier', one.qos === 1 && one.id === 42 && one.topic === 'a' && one.payload === 'hi')
})

await describe('Mqtt — connection, subscriptions, messages, publishing', async () => {
  const fake = broker({retained: {'zigbee2mqtt/Salon': '{"temperature":21.5}', 'autre/topic': 'x'}})
  const seen = listen(['mqttConnection', 'mqttMessage'])
  const mqtt = new Mqtt({url: 'wss://broker:8081', username: 'didier', password: 'secret', clientId: 'test', keepAlive: 0, WebSocket: fake.WebSocket})
  mqtt.setSubscriptions(['zigbee2mqtt/+', 'a/#/b'])
  assert('the filters that are not valid ignored', mqtt.subscriptions.join() === 'zigbee2mqtt/+')
  assert('not connected: nothing published', mqtt.publish('a/b', '1') === false)
  await mqtt.connect()
  assert('connected: the sub-protocol mqtt, CONNECT sent', mqtt.status === 'connected' && fake.socket().protocol === 'mqtt' &&
    fake.socket().url === 'wss://broker:8081' && fake.of(T.CONNECT).length === 1)
  assert('the states of connection', seen.filter(([n]) => n === 'mqttConnection').map(([, p]) => p.state).join() === 'connecting,connected')
  assert('the filters subscribed at once', [...fake.subscribed].join() === 'zigbee2mqtt/+' && fake.of(T.SUBSCRIBE).length === 1)
  await tick(5)
  const messages = seen.filter(([n]) => n === 'mqttMessage').map(([, p]) => p)
  assert('the retained message of a matching topic', messages.length === 1 && messages[0].topic === 'zigbee2mqtt/Salon' &&
    messages[0].payload === '{"temperature":21.5}' && messages[0].retained === true)

  mqtt.setSubscriptions(['autre/#'])
  await tick(5)
  assert('new filters: only the differences sent', [...fake.subscribed].join() === 'autre/#' && fake.of(T.UNSUBSCRIBE).length === 1 &&
    fake.of(T.SUBSCRIBE).length === 2)
  assert('… the retained message of the new filter', seen.some(([n, p]) => n === 'mqttMessage' && p.topic === 'autre/topic'))
  mqtt.setSubscriptions(['autre/#'])
  assert('the same filters: nothing sent', fake.of(T.SUBSCRIBE).length === 2 && fake.of(T.UNSUBSCRIBE).length === 1)

  seen.length = 0
  fake.socket().deliver(new Uint8Array([...publishPacket('autre/a', '1'), ...publishPacket('autre/b', '2')]))
  assert('two messages in one frame', seen.map(([, p]) => p.payload).join() === '1,2' && seen.every(([, p]) => p.retained === false))
  const qos1 = new Uint8Array([(T.PUBLISH << 4) | 2, 7, 0, 1, 97, 0, 42, 104, 105])
  fake.socket().deliver(qos1)
  const ack = fake.of(T.PUBACK).at(-1)
  assert('a message in QoS 1: acknowledged', ack !== undefined && ((ack.body[0] << 8) | ack.body[1]) === 42)

  assert('a topic with a wildcard: not published', mqtt.publish('a/+', '1') === false)
  assert('published', mqtt.publish('zigbee2mqtt/Prise/set', '{"state":"ON"}', {retain: true}))
  const sent = fake.of(T.PUBLISH).at(-1)
  const published = readPublish(sent.flags, sent.body)
  assert('… the topic, the payload, retain', published.topic === 'zigbee2mqtt/Prise/set' && published.payload === '{"state":"ON"}' &&
    published.retained)

  mqtt.disconnect()
  assert('disconnected: DISCONNECT sent', mqtt.status === 'disconnected' && fake.of(T.DISCONNECT).length === 1)
  await tick(5)
  assert('… and not opened again', fake.sockets.length === 1)
})

await describe('Mqtt — reconnection, keep alive, user refused', async () => {
  const fake = broker()
  const mqtt = new Mqtt({url: 'wss://broker', keepAlive: 0, WebSocket: fake.WebSocket, retryDelay: 10})
  mqtt.setSubscriptions(['a/#'])
  await mqtt.connect()
  fake.socket().close() // the broker restarted
  await tick(2)
  assert('the socket closed: disconnected', mqtt.status === 'disconnected')
  await tick(40)
  assert('… opened again after the delay, subscribed again', mqtt.status === 'connected' && fake.sockets.length === 2 &&
    fake.of(T.SUBSCRIBE).length === 2)
  mqtt.disconnect()

  const silent = broker({answerPing: false})
  const beating = new Mqtt({url: 'wss://broker', keepAlive: 0.015, WebSocket: silent.WebSocket, retryDelay: 10})
  await beating.connect()
  await tick(60)
  assert('no answer to PINGREQ: the socket closed and opened again', silent.sockets.length >= 2 && silent.of(T.PINGREQ).length >= 1)
  beating.disconnect()

  const answering = broker()
  const alive = new Mqtt({url: 'wss://broker', keepAlive: 0.01, WebSocket: answering.WebSocket})
  await alive.connect()
  await tick(45)
  assert('PINGRESP: the connection kept', answering.sockets.length === 1 && answering.of(T.PINGREQ).length >= 3 && alive.status === 'connected')
  alive.disconnect()

  const strict = broker({code: 5})
  const refused = new Mqtt({url: 'wss://broker', username: 'x', password: 'bad', keepAlive: 0, WebSocket: strict.WebSocket, retryDelay: 5})
  let error = null
  await refused.connect().catch(e => { error = e })
  await tick(20)
  assert('a user refused: unauthorized, no reconnection', refused.status === 'unauthorized' && /refused \(code 5\)/.test(error?.message) &&
    strict.sockets.length === 1)
  refused.disconnect()

  const busy = broker({code: 3})
  const unavailable = new Mqtt({url: 'wss://broker', keepAlive: 0, WebSocket: busy.WebSocket, retryDelay: 10})
  unavailable.connect().catch(() => {})
  await tick(30)
  assert('the broker unavailable (code 3): tried again', busy.sockets.length >= 2 && unavailable.status !== 'unauthorized')
  unavailable.disconnect()
})
