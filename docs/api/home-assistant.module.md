# home-assistant

Module `home-assistant` · group `adapters` · source [`src/adapters/home-assistant.mjs`](../../src/adapters/home-assistant.mjs)

The connection to a Home Assistant of the local network, by its WebSocket API: the states of the entities, kept up
to date; the devices and the entities of the registries (which device each entity belongs to, its MAC or IEEE
address); the actions (`callService`). The values are also fields of the table `ha`, for `data-field`.

```javascript
import {secrets} from 'ricochet/ricochet.mjs'
import {HomeAssistant} from 'ricochet/adapters/home-assistant.mjs'

const ha = new HomeAssistant({url: 'ws://192.168.1.20:8123/api/websocket', token: secrets.get('home-assistant')})
await ha.connect() // the states and the registries are read
ha.state('sensor.salon_temperature') // {entity_id, state: '21.5', attributes: {unit_of_measurement: '°C', …}, …}
const device = ha.deviceByAddress('0x00124b001ca1b846') // a Zigbee device, by its IEEE address
ha.deviceEntities(device.id) // ['sensor.salon_temperature', 'sensor.salon_humidity', 'sensor.salon_battery']
```

```html
<span data-field="ha/sensor.salon_temperature/state"></span> °C
<rc-checkbox data-field="ha/switch.prise_salon/state">Prise du salon</rc-checkbox>
```

## The connection

- **Token**: a long-lived access token, created in the profile of the user in Home Assistant; the application keeps
  it in the store of secrets (`secrets`), never in an item. No login window.
- **`connect()`**: opens the socket, authenticates, reads the registries of the devices and of the entities, then
  subscribes to the states (`subscribe_entities`: all the states once, then only the changes) and to the changes of
  the registries; resolves when the states are known. The same steps are replayed after each reconnection.
- **Reconnection**: a socket closed (Home Assistant restarted, network lost, no answer to the heartbeat `ping`) is
  opened again after `retryDelay`, doubled at each failure up to one minute; `disconnect()` stops it. A token
  refused (`auth_invalid`) stops it too: state `unauthorized`.
- **State of the connection** (`status`): `disconnected`, `connecting`, `connected`, `unauthorized`; each change emits
  `homeAssistantConnection {state}`.

A page served in HTTPS opening a `ws://` socket to the local network: the browser may refuse it (mixed content);
Chrome accepts a private IP address written in digits, after asking the user (access to the local network).

## The states

A state is the object of Home Assistant: `{entity_id, state, attributes, last_changed, last_updated}`; `state` is
always a text (`'21.5'`, `'on'`, `'unavailable'`), the unit is in `attributes.unit_of_measurement`, the nature of
the measure in `attributes.device_class`. `states` gives them all (a `Map`), `state(id)` one of them. Each batch of
changes emits `homeAssistantStates {entities}` (the identifiers changed), and `fieldsChanged('ha', id)` for each one.

## The devices

`devices` and `entities` are the registries of Home Assistant (`Map`s, by identifier): a device has `id`, `name`,
`name_by_user`, `manufacturer`, `model`, `connections` (`[['mac', '34:08:…']]`), `identifiers`
(`[['zha', '00:12:4b:…']]`); an entity of the registry has `entity_id`, `device_id`, `disabled_by`,
`entity_category`. `deviceByAddress()` finds a device by its MAC or IEEE address, written in any usual form
(`00:12:4b:00:1c:a1:b8:46`, `00-12-…`, `0x00124b001ca1b846`); `deviceByName()` by its name (the one given by the
user first); `deviceEntities()` gives the entities of a device that are not disabled. A change of the registries
emits `homeAssistantRegistry`.

## The table `ha`

The address of a value is `ha/<entity>/<field>`: `state` for the state, or the name of an attribute
(`ha/cover.volet/current_position`). An attribute that is not a text is given as JSON. Changing `state` turns on or
off a switch, a light, a fan, an input boolean (`on`, `off`); the other fields cannot be changed (`callService()`
for the other actions).

## Interface

| Kind | Name | Direction | Payload | Description |
| --- | --- | --- | --- | --- |
| event | `homeAssistantConnection` | out | `{state: string}` | The state of the connection changed. |
| event | `homeAssistantStates` | out | `{entities: string[]}` | States changed (or were all read: every identifier). |
| event | `homeAssistantRegistry` | out | `{}` | The registries of the devices or of the entities changed. |

## Exports

| Name | Kind | Description |
| --- | --- | --- |
| `normalizeAddress` | function | A MAC or IEEE address reduced to its hexadecimal digits, in lower case: `0x00124B…`, `00:12:4b:…` and `00-12-4B-…` give the same text. |
| `deviceAddresses` | function | The addresses of a device of the registry: those of its connections and of its identifiers (a Zigbee device of ZHA gives its IEEE address as identifier, of Zigbee2MQTT inside its identifier), reduced (`normalizeAddress`). |
| `applyCompressed` | function | Applies a message of `subscribe_entities` to states: `a` (states added, in full), `c` (changes: `+` what is added or changed, `-` the attributes removed), `r` (entities removed). The states are those of `get_states`. |
| `HomeAssistant` | class | The connection to a Home Assistant. |

## Details

### normalizeAddress()

A MAC or IEEE address reduced to its hexadecimal digits, in lower case: `0x00124B…`, `00:12:4b:…` and `00-12-4B-…`
give the same text.

| Parameter | Type | Description |
| --- | --- | --- |
| `address` | string | The address. |

**Returns** `string` 12 or 16 digits; `''` if it is not an address.

### deviceAddresses()

The addresses of a device of the registry: those of its connections and of its identifiers (a Zigbee device of ZHA
gives its IEEE address as identifier, of Zigbee2MQTT inside its identifier), reduced (`normalizeAddress`).

| Parameter | Type | Description |
| --- | --- | --- |
| `device` | object | A device of the registry. |

**Returns** `string[]` The addresses.

### applyCompressed()

Applies a message of `subscribe_entities` to states: `a` (states added, in full), `c` (changes: `+` what is added
or changed, `-` the attributes removed), `r` (entities removed). The states are those of `get_states`.

| Parameter | Type | Description |
| --- | --- | --- |
| `states` | Map<string, object> | The states, changed in place. |
| `message` | object | The event of the subscription. |

**Returns** `string[]` The identifiers changed.
