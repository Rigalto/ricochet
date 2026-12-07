// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

// tests/test-home-assistant.mjs — node tests/run.mjs HomeAssistant
// The adapter of Home Assistant: the authentication, the registries, the compressed states and their changes, the
// devices by address or by name, the table ha, the reconnection, the heartbeat; a fake server answers like Home
// Assistant behind a fake WebSocket.

import {describe, assert} from './kernel.mjs'
import {HomeAssistant, applyCompressed, deviceAddresses, normalizeAddress} from '../src/adapters/home-assistant.mjs'
import {getField, setField} from '../src/core/fields.mjs'
import {bus} from '../src/core/bus.mjs'

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

const DEVICES = [
  {id: 'd1', name: 'SNZB-02D', name_by_user: 'Capteur salon', manufacturer: 'SONOFF', connections: [['zigbee', '00:12:4b:00:1c:a1:b8:46']], identifiers: [['zha', '00:12:4b:00:1c:a1:b8:46']]},
  {id: 'd2', name: 'Prise sapin', connections: [['mac', '34:08:04:96:0f:11']], identifiers: [['tuya', 'bf3e1a']]},
  {id: 'd3', name: 'Volet', connections: [], identifiers: [['zigbee2mqtt', 'zigbee2mqtt_0x00158d0001a2b3c4']]}
]
const ENTITIES = [
  {entity_id: 'sensor.salon_temperature', device_id: 'd1'},
  {entity_id: 'sensor.salon_battery', device_id: 'd1'},
  {entity_id: 'sensor.salon_lqi', device_id: 'd1', disabled_by: 'integration'},
  {entity_id: 'switch.prise_sapin', device_id: 'd2'},
  {entity_id: 'sensor.prise_sapin_power', device_id: 'd2'}
]
const INITIAL = {a: {
  'sensor.salon_temperature': {s: '21.5', a: {device_class: 'temperature', unit_of_measurement: '°C'}, lc: 1765000000},
  'sensor.salon_battery': {s: '15', a: {device_class: 'battery', unit_of_measurement: '%'}, lc: 1765000000},
  'switch.prise_sapin': {s: 'off', a: {friendly_name: 'Prise sapin'}, lc: 1765000000, lu: 1765000100},
  'cover.volet': {s: 'open', a: {current_position: 60, supported: [1, 2]}, lc: 1765000000}
}}

// the fake server: one per test; every socket opened is noted; `token` is the token it accepts
const server = ({token = 'good', answerPing = true} = {}) => {
  const fake = {sockets: [], sent: [], subscriptions: {}, answerPing, devices: DEVICES}
  fake.WebSocket = class {
    constructor (url) {
      this.url = url
      this.readyState = 0
      fake.sockets.push(this)
      setTimeout(() => {
        this.readyState = 1
        this.receive({type: 'auth_required', ha_version: '2026.12.0'})
      })
    }

    receive (message) { this.onmessage?.({data: JSON.stringify(message)}) }

    send (text) {
      const message = JSON.parse(text)
      fake.sent.push(message)
      const answer = result => setTimeout(() => this.receive({id: message.id, type: 'result', success: true, result}))
      if (message.type === 'auth') {
        setTimeout(() => this.receive(message.access_token === token ? {type: 'auth_ok'} : {type: 'auth_invalid', message: 'Invalid access token'}))
      } else if (message.type === 'config/device_registry/list') {
        answer(fake.devices)
      } else if (message.type === 'config/entity_registry/list') {
        answer(ENTITIES)
      } else if (message.type === 'subscribe_events') {
        fake.subscriptions[message.event_type] = message.id
        answer(null)
      } else if (message.type === 'subscribe_entities') {
        fake.subscriptions.entities = message.id
        answer(null)
        setTimeout(() => this.receive({id: message.id, type: 'event', event: INITIAL}))
      } else if (message.type === 'call_service') {
        answer({context: {id: 'c1'}})
      } else if (message.type === 'ping') {
        if (fake.answerPing) { setTimeout(() => this.receive({id: message.id, type: 'pong'})) }
      }
    }

    close () {
      this.readyState = 3
      setTimeout(() => this.onclose?.({}))
    }
  }
  fake.socket = () => fake.sockets.at(-1)
  fake.event = (name, event) => fake.socket().receive({id: fake.subscriptions[name], type: 'event', event})
  return fake
}

