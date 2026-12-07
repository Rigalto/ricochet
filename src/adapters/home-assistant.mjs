// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * The connection to a Home Assistant of the local network, by its WebSocket API: the states of the entities, kept up
 * to date; the devices and the entities of the registries (which device each entity belongs to, its MAC or IEEE
 * address); the actions (`callService`). The values are also fields of the table `ha`, for `data-field`.
 *
 * ```javascript
 * import {secrets} from 'ricochet/ricochet.mjs'
 * import {HomeAssistant} from 'ricochet/adapters/home-assistant.mjs'
 *
 * const ha = new HomeAssistant({url: 'ws://192.168.1.20:8123/api/websocket', token: secrets.get('home-assistant')})
 * await ha.connect() // the states and the registries are read
 * ha.state('sensor.salon_temperature') // {entity_id, state: '21.5', attributes: {unit_of_measurement: '°C', …}, …}
 * const device = ha.deviceByAddress('0x00124b001ca1b846') // a Zigbee device, by its IEEE address
 * ha.deviceEntities(device.id) // ['sensor.salon_temperature', 'sensor.salon_humidity', 'sensor.salon_battery']
 * ```
 *
 * ```html
 * <span data-field="ha/sensor.salon_temperature/state"></span> °C
 * <rc-checkbox data-field="ha/switch.prise_salon/state">Prise du salon</rc-checkbox>
 * ```
 *
 * ## The connection
 *
 * - **Token**: a long-lived access token, created in the profile of the user in Home Assistant; the application keeps
 *   it in the store of secrets (`secrets`), never in an item. No login window.
 * - **`connect()`**: opens the socket, authenticates, reads the registries of the devices and of the entities, then
 *   subscribes to the states (`subscribe_entities`: all the states once, then only the changes) and to the changes of
 *   the registries; resolves when the states are known. The same steps are replayed after each reconnection.
 * - **Reconnection**: a socket closed (Home Assistant restarted, network lost, no answer to the heartbeat `ping`) is
 *   opened again after `retryDelay`, doubled at each failure up to one minute; `disconnect()` stops it. A token
 *   refused (`auth_invalid`) stops it too: state `unauthorized`.
 * - **State of the connection** (`status`): `disconnected`, `connecting`, `connected`, `unauthorized`; each change emits
 *   `homeAssistantConnection {state}`.
 *
 * A page served in HTTPS opening a `ws://` socket to the local network: the browser may refuse it (mixed content);
 * Chrome accepts a private IP address written in digits, after asking the user (access to the local network).
 *
 * ## The states
 *
 * A state is the object of Home Assistant: `{entity_id, state, attributes, last_changed, last_updated}`; `state` is
 * always a text (`'21.5'`, `'on'`, `'unavailable'`), the unit is in `attributes.unit_of_measurement`, the nature of
 * the measure in `attributes.device_class`. `states` gives them all (a `Map`), `state(id)` one of them. Each batch of
 * changes emits `homeAssistantStates {entities}` (the identifiers changed), and `fieldsChanged('ha', id)` for each one.
 *
 * ## The devices
 *
 * `devices` and `entities` are the registries of Home Assistant (`Map`s, by identifier): a device has `id`, `name`,
 * `name_by_user`, `manufacturer`, `model`, `connections` (`[['mac', '34:08:…']]`), `identifiers`
 * (`[['zha', '00:12:4b:…']]`); an entity of the registry has `entity_id`, `device_id`, `disabled_by`,
 * `entity_category`. `deviceByAddress()` finds a device by its MAC or IEEE address, written in any usual form
 * (`00:12:4b:00:1c:a1:b8:46`, `00-12-…`, `0x00124b001ca1b846`); `deviceByName()` by its name (the one given by the
 * user first); `deviceEntities()` gives the entities of a device that are not disabled. A change of the registries
 * emits `homeAssistantRegistry`.
 *
 * ## The table `ha`
 *
 * The address of a value is `ha/<entity>/<field>`: `state` for the state, or the name of an attribute
 * (`ha/cover.volet/current_position`). An attribute that is not a text is given as JSON. Changing `state` turns on or
 * off a switch, a light, a fan, an input boolean (`on`, `off`); the other fields cannot be changed (`callService()`
 * for the other actions).
 *
 * @fires {{state: string}} homeAssistantConnection - The state of the connection changed.
 * @fires {{entities: string[]}} homeAssistantStates - States changed (or were all read: every identifier).
 * @fires {{}} homeAssistantRegistry - The registries of the devices or of the entities changed.
 * @module home-assistant
 */

import {bus} from '../core/bus.mjs'
import {defineTable, fieldsChanged} from '../core/fields.mjs'

