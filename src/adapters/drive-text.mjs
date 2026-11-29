// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * A text file kept in the Google Drive of the user (Markdown, by default), with a local copy in the browser: read from
 * Drive only when it changed there, written a few seconds after a change, without overwriting a change made elsewhere.
 * As `DriveSheet` for a table, for a text.
 *
 * ```javascript
 * import {googleAccount} from 'ricochet/adapters/google.mjs'
 * import {DriveText} from 'ricochet/adapters/drive-text.mjs'
 *
 * const chapter = new DriveText({
 *   account: googleAccount,                    // configured, with the scope drive.file
 *   path: ['My app', 'data', 'chapters'],      // the folders, created when missing
 *   file: 'c42.md'
 * })
 * let text = await chapter.load()              // the local copy: at once (null the first time)
 * text = await chapter.pull()                  // Drive (null: no file yet)
 * await chapter.write(`${text ?? ''}\nOne more line.`)
 * ```
 *
 * ## Reading
 *
 * - `load()` gives the local copy, at once, without Google: the text of the last reading, with the change made since.
 * - `pull()` asks Drive the version of the file (a request of the Drive API, light): when it did not change since the
 *   last reading or sending of this copy, the file is not read, the local copy is right. Otherwise it is read: with a
 *   change of this browser that waits, the two are merged (`merge`). It gives `null` when the file does not exist
 *   (never written, deleted, or put in the trash by the user). Without a connection, it fails: the application keeps
 *   the local copy.
 *
 * ## Writing
 *
 * `write(text)` changes the local copy at once, then the file a few seconds later (`uploadDelay`); `write(null)` puts
 * the file in the trash (Drive keeps it 30 days). Before, Drive gives the version of the file: one changed elsewhere
 * since this copy (another window, another computer, by hand) is read first, and merged:
 * `merge(base, local, remote)`, where `base` is the text of the last reading or sending, `local` the text of this
 * browser, `remote` the text of Drive; by default the text of this browser wins. An application whose texts are made
 * of parts (the scenes of a chapter) merges them part by part. The file and its folders are created at the first
 * sending; a file put in the trash meanwhile is not written there: a new file is created.
 *
 * A reading and a sending never overlap. A failed sending is tried again 30 seconds later (`retryDelay`), and at the
 * next connection; the change waits in the local copy, even when the page is closed. What waits is reported to
 * `pendingWrites` (source `text <file>` by default).
 *
 * The identifiers of the folders are kept for the page: the files of one folder (the chapters of a novel) look for
 * their folders once.
 *
 * ## The local copy
 *
 * In the store `texts` of the IndexedDB database of the application (option `database`, default `ricochet-texts`),
 * one record per file, key `<path>/<file>` or the `name` given: `{text, base, fileId, version, pending}`.
 * `DriveText.forgetAll(database)` empties the store.
 *
 * @module drive-text
 * @category adapters
 * @listens googleConnected - The account is connected: the change that waits is sent.
 */

import {bus} from '../core/bus.mjs'
import {pendingWrites} from '../core/pending.mjs'
import {recordStore} from './indexeddb.mjs'

const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const DATABASE = 'ricochet-texts' // the database of the local copies, when the application gives none
const STORE = 'texts'

// a name in a query of Drive
const quote = text => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

const folders = new Map() // the path of a folder ('a/b/c') → its identifier, for the page
const live = new Set() // the files of the page: forgetAll() empties them too

/**
 * The merge by default: the text of this browser wins.
 * @param {string|null} base - The text of the last reading or sending.
 * @param {string|null} local - The text of this browser.
 * @returns {string|null}
 */
const keepLocal = (base, local) => local

/**
 * A text file in Drive, with a local copy.
 */
export class DriveText {
  #account
  #path
  #file
  #type
  #name
  #database
  #local
  #registry
  #source
  #merge
  #uploadDelay
  #retryDelay
  #record = null // the local copy: {text, base, fileId, version, pending}
  #reading = null
  #running = null
  #pulling = null
  #again = null
  #timer = null
  #failed = false
  #listening = false

