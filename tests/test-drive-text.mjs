// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

// tests/test-drive-text.mjs — node tests/run.mjs DriveText
// A text file in Google Drive (adapters/drive-text.mjs), with a fake Drive, a fake account and a local copy in memory:
// the creation of the folders and of the file, the reading only when the file changed, the local copy, the merge of a
// change made elsewhere, the trash, the wait without connection, forget().

import {describe, assert, captureConsole, releaseConsole} from './kernel.mjs'
import {DriveText} from '../src/adapters/drive-text.mjs'
import {PendingWrites} from '../src/core/pending.mjs'

// Drive: folders and files (their text, their version)
class FakeDrive {
  files = new Map() // id → {name, mimeType, parents, text, version, trashed}
  calls = []
  #next = 1
  async request (url, {method = 'GET', query = {}, body, headers = {}, answer} = {}) {
    const path = url.replace(/^https:\/\/[^/]+/, '')
    this.calls.push(`${method} ${path}${query.alt === 'media' ? '?media' : ''}`)
    if (this.offline) { throw new Error('offline') }
    if (path === '/drive/v3/files' && method === 'GET') {
      const q = query.q
      const name = /name = '((?:[^'\\]|\\.)*)'/.exec(q)[1].replaceAll("\\'", "'")
      const type = /mimeType = '([^']+)'/.exec(q)?.[1]
      const parent = /'([^']+)' in parents/.exec(q)?.[1]
      const files = [...this.files].filter(([, f]) => f.name === name && (type === undefined || f.mimeType === type) && !f.trashed &&
        (parent === undefined || (parent === 'root' ? f.parents.length === 0 : f.parents.includes(parent))))
      return {files: files.map(([id]) => ({id}))}
    }
    if (path === '/drive/v3/files' && method === 'POST') { // a folder
      const id = `d${this.#next++}`
      this.files.set(id, {...body, version: 1})
      return {id}
    }
    if (path === '/upload/drive/v3/files' && method === 'POST') { // a new file: multipart
      const boundary = /boundary=(.+)$/.exec(headers['Content-Type'])[1]
      const [, meta, content] = body.split(`--${boundary}`)
      const metadata = JSON.parse(meta.split('\r\n\r\n')[1])
      this.lastType = content.split('\r\n')[1]
      const id = `f${this.#next++}`
      this.files.set(id, {...metadata, text: content.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''), version: 1})
      return {id, version: '1'}
    }
    const upload = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path)
    if (upload !== null && method === 'PATCH') {
      const file = this.files.get(upload[1])
      file.text = body
      file.version += 1
      return {id: upload[1], version: String(file.version)}
    }
    const meta = /^\/drive\/v3\/files\/([^/]+)$/.exec(path)
    const file = this.files.get(meta?.[1])
    if (file === undefined || file.deleted) { throw Object.assign(new Error('File not found'), {status: 404}) }
    if (method === 'PATCH') { // to the trash
      Object.assign(file, body)
      file.version += 1
      return {}
    }
    if (query.alt === 'media') {
      if (answer !== 'text') { throw new Error('the text expected') }
      return file.text
    }
    return {trashed: file.trashed === true, version: String(file.version)}
  }

  // the file of that name, as the user sees it: may be changed (its version raised, as by Google)
  file (name = 'c42.md') { return [...this.files.values()].find(f => f.name === name && !f.trashed) }
  edit (text, name) {
    const file = this.file(name)
    file.text = text
    file.version += 1
  }
}

