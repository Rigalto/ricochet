# Configuration items used by Ricochet

Ricochet keeps a few settings in the configuration items of the application (see the `config` module). An
application may read them and change them, with the values described below; it must not use their names for anything
else.

**Reserved prefix:** item names starting with `ricochet-` are reserved for Ricochet. An application does not create
items with this prefix.

| Item | Module | Values | Use |
| --- | --- | --- | --- |
| `ricochet-theme` | `theme` (`ui/theme.mjs`) | `system` (default), `day`, `night` | Day or night colours. `system` follows the setting of the computer. Changed with `setTheme()`; the `themeChanged` event tells the scheme shown. |
| `ricochet-display` | `display` (`core/display.mjs`) | `auto` (default), `pc`, `phone` | Display mode of the application, read once by `start()`: `auto` chooses by the size of the screen. A change applies when the page is loaded again. |

## Keys of the local storage

Ricochet also writes to the storage of the browser (`localStorage`, `sessionStorage`), with keys that are not
configuration items.
An application does not create keys with these prefixes.

| Key | Module | Values | Use |
| --- | --- | --- | --- |
| `ricochet-session-` | `session` (`core/session.mjs`) | a value, as JSON | Prefix of the values kept by `session.set(name, value)`, in `sessionStorage`: `ricochet-session-<name>`. |
| `ricochet-secret-` | `secrets` (`core/secrets.mjs`) | the value of a secret | Prefix of the secrets kept by `secrets.set(name, value)`: `ricochet-secret-<name>`. Never loaded as configuration items. |
| `ricochet-secret-google-account` | `googleAccount` (`adapters/google.mjs`) | the Google account: `{token, expiresAt, scopes, email}` (JSON) | The connection to the Google account of the user, kept in this browser as a secret: never a configuration item, never logged. |
| `ricochet-drive-config-` | `DriveConfigAdapter` (`adapters/drive-config.mjs`) | `{fileId, pending, seeded}` (JSON) | Prefix of the meta data of the adapter of the configuration items in Google Drive: `ricochet-drive-config-<name>`: the identifier of the file in Drive, the items changed and not copied into Drive yet (`set` or `remove`), whether the former items were read. |
| `ricochet-sheets` | `DriveSheet` (`adapters/drive-sheet.mjs`) | one record per table: `{rows, headers, extra, fileId, version, height, width, lines, sheetId, pending}` | The default IndexedDB database of the local copies of the tables kept in Google spreadsheets (store `tables`); an application gives its own (option `database`, next to the store `items` of `IndexedDBAdapter`), key `<path>/<file>/<tab>` or the `name` given: the rows, the identifier of the spreadsheet and its Drive version when the copy was read or written, the rows changed and not yet in Drive. `DriveSheet.forgetAll(database)` empties the store. |
| `ricochet-texts` | `DriveText` (`adapters/drive-text.mjs`) | one record per file: `{text, base, fileId, version, pending}` | The default IndexedDB database of the local copies of the text files kept in Drive (store `texts`); an application gives its own (option `database`), key `<path>/<file>` or the `name` given: the text, the text of the last reading or sending (`base`, for the merge), the identifier of the file and its Drive version, a change not yet in Drive. `DriveText.forgetAll(database)` empties the store. |