  /**
   * @param {object} options
   * @param {object} options.account - The Google account (`googleAccount` of `adapters/google.mjs`, configured).
   * @param {string[]} options.path - The folders of the file, from the first one: created when missing.
   * @param {string} options.file - The name of the file.
   * @param {string} [options.type] - Its type (default `text/markdown`).
   * @param {function(string|null, string|null, string|null): string|null} [options.merge] - Merges a change of this
   *   browser with a change made elsewhere: `(base, local, remote)` (default: the text of this browser).
   * @param {string} [options.name] - The name of the local copy (default `<path>/<file>`).
   * @param {string} [options.database] - The IndexedDB database of the local copy (default `ricochet-texts`).
   * @param {string} [options.source] - The name of the source in `pendingWrites` (default `text <file>`).
   * @param {number} [options.uploadDelay] - The delay before a change is sent, in ms (default 2000).
   * @param {number} [options.retryDelay] - The delay before a failed sending is tried again, in ms (default 30000).
   * @param {object} [options.local] - Where the local copy is kept: `{get(name), set(name, record), delete(name)}`
   *   (default: the store `texts` of the database); for the tests.
   * @param {object} [options.registry] - Where the change that waits is reported (default `pendingWrites`).
   */
  constructor ({account, path, file, type = 'text/markdown', merge = keepLocal, name, database = DATABASE, source, uploadDelay = 2000,
    retryDelay = 30000, local = recordStore(database, STORE, 'DriveText'), registry = pendingWrites}) {
    this.#account = account
    this.#path = [...path]
    this.#file = file
    this.#type = type
    this.#merge = merge
    this.#name = name ?? [...path, file].join('/')
    this.#database = database
    this.#source = source ?? `text ${file}`
    this.#uploadDelay = uploadDelay
    this.#retryDelay = retryDelay
    this.#local = local
    this.#registry = registry
    live.add(this)
  }