class MemoryCache {
  map = new Map()
  async get (name) { return structuredClone(this.map.get(name) ?? null) }
  async set (name, record) { this.map.set(name, structuredClone(record)) }
  async delete (name) { this.map.delete(name) }
  async clear () { this.map.clear() }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const make = ({drive, connected = true, local = new MemoryCache(), retryDelay = 30000, file = 'c42.md', merge}) => {
  const registry = new PendingWrites()
  const account = {connected, request: (url, options) => drive.request(url, options)}
  const text = new DriveText({account, path: ['App', 'data', 'chapitres'], file, uploadDelay: 20, retryDelay, local, registry, merge})
  return {text, account, registry, local}
}

await describe('DriveText — creation and reading', async () => {
  const drive = new FakeDrive()
  const {text, local, registry} = make({drive})
  assert('no local copy: null', await text.load() === null && text.text === null && !text.pending)
  assert('no file in Drive: null, nothing created', await text.pull() === null && drive.files.size === 0)
  let reports = []
  registry.report = (source, report) => reports.push({source, ...report})
  await text.write('# s1\nIl était une fois.')
  assert('written: at once in memory and in the local copy, pending', text.text === '# s1\nIl était une fois.' && text.pending &&
    local.map.get('App/data/chapitres/c42.md').text === text.text && reports.at(-1).count === 1 && reports.at(-1).source === 'text c42.md')
  await sleep(60)
  const folders = [...drive.files.values()].filter(f => f.mimeType.endsWith('folder'))
  const file = drive.file()
  assert('sent after the delay: the folders, then the file in the last one', folders.map(f => f.name).join() === 'App,data,chapitres' &&
    file.parents[0] === [...drive.files].find(([, f]) => f.name === 'chapitres')[0] && file.text === '# s1\nIl était une fois.' &&
    file.mimeType === 'text/markdown' && drive.lastType.includes('charset=UTF-8'))
  assert('… no longer pending, reported', !text.pending && reports.some(r => r.saved) && reports.at(-1).count === 0)
  // another browser
  const other = make({drive})
  drive.calls.length = 0
  assert('another browser finds the file through its folders and reads it', await other.text.pull() === '# s1\nIl était une fois.' &&
    drive.calls.filter(c => c === 'GET /drive/v3/files').length === 1 && drive.calls.some(c => c.endsWith('?media')))
  assert('… the folders kept for the page: looked for once', !drive.calls.some(c => c === 'POST /drive/v3/files'))
  drive.calls.length = 0
  await other.text.pull()
  assert('not changed in Drive: its version only, not read', drive.calls.length === 1 && !drive.calls[0].endsWith('?media'))
  drive.edit('# s1\nChangé à la main.')
  assert('changed in Drive: read', await other.text.pull() === '# s1\nChangé à la main.')
  const again = make({drive, local: other.local})
  drive.calls.length = 0
  assert('the local copy, at once, without Google', await again.text.load() === '# s1\nChangé à la main.' && drive.calls.length === 0)
  // a second file in the same folder: the folders are not looked for again
  const second = make({drive, file: 'c43.md'})
  drive.calls.length = 0
  await second.text.write('# s9\nAutre chapitre.')
  await sleep(60)
  assert('a second file of the folder: its folders known, one request', drive.calls.join() === 'POST /upload/drive/v3/files' && drive.file('c43.md').text.includes('Autre'))
})

await describe('DriveText — changes made elsewhere', async () => {
  const drive = new FakeDrive()
  const {text} = make({drive})
  await text.write('A')
  await sleep(60)
  drive.calls.length = 0
  await text.write('B')
  await sleep(60)
  assert('changed only here: written without reading', drive.file().text === 'B' && !drive.calls.some(c => c.endsWith('?media')) &&
    drive.calls.some(c => c.startsWith('PATCH /upload')))
  // changed elsewhere and here: by default, this browser wins
  drive.edit('C ailleurs')
  await text.write('D ici')
  await sleep(60)
  assert('changed elsewhere too: read, then this browser wins by default', drive.file().text === 'D ici' && text.text === 'D ici' && !text.pending)
  // a merge of the application: the base, this browser, Drive
  const seen = []
  const merged = make({drive, local: new MemoryCache(), merge: (base, local, remote) => { seen.push([base, local, remote]); return `${local}+${remote}` }})
  await merged.text.pull()
  drive.edit('E ailleurs')
  await merged.text.write('F ici')
  await sleep(60)
  assert('the merge of the application: (base, local, remote), its text sent', JSON.stringify(seen) === '[["D ici","F ici","E ailleurs"]]' &&
    drive.file().text === 'F ici+E ailleurs' && merged.text.text === 'F ici+E ailleurs' && !merged.text.pending)
  // pull with a change that waits, offline then online
  merged.account.connected = false
  await merged.text.write('G hors ligne')
  await sleep(60)
  assert('offline: the change waits', merged.text.pending && drive.file().text === 'F ici+E ailleurs')
  drive.edit('H ailleurs')
  merged.account.connected = true
  assert('pull: Drive read, merged with the change that waits', await merged.text.pull() === 'G hors ligne+H ailleurs')
  await sleep(60)
  assert('… then sent', drive.file().text === 'G hors ligne+H ailleurs' && !merged.text.pending)
})

await describe('DriveText — trash, failures, forget', async () => {
  const drive = new FakeDrive()
  const {text, local} = make({drive, retryDelay: 40})
  await text.write('Un')
  await sleep(60)
  const id = [...drive.files].find(([, f]) => f.name === 'c42.md')[0]
  await text.write(null)
  await sleep(60)
  assert('write(null): the file put in the trash', drive.files.get(id).trashed === true && text.text === null && !text.pending &&
    local.map.get('App/data/chapitres/c42.md').fileId === null)
  await text.write('Deux')
  await sleep(60)
  assert('written again: a new file', drive.file().text === 'Deux' && [...drive.files.values()].filter(f => f.name === 'c42.md').length === 2)
  // the user puts the file in the trash
  drive.file().trashed = true
  assert('in the trash: pull gives null', await text.pull() === null && text.text === null)
  await text.write('Trois')
  await sleep(60)
  assert('… a change then: a new file', drive.file().text === 'Trois')
  // a change while the file goes to the trash: a new file, not written into the trash
  const trashed = drive.file()
  trashed.trashed = true
  await text.write('Quatre')
  await sleep(60)
  assert('the file put in the trash meanwhile: not written there, a new file', trashed.text === 'Trois' && drive.file().text === 'Quatre')
  // a failed sending
  drive.offline = true
  captureConsole()
  await text.write('Cinq')
  await sleep(60)
  const lines = releaseConsole()
  assert('a failed sending: reported, the change waits', lines.some(l => l.includes('cannot be written')) && text.pending)
  drive.offline = false
  await sleep(80)
  assert('… tried again later', !text.pending && drive.file().text === 'Cinq')
  await text.forget()
  assert('forget: the local copy erased, the file kept', local.map.size === 0 && text.text === null && drive.file().text === 'Cinq')
})

await describe('DriveText — forgetAll, reading and sending do not overlap', async () => {
  const drive = new FakeDrive()
  const local = new MemoryCache()
  const first = make({drive, local})
  const second = new DriveText({account: first.account, path: ['App'], file: 'autre.md', local, registry: new PendingWrites(), uploadDelay: 60000})
  await first.text.write('Un')
  await second.write('Deux')
  captureConsole() // without IndexedDB, in Node: a warning
  await DriveText.forgetAll()
  releaseConsole()
  assert('the files of the database emptied, their changes dropped', first.text.text === null && !second.pending && local.map.size === 0)
  // a sending in progress, then a reading: the reading waits for it
  const {text} = make({drive})
  await text.write('Six')
  await sleep(25)
  const read = await text.pull()
  assert('a reading after a sending in progress: the text sent', read === 'Six' && drive.file().text === 'Six')
})
