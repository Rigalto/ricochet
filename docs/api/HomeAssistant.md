# HomeAssistant

Class `HomeAssistant` · group `adapters` · source [`src/adapters/home-assistant.mjs`](../../src/adapters/home-assistant.mjs)

The connection to a Home Assistant.

## Methods

### constructor({url, token, WebSocket = globalThis.WebSocket, heartbeat = 30000, retryDelay = 5000})

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | object |  |  |
| `options.url` | string |  | The address of the WebSocket API (`ws://<host>:8123/api/websocket`). |
| `options.token` | string |  | A long-lived access token. |
| `options.WebSocket` | Function |  | The class of the socket (a fake one in the tests). |
| `options.heartbeat` | number | `30000` | The time between two `ping` (ms); without `pong` until the next one, the socket is closed and opened again. 0: no heartbeat. |
| `options.retryDelay` | number | `5000` | The first delay before opening a closed socket again (ms). |

### get status

The state of the connection: `disconnected`, `connecting`, `connected` or `unauthorized`.

### get states

**Returns** `Map<string, object>` The states of the entities, by identifier.

### get devices

**Returns** `Map<string, object>` The devices of the registry, by identifier.

### get entities

**Returns** `Map<string, object>` The entities of the registry, by identifier.

### state(id)

The state of an entity.

| Parameter | Type | Description |
| --- | --- | --- |
| `id` | string | The identifier of the entity (`sensor.salon_temperature`). |

**Returns** `object|undefined` Its state.

### connect()

Opens the connection, and keeps it open (reconnection) until `disconnect()`.

**Returns** `Promise<void>` Resolved when the registries and the states are read; rejected if the token is refused or
  if the first opening fails (the reconnection goes on).

### disconnect()

Closes the connection, without reconnecting.

### send(command)

Sends a command and waits for its result.

| Parameter | Type | Description |
| --- | --- | --- |
| `command` | object | The command (`{type, …}`), without `id`. |

**Returns** `Promise<*>` Its result; rejected with the error of Home Assistant.

### callService(domain, service, data = {}, target = undefined)

Calls an action of Home Assistant (`light.turn_on`…).

| Parameter | Type | Description |
| --- | --- | --- |
| `domain` | string | The domain (`light`). |
| `service` | string | The action (`turn_on`). |
| `data` | object | Its data (`{brightness_pct: 50}`). |
| `target` | object | Its target (`{entity_id: 'light.salon'}`). |

**Returns** `Promise<*>` The result.

### deviceByAddress(address)

The device of a MAC or IEEE address.

| Parameter | Type | Description |
| --- | --- | --- |
| `address` | string | The address, in any usual form. |

**Returns** `object|undefined` The device of the registry.

### deviceByName(name)

The device of a name: the one given by the user in Home Assistant, otherwise the one of the integration; case and
spaces around are ignored.

| Parameter | Type | Description |
| --- | --- | --- |
| `name` | string | The name. |

**Returns** `object|undefined` The device of the registry.

### deviceEntities(deviceId)

The entities of a device that are not disabled, in the order of their identifiers.

| Parameter | Type | Description |
| --- | --- | --- |
| `deviceId` | string | The identifier of the device. |

**Returns** `string[]` The identifiers of its entities.
