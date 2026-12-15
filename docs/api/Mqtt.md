# Mqtt

Class `Mqtt` · group `adapters` · source [`src/adapters/mqtt.mjs`](../../src/adapters/mqtt.mjs)

The connection to an MQTT broker.

## Methods

### constructor({url, username = '', password = '', clientId = '', keepAlive = 60, WebSocket = globalThis.WebSocket, retryDelay = 5000})

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `options` | object |  |  |
| `options.url` | string |  | The address of the broker (`wss://host:port/path`). |
| `options.username` | string |  | The user; empty: none. |
| `options.password` | string |  | The password. |
| `options.clientId` | string |  | The identifier of the client; default: drawn at random. |
| `options.keepAlive` | number | `60` | In seconds; 0: no keep alive. |
| `options.WebSocket` | Function |  | The class of the socket (a fake one in the tests). |
| `options.retryDelay` | number | `5000` | The first delay before opening a closed socket again (ms). |

### get status

The state of the connection: `disconnected`, `connecting`, `connected` or `unauthorized`.

### get subscriptions

**Returns** `string[]` The filters wanted.

### connect()

Opens the connection, and keeps it open (reconnection) until `disconnect()`.

**Returns** `Promise<void>` Resolved when connected and subscribed; rejected if the user is refused or if the first
  opening fails (the reconnection goes on).

### disconnect()

Closes the connection (`DISCONNECT`), without reconnecting.

### setSubscriptions(filters)

Gives the filters to follow, all of them: connected, those removed are unsubscribed, those added subscribed.
The filters that are not valid are ignored.

| Parameter | Type | Description |
| --- | --- | --- |
| `filters` | string[] | The filters. |

### publish(topic, payload, {retain = false} = {})

Publishes a message, QoS 0.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `topic` | string |  | The topic, without wildcard. |
| `payload` | string |  | The text. |
| `options` | object |  |  |
| `options.retain` | boolean | `false` | Kept by the broker as the last value of the topic. |

**Returns** `boolean` True if sent; false if not connected or the topic is not valid.