const TABLE = 'ha'
const MAX_RETRY = 60000
const TOGGLE_DOMAINS = ['switch', 'light', 'fan', 'input_boolean']

// a time of Home Assistant in seconds (compressed states) → ISO text
const isoOf = seconds => new Date(seconds * 1000).toISOString()

// a MAC or IEEE address in its usual forms
const ADDRESS = /(?:0x[0-9a-f]{16})|(?:[0-9a-f]{2}[:-]){7}[0-9a-f]{2}|(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}|(?<![0-9a-f])[0-9a-f]{16}(?![0-9a-f])/gi

/**
 * A MAC or IEEE address reduced to its hexadecimal digits, in lower case: `0x00124B…`, `00:12:4b:…` and `00-12-4B-…`
 * give the same text.
 * @param {string} address - The address.
 * @returns {string} 12 or 16 digits; `''` if it is not an address.
 */
export const normalizeAddress = address => {
  const digits = String(address ?? '').trim().toLowerCase().replace(/^0x/, '').replace(/[:-]/g, '')
  return /^([0-9a-f]{12}|[0-9a-f]{16})$/.test(digits) ? digits : ''
}

/**
 * The addresses of a device of the registry: those of its connections and of its identifiers (a Zigbee device of ZHA
 * gives its IEEE address as identifier, of Zigbee2MQTT inside its identifier), reduced (`normalizeAddress`).
 * @param {object} device - A device of the registry.
 * @returns {string[]} The addresses.
 */
export const deviceAddresses = device => {
  const texts = [...(device?.connections ?? []), ...(device?.identifiers ?? [])].map(pair => String(pair?.[1] ?? ''))
  return [...new Set(texts.flatMap(text => (text.match(ADDRESS) ?? []).map(normalizeAddress)).filter(a => a !== ''))]
}

/**
 * Applies a message of `subscribe_entities` to states: `a` (states added, in full), `c` (changes: `+` what is added
 * or changed, `-` the attributes removed), `r` (entities removed). The states are those of `get_states`.
 * @param {Map<string, object>} states - The states, changed in place.
 * @param {object} message - The event of the subscription.
 * @returns {string[]} The identifiers changed.
 */
export const applyCompressed = (states, message) => {
  const changed = []
  for (const [id, compact] of Object.entries(message?.a ?? {})) {
    const changedAt = isoOf(compact.lc ?? 0)
    states.set(id, {entity_id: id, state: compact.s, attributes: compact.a ?? {}, last_changed: changedAt,
      last_updated: compact.lu === undefined ? changedAt : isoOf(compact.lu)})
    changed.push(id)
  }
  for (const id of message?.r ?? []) {
    if (states.delete(id)) { changed.push(id) }
  }
  for (const [id, diff] of Object.entries(message?.c ?? {})) {
    const old = states.get(id)
    if (old === undefined) { continue }
    const next = {...old}
    const add = diff['+']
    const remove = diff['-']
    if (add?.a !== undefined || remove?.a !== undefined) { next.attributes = {...old.attributes} }
    if (add !== undefined) {
      if (add.s !== undefined) { next.state = add.s }
      if (add.lc !== undefined) {
        next.last_changed = next.last_updated = isoOf(add.lc)
      } else if (add.lu !== undefined) {
        next.last_updated = isoOf(add.lu)
      }
      if (add.a !== undefined) { Object.assign(next.attributes, add.a) }
    }
    for (const name of remove?.a ?? []) { delete next.attributes[name] }
    states.set(id, next)
    changed.push(id)
  }
  return changed
}

/**
 * The connection to a Home Assistant.
 */
export class HomeAssistant {
  #url
  #token
  #Socket
  #heartbeat
  #retryDelay
  #socket = null
  #state = 'disconnected'
  #next = 1
  #pending = new Map() // id → {resolve, reject}
  #handlers = new Map() // id of a subscription → handler of its events
  #states = new Map()
  #devices = new Map()
  #entities = new Map()
  #wanted = false // connect() called, disconnect() not: reconnect when closed
  #delay
  #retryTimer = null
  #pingTimer = null
  #ready = null // {resolve, reject, promise} of the connect() under way

