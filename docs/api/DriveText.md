# DriveText

Class `DriveText` · group `adapters` · source [`src/adapters/drive-text.mjs`](../../src/adapters/drive-text.mjs)

A text file in Drive, with a local copy.

## Methods

### static async forgetAll(database = DATABASE)

Erases all the local copies of a database (the files in Drive are kept), with the changes that wait, and the
identifiers of the folders kept for the page. For the disconnection of the account.

| Parameter | Type | Description |
| --- | --- | --- |
| `database` | string | The database (default `ricochet-texts`). |

**Returns** `Promise<void>` 

### get text

The text in memory (after `load()`, `pull()` or `write()`); `null` before, or without file.

### get pending

A change of this browser waits to be sent.

### async load()

The local copy, without Google.

**Returns** `Promise<string|null>` The text, or `null` when the file was never read nor written on this browser.

### async pull()

Reads the file in Drive, when it changed there: its text, merged with the change of this browser that waits,
becomes the local copy.

**Returns** `Promise<string|null>` The text, or `null` when the file does not exist (and no change waits).

### async write(text)

Changes the text: at once in the local copy, a few seconds later in Drive; `null` puts the file in the trash.

| Parameter | Type | Description |
| --- | --- | --- |
| `text` | string\|null | The new text. |

**Returns** `Promise<void>` When the local copy is written.

### sync()

Sends now the change that waits. Without a connection, does nothing: it waits.

**Returns** `Promise<void>` 

### async forget()

Erases the local copy (the file in Drive is kept), with the change that waits.

**Returns** `Promise<void>` 