  /**
   * Erases all the local copies of a database (the files in Drive are kept), with the changes that wait, and the
   * identifiers of the folders kept for the page. For the disconnection of the account.
   * @param {string} [database] - The database (default `ricochet-texts`).
   * @returns {Promise<void>}
   */
  static async forgetAll (database = DATABASE) {
    for (const text of live) { if (text.#database === database) { await text.forget() } }
    await recordStore(database, STORE, 'DriveText').clear()
    folders.clear()
  }

  /** The text in memory (after `load()`, `pull()` or `write()`); `null` before, or without file. */
  get text () { return this.#record?.text ?? null }

  /** A change of this browser waits to be sent. */
  get pending () { return this.#record?.pending === true }

  /**
   * The local copy, without Google.
   * @returns {Promise<string|null>} The text, or `null` when the file was never read nor written on this browser.
   */
  async load () {
    this.#listen()
    const record = await this.#read()
    this.#report()
    if (record.pending && this.#account.connected) { this.#later() }
    return record.text
  }

  /**
   * Reads the file in Drive, when it changed there: its text, merged with the change of this browser that waits,
   * becomes the local copy.
   * @returns {Promise<string|null>} The text, or `null` when the file does not exist (and no change waits).
   */
  async pull () {
    this.#listen()
    while (this.#running !== null) { await this.#running }
    const pulling = this.#pull()
    this.#pulling = pulling
    try {
      return await pulling
    } finally {
      if (this.#pulling === pulling) { this.#pulling = null }
    }
  }

  async #pull () {
    const record = await this.#read()
    const known = record.fileId === null ? null : await this.#version(record.fileId)
    if (record.fileId !== null && known === null) { // put in the trash, or deleted
      Object.assign(record, {fileId: null, version: null, base: null})
      if (!record.pending) { record.text = null }
      await this.#save()
    }
    const fileId = record.fileId ?? await this.#findFile()
    if (fileId === null) {
      if (record.pending) { this.#later() }
      return record.text
    }
    const version = known ?? await this.#version(fileId)
    if (version === null) { return record.text }
    if (fileId === record.fileId && version !== '' && version === record.version) { // not changed in Drive
      if (record.pending) { this.#later() }
      return record.text
    }
    const remote = await this.#readFile(fileId)
    record.text = record.pending ? this.#merge(record.base, record.text, remote) : remote
    Object.assign(record, {fileId, version, base: remote})
    await this.#save()
    if (record.pending) { this.#later() }
    return record.text
  }

  /**
   * Changes the text: at once in the local copy, a few seconds later in Drive; `null` puts the file in the trash.
   * @param {string|null} text - The new text.
   * @returns {Promise<void>} When the local copy is written.
   */
  async write (text) {
    const record = await this.#read()
    record.text = text === null ? null : String(text)
    record.pending = true
    await this.#save()
    this.#report()
    this.#later()
  }

  /**
   * Sends now the change that waits. Without a connection, does nothing: it waits.
   * @returns {Promise<void>}
   */
  sync () {
    if (!this.#account.connected || this.#record === null || !this.#record.pending) {
      this.#report()
      return Promise.resolve()
    }
    if (this.#running !== null) {
      if (this.#again === null) {
        let resolve
        const promise = new Promise(done => { resolve = done })
        this.#again = {promise, resolve}
      }
      return this.#again.promise
    }
    clearTimeout(this.#timer)
    this.#timer = null
    this.#running = this.#afterPull()
      .then(() => this.#send())
      .then(() => { this.#failed = false })
      .catch(error => {
        this.#failed = true
        console.warn(`DriveText: '${this.#name}' cannot be written in Drive, the change waits`, error.message)
        this.#later(this.#retryDelay)
      })
      .finally(() => {
        this.#running = null
        this.#report()
        if (this.#again !== null) {
          const {resolve} = this.#again
          this.#again = null
          resolve(this.sync())
        }
      })
    this.#report()
    return this.#running
  }

  /**
   * Erases the local copy (the file in Drive is kept), with the change that waits.
   * @returns {Promise<void>}
   */
  async forget () {
    clearTimeout(this.#timer)
    this.#timer = null
    this.#record = this.#empty()
    this.#failed = false
    await this.#local.delete(this.#name)
    this.#report()
  }

  // ---------------------------------------------------------------- inside

  #empty () { return {text: null, base: null, fileId: null, version: null, pending: false} }

  #listen () {
    if (this.#listening) { return }
    this.#listening = true
    bus.on('googleConnected', () => this.sync())
    bus.on('googleExpired', () => this.#report())
    bus.on('googleDisconnected', () => this.#report())
  }

  #read () {
    if (this.#record !== null) { return Promise.resolve(this.#record) }
    if (this.#reading === null) {
      this.#reading = this.#local.get(this.#name).then(record => {
        this.#record = this.#record ?? {...this.#empty(), ...record}
        return this.#record
      })
    }
    return this.#reading
  }

  #save () { return this.#local.set(this.#name, structuredClone(this.#record)) }

  #later (delay = this.#uploadDelay) {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => {
      this.#timer = null
      this.sync()
    }, delay)
    this.#timer?.unref?.() // Node: does not keep the tests running
  }

  #report () {
    const state = this.#account.state ?? (this.#account.connected ? 'connected' : 'signed-out')
    this.#registry.report(this.#source, {
      count: this.#record?.pending ? 1 : 0,
      state: this.#running !== null ? 'saving' : this.#failed ? 'error' : state !== 'connected' ? 'offline' : 'queued',
      saved: false
    })
  }

  async #afterPull () {
    while (this.#pulling !== null) { await this.#pulling.catch(() => {}) }
  }

  // sends the change that waits: the file read again and merged when it changed elsewhere, then written
  async #send () {
    const record = this.#record
    let fileId = record.fileId
    if (fileId !== null) {
      const version = await this.#version(fileId)
      if (version === null) { // in the trash, or deleted: a new file
        fileId = null
        Object.assign(record, {fileId: null, version: null, base: null})
      } else if (version === '' || version !== record.version) { // changed elsewhere: merged
        const remote = await this.#readFile(fileId)
        record.text = this.#merge(record.base, record.text, remote)
        Object.assign(record, {version, base: remote})
      }
    }
    const text = record.text
    if (text === null) { // deleted
      if (fileId !== null) {
        await this.#account.request(`${DRIVE}/${encodeURIComponent(fileId)}`, {method: 'PATCH', body: {trashed: true}, source: 'drive'})
      }
      Object.assign(record, {fileId: null, version: null, base: null})
    } else {
      const file = fileId === null ? await this.#create(text) : await this.#replace(fileId, text)
      Object.assign(record, {fileId: file.id, version: file.version === undefined ? await this.#version(file.id) : String(file.version), base: text})
    }
    // sent: no longer pending, unless it changed again meanwhile
    record.pending = record.text !== text
    await this.#save()
    this.#registry.report(this.#source, {count: record.pending ? 1 : 0, state: 'saving', saved: true})
  }

  // the text of the file
  #readFile (fileId) {
    return this.#account.request(`${DRIVE}/${encodeURIComponent(fileId)}`, {query: {alt: 'media'}, answer: 'text', source: 'drive'})
  }

  // a new file, in its folders (created when missing)
  async #create (text) {
    let parent = null
    const names = []
    for (const folder of this.#path) {
      names.push(folder)
      parent = await this.#folder(names.join('/'), folder, parent, true)
    }
    const boundary = `ricochet${Math.random().toString(36).slice(2)}`
    const metadata = {name: this.#file, mimeType: this.#type, parents: parent === null ? [] : [parent]}
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${this.#type}; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--`
    return this.#account.request(UPLOAD, {
      method: 'POST', query: {uploadType: 'multipart', fields: 'id,version'}, body,
      headers: {'Content-Type': `multipart/related; boundary=${boundary}`}, source: 'drive'
    })
  }

  // the new text of a file
  #replace (fileId, text) {
    return this.#account.request(`${UPLOAD}/${encodeURIComponent(fileId)}`, {
      method: 'PATCH', query: {uploadType: 'media', fields: 'id,version'}, body: text,
      headers: {'Content-Type': `${this.#type}; charset=UTF-8`}, source: 'drive'
    })
  }

  // the version of the file in Drive: null when it is deleted or in the trash; '' when Drive does not give it
  async #version (fileId) {
    try {
      const file = await this.#account.request(`${DRIVE}/${encodeURIComponent(fileId)}`, {query: {fields: 'trashed,version'}, source: 'drive'})
      return file?.trashed === true ? null : String(file?.version ?? '')
    } catch (error) {
      if (error.status === 404) { return null }
      throw error
    }
  }

  // the file, in its folders, or null
  async #findFile () {
    let parent = null
    const names = []
    for (const folder of this.#path) {
      names.push(folder)
      parent = await this.#folder(names.join('/'), folder, parent, false)
      if (parent === null) { return null }
    }
    const {files = []} = await this.#account.request(DRIVE, {
      query: {q: `name = ${quote(this.#file)} and ${parent === null ? "'root'" : quote(parent)} in parents and trashed = false`,
        fields: 'files(id)', spaces: 'drive'},
      source: 'drive'
    }) ?? {}
    return files[0]?.id ?? null
  }

  // a folder under its parent (the first one: anywhere), kept for the page; created when missing (create), else null
  async #folder (path, name, parent, create) {
    if (folders.has(path)) { return folders.get(path) }
    const where = parent === null ? '' : ` and ${quote(parent)} in parents`
    const {files = []} = await this.#account.request(DRIVE, {
      query: {q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}'${where} and trashed = false`, fields: 'files(id)', spaces: 'drive'},
      source: 'drive'
    }) ?? {}
    let id = files[0]?.id ?? null
    if (id === null && create) {
      id = (await this.#account.request(DRIVE, {
        method: 'POST', query: {fields: 'id'}, body: {name, mimeType: FOLDER_TYPE, parents: parent === null ? [] : [parent]}, source: 'drive'
      })).id
    }
    if (id !== null) { folders.set(path, id) }
    return id
  }
}