  /**
   * @param {object} options
   * @param {string} options.url - The address of the WebSocket API (`ws://<host>:8123/api/websocket`).
   * @param {string} options.token - A long-lived access token.
   * @param {Function} [options.WebSocket] - The class of the socket (a fake one in the tests).
   * @param {number} [options.heartbeat=30000] - The time between two `ping` (ms); without `pong` until the next one,
   *   the socket is closed and opened again. 0: no heartbeat.
   * @param {number} [options.retryDelay=5000] - The first delay before opening a closed socket again (ms).
   */
  constructor ({url, token, WebSocket = globalThis.WebSocket, heartbeat = 30000, retryDelay = 5000}) {
    this.#url = url
    this.#token = token
    this.#Socket = WebSocket
    this.#heartbeat = heartbeat
    this.#retryDelay = retryDelay
    this.#delay = retryDelay
    defineTable(TABLE, {get: (id, field) => this.#getField(id, field), set: (id, field, value) => this.#setField(id, field, value)})
  }

  /** The state of the connection: `disconnected`, `connecting`, `connected` or `unauthorized`. */
  get status () { return this.#state }

  /** @returns {Map<string, object>} The states of the entities, by identifier. */
  get states () { return this.#states }

  /** @returns {Map<string, object>} The devices of the registry, by identifier. */
  get devices () { return this.#devices }

  /** @returns {Map<string, object>} The entities of the registry, by identifier. */
  get entities () { return this.#entities }

  /**
   * The state of an entity.
   * @param {string} id - The identifier of the entity (`sensor.salon_temperature`).
   * @returns {object|undefined} Its state.
   */
  state (id) { return this.#states.get(id) }

  /**
   * Opens the connection, and keeps it open (reconnection) until `disconnect()`.
   * @returns {Promise<void>} Resolved when the registries and the states are read; rejected if the token is refused or
   *   if the first opening fails (the reconnection goes on).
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

  /** Closes the connection, without reconnecting. */
  disconnect () {
    this.#wanted = false
    clearTimeout(this.#retryTimer)
    this.#close()
    this.#setState('disconnected')
    if (this.#ready !== null) {
      this.#ready.promise.catch(() => {})
      this.#ready.reject(new Error('Home Assistant: disconnected'))
      this.#ready = null
    }
  }

  /**
   * Sends a command and waits for its result.
   * @param {object} command - The command (`{type, …}`), without `id`.
   * @returns {Promise<*>} Its result; rejected with the error of Home Assistant.
   */
  send (command) {
    if (this.#socket === null || this.#socket.readyState !== 1) { return Promise.reject(new Error('Home Assistant: not connected')) }
    const id = this.#next++
    return new Promise((resolve, reject) => {
      this.#pending.set(id, {resolve, reject})
      this.#socket.send(JSON.stringify({...command, id}))
    })
  }

  /**
   * Calls an action of Home Assistant (`light.turn_on`…).
   * @param {string} domain - The domain (`light`).
   * @param {string} service - The action (`turn_on`).
   * @param {object} [data] - Its data (`{brightness_pct: 50}`).
   * @param {object} [target] - Its target (`{entity_id: 'light.salon'}`).
   * @returns {Promise<*>} The result.
   */
  callService (domain, service, data = {}, target = undefined) {
    return this.send({type: 'call_service', domain, service, service_data: data, ...(target === undefined ? {} : {target})})
  }

  /**
   * The device of a MAC or IEEE address.
   * @param {string} address - The address, in any usual form.
   * @returns {object|undefined} The device of the registry.
   */
  deviceByAddress (address) {
    const wanted = normalizeAddress(address)
    if (wanted === '') { return undefined }
    for (const device of this.#devices.values()) {
      if (deviceAddresses(device).includes(wanted)) { return device }
    }
    return undefined
  }

  /**
   * The device of a name: the one given by the user in Home Assistant, otherwise the one of the integration; case and
   * spaces around are ignored.
   * @param {string} name - The name.
   * @returns {object|undefined} The device of the registry.
   */
  deviceByName (name) {
    const wanted = String(name ?? '').trim().toLowerCase()
    if (wanted === '') { return undefined }
    const named = device => String(device.name_by_user ?? device.name ?? '').trim().toLowerCase()
    for (const device of this.#devices.values()) {
      if (named(device) === wanted) { return device }
    }
    return undefined
  }

  /**
   * The entities of a device that are not disabled, in the order of their identifiers.
   * @param {string} deviceId - The identifier of the device.
   * @returns {string[]} The identifiers of its entities.
   */
  deviceEntities (deviceId) {
    return [...this.#entities.values()].filter(entity => entity.device_id === deviceId && !entity.disabled_by)
      .map(entity => entity.entity_id).sort()
  }

  // ------------------------------------------------------------------ the socket

  #open () {
    this.#setState('connecting')
    let socket
    try {
      socket = new this.#Socket(this.#url)
    } catch (error) {
      this.#failed(error)
      return
    }
    this.#socket = socket
    socket.onmessage = event => this.#message(event.data)
    socket.onclose = () => { if (this.#socket === socket) { this.#lost() } }
    socket.onerror = () => {} // onclose follows
  }

  #close () {
    clearTimeout(this.#pingTimer)
    const socket = this.#socket
    this.#socket = null
    for (const {reject} of this.#pending.values()) { reject(new Error('Home Assistant: connection closed')) }
    this.#pending.clear()
    this.#handlers.clear()
    if (socket !== null) {
      socket.onclose = null
      try { socket.close() } catch {}
    }
  }

  // the socket closed: open it again later, unless disconnect() was called or the token was refused
  #lost () {
    this.#close()
    if (this.#state === 'unauthorized') { return }
    this.#setState('disconnected')
    this.#failed(new Error('Home Assistant: connection lost'))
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

  #message (data) {
    let message
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message.type === 'auth_required') {
      this.#socket.send(JSON.stringify({type: 'auth', access_token: this.#token}))
    } else if (message.type === 'auth_ok') {
      this.#start()
    } else if (message.type === 'auth_invalid') {
      this.#setState('unauthorized')
      this.#close()
      this.#failed(new Error(`Home Assistant: token refused (${message.message ?? ''})`))
    } else if (message.type === 'result' || message.type === 'pong') {
      const pending = this.#pending.get(message.id)
      if (pending === undefined) { return }
      this.#pending.delete(message.id)
      if (message.type === 'pong' || message.success) {
        pending.resolve(message.result)
      } else {
        pending.reject(new Error(`Home Assistant: ${message.error?.code ?? 'error'} ${message.error?.message ?? ''}`.trim()))
      }
    } else if (message.type === 'event') {
      this.#handlers.get(message.id)?.(message.event)
    }
  }

  // authenticated: the registries, the subscriptions, then the states
  async #start () {
    try {
      await this.#readRegistries()
      await this.#subscribe({type: 'subscribe_events', event_type: 'device_registry_updated'}, () => this.#registryChanged())
      await this.#subscribe({type: 'subscribe_events', event_type: 'entity_registry_updated'}, () => this.#registryChanged())
      // the first event gives all the states: after a reconnection, they replace those kept
      let initial = true
      await new Promise((resolve, reject) => {
        this.#subscribe({type: 'subscribe_entities'}, event => {
          if (initial) { this.#states.clear() }
          initial = false
          const changed = applyCompressed(this.#states, event)
          if (changed.length > 0) { this.#statesChanged(changed) }
          resolve()
        }).catch(reject)
      })
    } catch (error) {
      this.#lost()
      return
    }
    this.#delay = this.#retryDelay
    this.#setState('connected')
    this.#beat()
    if (this.#ready !== null) {
      this.#ready.resolve()
      this.#ready = null
    }
  }

  async #subscribe (command, handler) {
    const id = this.#next
    this.#handlers.set(id, handler)
    await this.send(command)
  }

  async #readRegistries () {
    const [devices, entities] = await Promise.all([this.send({type: 'config/device_registry/list'}),
      this.send({type: 'config/entity_registry/list'})])
    this.#devices = new Map((devices ?? []).map(device => [device.id, device]))
    this.#entities = new Map((entities ?? []).map(entity => [entity.entity_id, entity]))
  }

  async #registryChanged () {
    try {
      await this.#readRegistries()
      bus.emit('homeAssistantRegistry', {})
    } catch {}
  }

  #statesChanged (changed) {
    bus.emit('homeAssistantStates', {entities: changed})
    for (const id of changed) { fieldsChanged(TABLE, id) }
  }

  // the heartbeat: a ping, and the socket closed if the pong does not come before the next one
  #beat () {
    if (this.#heartbeat <= 0) { return }
    clearTimeout(this.#pingTimer)
    this.#pingTimer = setTimeout(async () => {
      const socket = this.#socket
      if (socket === null) { return }
      const answered = this.send({type: 'ping'}).then(() => true, () => false)
      const late = new Promise(resolve => setTimeout(() => resolve(false), this.#heartbeat))
      if (await Promise.race([answered, late])) {
        this.#beat()
      } else if (this.#socket === socket) {
        this.#lost()
      }
    }, this.#heartbeat)
  }

  #setState (state) {
    if (state === this.#state) { return }
    this.#state = state
    bus.emit('homeAssistantConnection', {state})
  }

  // ------------------------------------------------------------------ the table ha

  #getField (id, field) {
    const state = this.#states.get(id)
    if (state === undefined) { return undefined }
    if (field === 'state') { return state.state }
    const value = state.attributes?.[field]
    if (value === undefined || value === null) { return undefined }
    return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }

  async #setField (id, field, value) {
    const domain = id.split('.')[0]
    if (field !== 'state' || !TOGGLE_DOMAINS.includes(domain) || !['on', 'off', 'yes', 'no'].includes(value)) { return false }
    const on = value === 'on' || value === 'yes'
    await this.callService(domain, on ? 'turn_on' : 'turn_off', {}, {entity_id: id})
    return true
  }
}
