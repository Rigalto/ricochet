# Events used by Ricochet

Ricochet emits and listens to a few events on the bus. An application may listen to the **public** events and emit
those meant for it, with the payload described below; it must not use their names for anything else. The **internal**
events belong to the kernel.

**Reserved prefix:** event names starting with `rc` (`rcInterval`, `rcConfigSave`…) are reserved for the kernel. An
application never emits nor listens to them, and does not create names with this prefix.

## Public events

| Event | Emitted by | Listened by | Payload | Use |
| --- | --- | --- | --- | --- |
| `configLoaded` | `config` (`core/config.mjs`) | the application | `{}` | The configuration items are loaded for the first time: the application can start. |
| `configRefreshed` | `config` | the application | `{}` | The configuration items are loaded again (`config.load()` called a second time): caches built from them must be rebuilt. Every item observer is called too. |
| `dropdownClose` | the application (a button inside a dropdown); `rc-dropdown` on `Escape` | `rc-dropdown` (`ui/rc-dropdown.mjs`), the application | `{}`, or `{id}` | Closes the open dropdowns: all of them, or the one whose `id` is given. |
| `driveConfigPulled` | `DriveConfigAdapter` (`adapters/drive-config.mjs`) | the application | `{ok}` | Drive was read for the configuration items (the first time in the page, or `pull()`) and the store has them (`ok: true`); or Drive could not be reached (`ok: false`, tried again later). The data read from Drive after the settings wait for it. |
| `fieldsChanged` | `setField` (`core/fields.mjs`), after the table kept or refused a change (action `data-field`); the tables of the application, through `fieldsChanged()` | the components with `data-field` (`observeField()` of `WController`), the application | `{table, record, field}`, without `field`: every field of the record, without `record`: the whole table | Fields of records changed. No value: each listener reads again what it shows (`getField`), and sorts the changes with `matchField` (patterns with `*`). |
| `googleConnected` | `googleAccount` (`adapters/google.mjs`) | the application | `{email}` | A Google account is connected: signed in, or reconnected after the expiry of its token (also in another tab). Never the token. |
| `googleExpired` | `googleAccount` | the application | `{email}` | The token of the Google account is expired: the application shows a « Reconnect » button whose click calls `googleAccount.signIn()`; the requests wait. |
| `googleDisconnected` | `googleAccount` | the application | `{revoked}` | The Google account is signed out (in this tab or another); `revoked`: the access was also withdrawn at Google. The application erases the user's data kept in this browser. |
| `homeAssistantConnection` | `HomeAssistant` (`adapters/home-assistant.mjs`) | the application | `{state}` | The state of the connection to Home Assistant changed: `disconnected`, `connecting`, `connected`, `unauthorized` (the token is refused: no reconnection). |
| `homeAssistantStates` | `HomeAssistant` | the application | `{entities}` | States of entities changed (all of them after a connection): the identifiers. `fieldsChanged('ha', id)` follows for each one. Never the token. |
| `homeAssistantRegistry` | `HomeAssistant` | the application | `{}` | The registries of the devices or of the entities of Home Assistant changed, and were read again. |
| `mqttConnection` | `Mqtt` (`adapters/mqtt.mjs`) | the application | `{state}` | The state of the connection to the MQTT broker changed: `disconnected`, `connecting`, `connected`, `unauthorized` (the user or the password is refused: no reconnection). |
| `mqttMessage` | `Mqtt` | the application | `{topic, payload, retained}` | A message of a subscribed topic; the payload is the text of the message (JSON not parsed); `retained`: the last value kept by the broker, sent at the subscription. |
| `pendingChanged` | `pendingWrites` (`core/pending.mjs`) | the application | `{total, state, sources, savedAt}` | The changes not saved yet in a remote store changed: their total, the state of the whole (`idle`, `queued`, `saving`, `offline`, `error`), each source `{count, state}`, the time of the last sending that succeeded. |
| `moduleFocus` | the application; `keyboard` when `Escape` is pressed in a module | `keyboard`, the application | `{module: string}` | A module takes the keyboard focus (`module: ''`: none). Its keys are those given to `keyboard.setModuleKeys()`. |
| `overlayChanged` | `keyboard` | `rc-floating-bar` (`ui/rc-floating.mjs`), the application | `{open: number}` | A window opened or closed above the page (dropdown, dialog, alert): `open` windows are open. The application hides what must not show above a window (floating buttons). |
| `routeChanged` | `router` (`core/router.mjs`) | the application | the route: `{path, terms, scope, …}` | The route changed. The scope of the configuration items is already set, and the module of the route loaded. A component that listens to it also receives the current route at the end of the current task. |
| `routeLoading` | `router` | the application | `{path}` | The module of a route is loading: a view can show that it is busy. |
| `routeError` | `router` | the application | `{path, error}` | The resolver or the module of a route failed; the former route stays. |
| `secretChanged` | `secrets` (`core/secrets.mjs`) | the application | `{name}` | A secret is set or removed, in this page or in another tab of the same site. The value is never in the payload: the listener reads it with `secrets.get(name)`. |
| `themeChanged` | `theme` (`ui/theme.mjs`) | the application | `{theme, scheme}` | The theme (`system`, `day`, `night`) or the setting of the computer changed; `scheme` is the one shown, `day` or `night`. For the views that draw colours themselves, such as a canvas. |

## Internal events

| Event | Use |
| --- | --- |
| `rcInterval` | Internal use only, do not use it. |
| `rcConfigSave` | Internal use only, do not use it. |
| `rcDialogClose` | Internal use only, do not use it. |
| `rcGoogleCheck` | Internal use only, do not use it. |

## Events declared by the application

The other events that go through the kernel are the application's own: those named in `data-event` attributes, in the
`action` of keyboard keys, in `defer()` and `schedule()`. Ricochet only carries them.