const listen = names => {
  const seen = []
  for (const name of names) { bus.on(name, payload => seen.push([name, payload])) }
  return seen
}

await describe('HomeAssistant — addresses', async () => {
  assert('an address reduced to its digits', normalizeAddress('00:12:4B:00:1C:A1:B8:46') === '00124b001ca1b846' &&
    normalizeAddress('0x00124b001ca1b846') === '00124b001ca1b846' && normalizeAddress('34-08-04-96-0F-11') === '34080496 0f11'.replace(' ', ''))
  assert('… not an address: empty', normalizeAddress('') === '' && normalizeAddress('12:34') === '' && normalizeAddress(undefined) === '')
  assert('the addresses of a device: connections and identifiers (ZHA, Zigbee2MQTT)', deviceAddresses(DEVICES[0]).join() === '00124b001ca1b846' &&
    deviceAddresses(DEVICES[1]).join() === '340804960f11' && deviceAddresses(DEVICES[2]).join() === '00158d0001a2b3c4')
})

await describe('HomeAssistant — compressed states', async () => {
  const states = new Map()
  const added = applyCompressed(states, INITIAL)
  const plug = states.get('switch.prise_sapin')
  assert('added: the full state', added.length === 4 && plug.entity_id === 'switch.prise_sapin' && plug.state === 'off' &&
    plug.last_changed === new Date(1765000000000).toISOString() && plug.last_updated === new Date(1765000100000).toISOString())
  const changed = applyCompressed(states, {c: {
    'switch.prise_sapin': {'+': {s: 'on', lc: 1765000200}},
    'cover.volet': {'+': {a: {current_position: 80}}, '-': {a: ['supported']}},
    'sensor.unknown': {'+': {s: '1'}}
  }})
  assert('changed: the state and its times', changed.join() === 'switch.prise_sapin,cover.volet' && states.get('switch.prise_sapin').state === 'on' &&
    states.get('switch.prise_sapin').last_updated === new Date(1765000200000).toISOString())
  assert('… attributes added and removed, a new object', states.get('cover.volet').attributes.current_position === 80 &&
    !('supported' in states.get('cover.volet').attributes) && INITIAL.a['cover.volet'].a.current_position === 60)
  assert('removed', applyCompressed(states, {r: ['cover.volet']}).join() === 'cover.volet' && !states.has('cover.volet'))
})

