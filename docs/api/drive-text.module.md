# drive-text

Module `drive-text` · group `adapters` · source [`src/adapters/drive-text.mjs`](../../src/adapters/drive-text.mjs)

A text file kept in the Google Drive of the user (Markdown, by default), with a local copy in the browser: read from
Drive only when it changed there, written a few seconds after a change, without overwriting a change made elsewhere.
As `DriveSheet` for a table, for a text.

```javascript
import {googleAccount} from 'ricochet/adapters/google.mjs'
import {DriveText} from 'ricochet/adapters/drive-text.mjs'

const chapter = new DriveText({
  account: googleAccount,                    // configured, with the scope drive.file
  path: ['My app', 'data', 'chapters'],      // the folders, created when missing
  file: 'c42.md'
})
let text = await chapter.load()              // the local copy: at once (null the first time)
text = await chapter.pull()                  // Drive (null: no file yet)
await chapter.write(`${text ?? ''}\nOne more line.`)
```

## Reading

- `load()` gives the local copy, at once, without Google: the text of the last reading, with the change made since.
- `pull()` asks Drive the version of the file (a request of the Drive API, light): when it did not change since the
  last reading or sending of this copy, the file is not read, the local copy is right. Otherwise it is read: with a
  change of this browser that waits, the two are merged (`merge`). It gives `null` when the file does not exist
  (never written, deleted, or put in the trash by the user). Without a connection, it fails: the application keeps
  the local copy.

## Writing

`write(text)` changes the local copy at once, then the file a few seconds later (`uploadDelay`); `write(null)` puts
the file in the trash (Drive keeps it 30 days). Before, Drive gives the version of the file: one changed elsewhere
since this copy (another window, another computer, by hand) is read first, and merged:
`merge(base, local, remote)`, where `base` is the text of the last reading or sending, `local` the text of this
browser, `remote` the text of Drive; by default the text of this browser wins. An application whose texts are made
of parts (the scenes of a chapter) merges them part by part. The file and its folders are created at the first
sending; a file put in the trash meanwhile is not written there: a new file is created.

A reading and a sending never overlap. A failed sending is tried again 30 seconds later (`retryDelay`), and at the
next connection; the change waits in the local copy, even when the page is closed. What waits is reported to
`pendingWrites` (source `text <file>` by default).

The identifiers of the folders are kept for the page: the files of one folder (the chapters of a novel) look for
their folders once.

## The local copy

In the store `texts` of the IndexedDB database of the application (option `database`, default `ricochet-texts`),
one record per file, key `<path>/<file>` or the `name` given: `{text, base, fileId, version, pending}`.
`DriveText.forgetAll(database)` empties the store.

## Interface

| Kind | Name | Direction | Description |
| --- | --- | --- | --- |
| event | `googleConnected` | in | The account is connected: the change that waits is sent. |

## Exports

| Name | Kind | Description |
| --- | --- | --- |
| `DriveText` | class | A text file in Drive, with a local copy. |
