# mqtt

Module `mqtt` · group `adapters` · source [`src/adapters/mqtt.mjs`](../../src/adapters/mqtt.mjs)

The connection to an MQTT broker (Mosquitto…) from the browser: MQTT 3.1.1 over WebSocket, written without any
dependency. The application gives the topic filters it wants to follow; the messages that match them are emitted on
the bus (and so recorded in the timeline, as every event); it can also publish.

```javascript
import {secrets} from 'ricochet/ricochet.mjs'
import {Mqtt} from 'ricochet/adapters/mqtt.mjs'

const mqtt = new Mqtt({url: 'wss://broker.example.net:8081', username: 'sweethome', password: secrets.get('mqtt')})
mqtt.setSubscriptions(['zigbee2mqtt/Salon thermomètre', 'zigbee2mqtt/+/availability'])
await mqtt.connect()
// bus: mqttMessage {topic: 'zigbee2mqtt/Salon thermomètre', payload: '{"temperature":21.5,…}', retained: true}
mqtt.publish('zigbee2mqtt/Salon radiateur/set', '{"state":"ON"}')
```

## The connection

- **Address**: `wss://…` (or `ws://…` from a page served in HTTP); the socket asks for the sub-protocol `mqtt`. A
  page served in HTTPS can only open `wss://`: the broker is put behind a TLS proxy (`tailscale serve`, a reverse
  proxy) or has its own certificate.
- **Identification**: a user and a password, optional; the application keeps the password in the store of secrets
  (`secrets`), never in an item. A client identifier is drawn at random (`ricochet-xxxxxxxx`) unless given; the
  session is always clean: the subscriptions are sent again at each connection.
- **`connect()`**: opens the socket, sends `CONNECT`, waits for `CONNACK`, subscribes to the filters wanted; resolves
  then. **Reconnection**: a socket closed (broker restarted, network lost, no answer to `PINGREQ`) is opened again
  after `retryDelay`, doubled at each failure up to one minute; `disconnect()` stops it. A user or a password refused
  (return code 4 or 5) stops it too: state `unauthorized`.
- **Keep alive**: `PINGREQ` every `keepAlive` seconds when nothing was sent; without any packet from the broker until
  the next one, the socket is closed and opened again.
- **State of the connection** (`status`): `disconnected`, `connecting`, `connected`, `unauthorized`; each change emits
  `mqttConnection {state}`.

## The subscriptions

`setSubscriptions(filters)` gives the whole list of the filters wanted (`+`: one level, `#`: all the levels below,
last only); connected, only the differences are sent (`SUBSCRIBE`, `UNSUBSCRIBE`). All in QoS 0: a message may be
lost, never repeated; enough to watch. A filter that is not valid (`validFilter`) is ignored. On subscription, the
broker sends at once the last message kept (`retained`) of each matching topic: the current value of a sensor.

## The messages

Each message received emits `mqttMessage {topic, payload, retained}`; the payload is decoded as UTF-8 text (JSON is
text: the application parses it if it wants). `topicMatches(filter, topic)` tells whether a topic matches a filter,
to sort the messages on the application's side.

## Publishing

`publish(topic, payload, {retain})`: QoS 0, the topic without wildcard (`validTopic`), the payload a text (encoded
as UTF-8).

## Interface

| Kind | Name | Direction | Payload | Description |
| --- | --- | --- | --- | --- |
| event | `mqttConnection` | out | `{state: string}` | The state of the connection changed. |
| event | `mqttMessage` | out | `{topic: string, payload: string, retained: boolean}` | A message of a subscribed topic. |

## Exports

| Name | Kind | Description |
| --- | --- | --- |
| `validFilter` | function | Tells whether a topic filter is valid: not empty, `+` alone in its level, `#` alone in the last level, at most 65535 bytes, no null character. |
| `validTopic` | function | Tells whether a topic name, to publish, is valid: a valid filter without wildcard. |
| `topicMatches` | function | Tells whether a topic matches a filter, as the broker does: `+` stands for one level, `#` for all the levels below (and the parent level itself); a topic beginning with `$` (`$SYS/…`) is not matched by a wildcard in first level. |
| `connectPacket` | function | The packet `CONNECT` (MQTT 3.1.1, clean session). |
| `publishPacket` | function | The packet `PUBLISH`, QoS 0. |
| `readPackets` | function | Cuts the bytes received into packets; a packet not complete yet is left for the next bytes. |
| `readPublish` | function | Reads the body of a packet `PUBLISH`. |
| `Mqtt` | class | The connection to an MQTT broker. |
| `MQTT_PACKET_TYPES` | const |  |

## Details

### validFilter()

Tells whether a topic filter is valid: not empty, `+` alone in its level, `#` alone in the last level, at most
65535 bytes, no null character.

| Parameter | Type | Description |
| --- | --- | --- |
| `filter` | string | The filter (`zigbee2mqtt/+/availability`, `homeassistant/#`). |

**Returns** `boolean` True if valid.

### validTopic()

Tells whether a topic name, to publish, is valid: a valid filter without wildcard.

| Parameter | Type | Description |
| --- | --- | --- |
| `topic` | string | The topic (`zigbee2mqtt/Salon radiateur/set`). |

**Returns** `boolean` True if valid.

### topicMatches()

Tells whether a topic matches a filter, as the broker does: `+` stands for one level, `#` for all the levels below
(and the parent level itself); a topic beginning with `$` (`$SYS/…`) is not matched by a wildcard in first level.

| Parameter | Type | Description |
| --- | --- | --- |
| `filter` | string | The filter. |
| `topic` | string | The topic of a message. |

**Returns** `boolean` True if it matches.

### connectPacket()

The packet `CONNECT` (MQTT 3.1.1, clean session).

| Parameter | Type | Description |
| --- | --- | --- |
| `options` | object |  |
| `options.clientId` | string | The identifier of the client. |
| `options.username` | string | The user; empty: none. |
| `options.password` | string | The password; empty: none (only with a user). |
| `options.keepAlive` | number | In seconds. |

**Returns** `Uint8Array` The bytes.

### publishPacket()

The packet `PUBLISH`, QoS 0.

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `topic` | string |  | The topic. |
| `payload` | string |  | The text sent. |
| `retain` | boolean | `false` | Kept by the broker as the last value of the topic. |

**Returns** `Uint8Array` The bytes.

### readPackets()

Cuts the bytes received into packets; a packet not complete yet is left for the next bytes.

| Parameter | Type | Description |
| --- | --- | --- |
| `bytes` | Uint8Array | The bytes received, after those left the previous time. |

**Returns** `{packets: {type: number, flags: number, body: Uint8Array}[], rest: Uint8Array}` The complete packets, and
  the bytes left.

### readPublish()

Reads the body of a packet `PUBLISH`.

| Parameter | Type | Description |
| --- | --- | --- |
| `flags` | number | The 4 low bits of its first byte (retain, QoS, dup). |
| `body` | Uint8Array | Its body. |

**Returns** `{topic: string, payload: string, retained: boolean, qos: number, id: number}` The message; `id`: its
  identifier (QoS 1 or 2), 0 otherwise.