await describe('HomeAssistant — connection, registries, states', async () => {
  const fake = server()
  const seen = listen(['homeAssistantConnection', 'homeAssistantStates', 'fieldsChanged', 'homeAssistantRegistry'])
  const ha = new HomeAssistant({url: 'ws://192.168.1.20:8123/api/websocket', token: 'good', WebSocket: fake.WebSocket, heartbeat: 0})
  assert('not connected yet', ha.status === 'disconnected')
  await ha.connect()
  assert('connected: authenticated with the token', ha.status === 'connected' && fake.sent[0].type === 'auth' && fake.sent[0].access_token === 'good' &&
    fake.socket().url === 'ws://192.168.1.20:8123/api/websocket')
  assert('the states of connection', seen.filter(([n]) => n === 'homeAssistantConnection').map(([, p]) => p.state).join() === 'connecting,connected')
  assert('the registries and the states', ha.devices.size === 3 && ha.entities.size === 5 && ha.states.size === 4 && ha.state('sensor.salon_temperature').state === '21.5')
  assert('the states told: an event, and fieldsChanged for each', seen.some(([n, p]) => n === 'homeAssistantStates' && p.entities.length === 4) &&
    seen.filter(([n, p]) => n === 'fieldsChanged' && p.table === 'ha').length === 4)
  assert('a device by its address, in any form', ha.deviceByAddress('0x00124B001CA1B846')?.id === 'd1' && ha.deviceByAddress('34:08:04:96:0F:11')?.id === 'd2' &&
    ha.deviceByAddress('00-15-8d-00-01-a2-b3-c4')?.id === 'd3' && ha.deviceByAddress('aa:bb:cc:dd:ee:ff') === undefined && ha.deviceByAddress('') === undefined)
  assert('a device by its name (the user\'s first)', ha.deviceByName(' capteur salon ')?.id === 'd1' && ha.deviceByName('Prise sapin')?.id === 'd2' &&
    ha.deviceByName('SNZB-02D') === undefined)
  assert('the entities of a device, not disabled', ha.deviceEntities('d1').join() === 'sensor.salon_battery,sensor.salon_temperature' && ha.deviceEntities('dx').length === 0)

  seen.length = 0
  fake.event('entities', {c: {'sensor.salon_temperature': {'+': {s: '22.1', lc: 1765000300}}}})
  await tick()
  assert('a change: the state, the event, the field', ha.state('sensor.salon_temperature').state === '22.1' &&
    seen.some(([n, p]) => n === 'homeAssistantStates' && p.entities.join() === 'sensor.salon_temperature') &&
    seen.some(([n, p]) => n === 'fieldsChanged' && p.table === 'ha' && p.record === 'sensor.salon_temperature'))

  fake.devices = [...DEVICES, {id: 'd4', name: 'Nouveau', connections: [], identifiers: []}]
  fake.event('device_registry_updated', {event_type: 'device_registry_updated', data: {action: 'create', device_id: 'd4'}})
  await tick(5)
  assert('the registries read again when they change', ha.devices.has('d4') && seen.some(([n]) => n === 'homeAssistantRegistry'))
  fake.devices = DEVICES

  assert('the table ha: the state, an attribute (an object as JSON), unknown', getField('ha/sensor.salon_temperature/state') === '22.1' &&
    getField('ha/sensor.salon_temperature/unit_of_measurement') === '°C' && getField('ha/cover.volet/supported') === '[1,2]' &&
    getField('ha/sensor.absent/state') === undefined && getField('ha/cover.volet/absent') === undefined)
  fake.sent.length = 0
  const on = await setField('ha/switch.prise_sapin/state', 'on')
  const call = fake.sent.find(m => m.type === 'call_service')
  assert('a switch turned on through the table', on && call.domain === 'switch' && call.service === 'turn_on' && call.target.entity_id === 'switch.prise_sapin')
  const refused = await setField('ha/sensor.salon_temperature/state', '30')
  assert('… a sensor cannot be changed', !refused && !fake.sent.some(m => m.type === 'call_service' && m.domain === 'sensor'))
  await ha.callService('light', 'turn_on', {brightness_pct: 50}, {entity_id: 'light.salon'})
  const light = fake.sent.at(-1)
  assert('an action', light.type === 'call_service' && light.domain === 'light' && light.service_data.brightness_pct === 50 && light.target.entity_id === 'light.salon')
  ha.disconnect()
  assert('disconnected', ha.status === 'disconnected')
  await tick(5)
  assert('… and not opened again', fake.sockets.length === 1)
})

await describe('HomeAssistant — reconnection, heartbeat, token refused', async () => {
  const fake = server()
  const ha = new HomeAssistant({url: 'ws://ha/api/websocket', token: 'good', WebSocket: fake.WebSocket, heartbeat: 0, retryDelay: 10})
  await ha.connect()
  fake.socket().close() // Home Assistant restarted
  await tick(2)
  assert('the socket closed: disconnected', ha.status === 'disconnected')
  await tick(40)
  assert('… opened again after the delay, the states read again', ha.status === 'connected' && fake.sockets.length === 2 && ha.states.size === 4 &&
    ha.state('sensor.salon_temperature').state === '21.5')
  ha.disconnect()

  const silent = server({answerPing: false})
  const beating = new HomeAssistant({url: 'ws://ha/api/websocket', token: 'good', WebSocket: silent.WebSocket, heartbeat: 15, retryDelay: 10})
  await beating.connect()
  await tick(45)
  assert('no pong: the socket closed and opened again', silent.sockets.length >= 2 && silent.sent.some(m => m.type === 'ping'))
  beating.disconnect()

  const strict = server({token: 'other'})
  const refused = new HomeAssistant({url: 'ws://ha/api/websocket', token: 'bad', WebSocket: strict.WebSocket, heartbeat: 0, retryDelay: 5})
  let error = null
  await refused.connect().catch(e => { error = e })
  await tick(20)
  assert('a token refused: unauthorized, no reconnection', refused.status === 'unauthorized' && /token refused/.test(error?.message) && strict.sockets.length === 1)
  refused.disconnect()
})
