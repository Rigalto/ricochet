// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Rigalto

/**
 * A table kept in a tab of a Google spreadsheet, in the Drive of the user, with a local copy in the browser: the rows
 * are objects whose keys are the headers of the tab; one column (`key`) identifies them. The application reads the
 * whole table into memory, and changes it row by row.
 *
 * ```javascript
 * import {googleAccount} from 'ricochet/adapters/google.mjs'
 * import {DriveSheet} from 'ricochet/adapters/drive-sheet.mjs'
 *
 * const notes = new DriveSheet({
 *   account: googleAccount,                 // configured, with the scope drive.file
 *   path: ['My app', 'data', 'notes'],      // the folders, created when missing
 *   file: 'notes',                          // the spreadsheet
 *   tab: 'rows',
 *   columns: ['id', 'Label', 'Done'],       // the headers written by the application
 *   key: 'id'
 * })
 * let rows = await notes.load()             // the local copy: at once (null the first time)
 * rows = await notes.pull()                 // Drive (null: no spreadsheet yet)
 * if (rows === null) { rows = await notes.create([{id: 'a1', Label: 'First', Done: false}]) }
 * notes.put({id: 'a2', Label: 'Second', Done: true})
 * ```
 *
 * ## The spreadsheet
 *
 * The first row of the tab holds the headers. The rows are read with their raw values (numbers, booleans, text) and
 * written as they are (`RAW`: a date is the text written by the application). A header written by the user in the
 * spreadsheet is kept: its values come with the rows, and are written back. The columns keep the order of the tab (the
 * user may move them); a column of `columns` missing in the tab (deleted by hand) is added again at the end when the
 * tab is written; a column deleted from `columns` but still in the tab stays there. A row without key, added by hand, is kept at the end of the tab, and not given to the
 * application. The user may sort, edit or add rows in the spreadsheet: the rows are found again by their key.
 *
 * With the scope `drive.file`, the application sees only the folders and spreadsheets it created. The first folder
 * of the path is found by its name anywhere in that space (as the folder of `DriveConfigAdapter`), the others under
 * their parent.
 *
 * ## Reading
 *
 * - `load()` gives the local copy, at once, without Google: the rows of the last reading, with the changes made since.
 * - `pull()` reads the tab in Drive: its rows, with the changes made here and not yet sent, become the local copy.
 *   When the spreadsheet did not change in Drive since the last reading or sending of this copy (its version), the tab
 *   is not read again: the local copy is right. It gives `null` when the spreadsheet does not exist (`create()`): never
 *   created, deleted, or put in the trash by the user (a spreadsheet in the trash is no longer used, even though Google
 *   still lets it be read). Without a connection, it fails (`GoogleError` or `Error`): the application keeps the local
 *   copy.
 * - `create(rows)` creates the folders, the spreadsheet with its tab and headers, and writes the rows.
 *
 * ## Changes
 *
 * `put(row)` (a new row, or a row replaced: same key) and `remove(key)` change the local copy at once, then the tab
 * a few seconds later (`uploadDelay`): only the rows changed, put on their line, the new rows after the last line, the
 * deleted rows taken out of the tab (one request for each of these three). Before, Drive gives the state of the spreadsheet:
 * one in the trash is not written (the changes wait); one changed elsewhere since this copy was read or written
 * (another window, another computer, by hand: its version is another one) is read again first, and the rows changed
 * here replace its rows. A row changed in the spreadsheet and not here keeps the version of the spreadsheet; the last
 * change of a row wins. A spreadsheet changed only here is written without being read.
 *
 * The version is the one of Drive (`version` of the file, raised at each change): asked by the Drive API, it does not
 * count in the quotas of the Sheets API (60 readings a minute for a user). Drive may raise it a little after a change:
 * a change made elsewhere just before a sending may then be overwritten (seconds; rare for one user).
 *
 * A reading (`pull()`) and a sending never overlap: each waits for the other to end. A failed sending is tried again
 * 30 seconds later (`retryDelay`), and at the next connection; the changes wait in the local copy, even when the page
 * is closed.
 *
 * What waits is reported to `pendingWrites` (source `sheet <file>/<tab>` by default), as for `DriveConfigAdapter`.
 *
 * ## The local copy
 *
 * One record per table in the store `tables` of an IndexedDB database: the rows, the headers, the identifier of the
 * spreadsheet and the changes that wait. The database is the one of the application (option `database`: its name, as
 * given to `IndexedDBAdapter`; `ricochet-sheets` by default), next to its items; the store is added to it when missing
 * (`openAppDatabase`). Without IndexedDB (private window…), the copy stays in memory, for the page. `forget()` erases
 * the copy of a table, `DriveSheet.forgetAll(database)` the copies of all the tables of the database (the spreadsheets
 * in Drive are kept).
 *
 * ## Limits
 *
 * A cell holds 50 000 characters at most: a longer text is refused by Google, and the sending fails. The lines of
 * the rows in the tab are kept with the local copy (read with the tab, changed by the sendings): a sending writes the
 * rows changed only, whatever the size of the table. The whole tab is written by `create()`, and when the lines are
 * not known (a local copy of a former version of the adapter).
 *
 * @module drive-sheet
 * @category adapters
 * @listens googleConnected - The account is connected: the changes that wait are sent.
 */

import {bus} from '../core/bus.mjs'
import {pendingWrites} from '../core/pending.mjs'
import {openAppDatabase} from './indexeddb.mjs'

const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const SHEET_TYPE = 'application/vnd.google-apps.spreadsheet'
const DATABASE = 'ricochet-sheets' // the database of the local copies, when the application gives none
const STORE = 'tables'

// the name of a column of a spreadsheet: 1 → A, 26 → Z, 27 → AA
const columnName = number => {
  let name = ''
  for (let n = Math.max(1, number); n > 0; n = Math.floor((n - 1) / 26)) { name = String.fromCharCode(65 + ((n - 1) % 26)) + name }
  return name
}

// a name in a query of Drive
const quote = text => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

// ---------------------------------------------------------------- the local copy

// the local copies of the tables of a database, in its store `tables`; in memory when IndexedDB is not available
const makeCache = database => {
  let opening = null
  const memory = new Map()
  let warned = false
  const open = () => {
    if (opening === null) {
      opening = openAppDatabase(database, [STORE]).then(db => {
        // another part of the page, or another tab, adds a store: the connection is opened again at the next use
        db.onversionchange = () => {
          db.close()
          opening = null
        }
        return db
      }, error => {
        opening = null
        throw error
      })
    }
    return opening
  }
  const run = async (mode, action) => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = action(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
    })
  }
  const fallback = error => {
    if (!warned) {
      warned = true
      console.warn(`DriveSheet: IndexedDB is not available (${database}), the local copies stay in memory`, error.message)
    }
  }
  return {
    async get (name) {
      try {
        return await run('readonly', store => store.get(name)) ?? memory.get(name) ?? null
      } catch (error) {
        fallback(error)
        return memory.get(name) ?? null
      }
    },
    async set (name, record) {
      try {
        await run('readwrite', store => store.put(record, name))
      } catch (error) {
        fallback(error)
        memory.set(name, record)
      }
    },
    async delete (name) {
      memory.delete(name)
      try { await run('readwrite', store => store.delete(name)) } catch (error) { fallback(error) }
    },
    async clear () {
      memory.clear()
      try { await run('readwrite', store => store.clear()) } catch (error) { fallback(error) }
    }
  }
}

const caches = new Map() // database → its local copies
const sheetCache = database => {
  if (!caches.has(database)) { caches.set(database, makeCache(database)) }
  return caches.get(database)
}

const live = new Set() // the tables of the page: forgetAll() empties them too

// ---------------------------------------------------------------- the table

/**
 * A table in a tab of a Google spreadsheet, with a local copy.
 */
export class DriveSheet {
  #account
  #path
  #file
  #tab
  #columns
  #key
  #name
  #local
  #database
  #registry
  #source
  #uploadDelay
  #retryDelay
  #record = null // the local copy: {rows, headers, extra, fileId, version, height, width, lines, sheetId, pending: {key: row|null}}
  #reading = null // the local copy being read (promise)
  #running = null // the sending in progress (promise), one at a time
  #pulling = null // the reading in progress (promise): a reading and a sending never overlap
  #again = null // another sending asked during one: {promise, resolve}
  #timer = null
  #failed = false
  #listening = false

  /**
   * @param {object} options
   * @param {object} options.account - The Google account (`googleAccount` of `adapters/google.mjs`, configured).
   * @param {string[]} options.path - The folders of the spreadsheet, from the first one: created when missing.
   * @param {string} options.file - The name of the spreadsheet.
   * @param {string} options.tab - The name of the tab.
   * @param {string[]} options.columns - The headers of the application, in order.
   * @param {string} options.key - The header of the column that identifies the rows (one of `columns`).
   * @param {string} [options.name] - The name of the local copy (default `<path>/<file>/<tab>`).
   * @param {string} [options.database] - The IndexedDB database of the local copy: the one of the application, as for
   *   `IndexedDBAdapter` (default `ricochet-sheets`).
   * @param {string} [options.source] - The name of the source in `pendingWrites` (default `sheet <file>/<tab>`).
   * @param {number} [options.uploadDelay] - The delay before the changes are sent, in ms (default 2000).
   * @param {number} [options.retryDelay] - The delay before a failed sending is tried again, in ms (default 30000).
   * @param {object} [options.local] - Where the local copy is kept: `{get(name), set(name, record), delete(name)}`
   *   (default: the store `tables` of the database); for the tests.
   * @param {object} [options.registry] - Where the changes that wait are reported (default `pendingWrites`).
   */
  constructor ({account, path, file, tab, columns, key, name, source, database = DATABASE, uploadDelay = 2000, retryDelay = 30000,
    local = sheetCache(database), registry = pendingWrites}) {
    if (!columns.includes(key)) { throw new Error(`DriveSheet: the key '${key}' is not a column`) }
    this.#account = account
    this.#path = [...path]
    this.#file = file
    this.#tab = tab
    this.#columns = [...columns]
    this.#key = key
    this.#name = name ?? [...path, file, tab].join('/')
    this.#source = source ?? `sheet ${file}/${tab}`
    this.#uploadDelay = uploadDelay
    this.#retryDelay = retryDelay
    this.#local = local
    this.#database = database
    this.#registry = registry
    live.add(this)
  }

  /**
   * Erases all the local copies of a database (the spreadsheets in Drive are kept), with the changes that wait: the
   * tables of the page are emptied too. For the disconnection of the account, or to read everything again from Drive.
   * @param {string} [database] - The database (default `ricochet-sheets`).
   * @returns {Promise<void>}
   */
  static async forgetAll (database = DATABASE) {
    for (const sheet of live) { if (sheet.#database === database) { await sheet.forget() } }
    await sheetCache(database).clear()
  }

  /** The rows in memory (after `load()`, `pull()` or `create()`), in the order of the tab; `null` before. */
  get rows () { return this.#record?.rows ?? null }

  /** The headers: the ones of the tab, in its order, then the columns of the application missing in it. */
  get headers () { return this.#record === null ? [...this.#columns] : [...this.#record.headers] }

  /** The keys of the rows changed here and not yet in Drive. */
  get pending () { return Object.keys(this.#record?.pending ?? {}) }

  /**
   * The local copy, without Google.
   * @returns {Promise<object[]|null>} The rows, or `null` when the table was never read on this browser.
   */
  async load () {
    this.#listen()
    const record = await this.#read()
    this.#report()
    if (record.fileId !== null && Object.keys(record.pending).length > 0 && this.#account.connected) { this.#later() }
    return record.fileId === null && record.rows.length === 0 ? null : record.rows
  }

  /**
   * Reads the tab in Drive: its rows, with the changes that wait, become the local copy.
   * @returns {Promise<object[]|null>} The rows, or `null` when the spreadsheet does not exist.
   */
  async pull () {
    this.#listen()
    // after the sending in progress: a tab read before it is written, merged after it, would lose the rows just sent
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
      record.fileId = null
      await this.#save()
    }
    const fileId = record.fileId ?? await this.#findFile()
    if (fileId === null) { return null }
    // the version before the reading: a change made meanwhile will be seen at the next sending
    const version = known ?? await this.#version(fileId)
    if (version === null) { return null }
    if (fileId === record.fileId && version !== '' && version === record.version) { // not changed in Drive: the local copy is right
      if (Object.keys(record.pending).length > 0) { this.#later() }
      return record.rows
    }
    const remote = await this.#readTab(fileId)
    if (remote === null) { // the spreadsheet was deleted
      record.fileId = null
      await this.#save()
      return null
    }
    record.fileId = fileId
    record.version = version
    this.#take(remote)
    await this.#save()
    if (Object.keys(record.pending).length > 0) { this.#later() }
    return record.rows
  }

  /**
   * Creates the folders, the spreadsheet with its tab and its headers, and writes the rows.
   * @param {object[]} rows - The rows, each with its key.
   * @returns {Promise<object[]>} The rows.
   */
  async create (rows) {
    this.#listen()
    const record = await this.#read()
    let parent = null
    for (const folder of this.#path) { parent = await this.#folder(folder, parent) }
    const file = await this.#account.request(DRIVE, {
      method: 'POST', query: {fields: 'id'}, body: {name: this.#file, mimeType: SHEET_TYPE, parents: parent === null ? [] : [parent]}, source: 'drive'
    })
    // the first tab of a new spreadsheet: renamed, its first row frozen
    const {sheets = []} = await this.#account.request(`${SHEETS}/${file.id}`, {query: {fields: 'sheets.properties.sheetId'}, source: 'drive'}) ?? {}
    await this.#account.request(`${SHEETS}/${file.id}:batchUpdate`, {
      method: 'POST',
      body: {requests: [{updateSheetProperties: {
        properties: {sheetId: sheets[0]?.properties?.sheetId ?? 0, title: this.#tab, gridProperties: {frozenRowCount: 1}},
        fields: 'title,gridProperties.frozenRowCount'
      }}]},
      source: 'drive'
    })
    Object.assign(record, {fileId: file.id, version: null, headers: [...this.#columns], extra: [], height: 0, width: 0, lines: null, sheetId: null, pending: {}})
    record.rows = rows.map(row => this.#clean(row))
    await this.#writeTab(record)
    record.version = await this.#version(file.id).catch(() => null)
    await this.#save()
    this.#report()
    return record.rows
  }

  /**
   * A new row, or a row replaced (same key): at once in the local copy, a few seconds later in Drive.
   * @param {object} row - The row, with its key.
   * @returns {Promise<void>} When the local copy is written.
   */
  async put (row) {
    const record = await this.#read()
    const clean = this.#clean(row)
    const key = clean[this.#key]
    if (key === '') { throw new Error('DriveSheet: a row without key') }
    const index = record.rows.findIndex(r => r[this.#key] === key)
    if (index === -1) {
      record.rows.push(clean)
    } else {
      // the columns added in the spreadsheet, unknown to the application, keep their values
      for (const header of record.headers) { if (!(header in clean)) { clean[header] = record.rows[index][header] ?? '' } }
      record.rows[index] = clean
    }
    record.pending[key] = clean
    await this.#changed()
  }

  /**
   * Deletes a row: at once in the local copy, a few seconds later in Drive.
   * @param {string} key - The key of the row.
   * @returns {Promise<void>} When the local copy is written.
   */
  async remove (key) {
    const record = await this.#read()
    record.rows = record.rows.filter(row => row[this.#key] !== key)
    record.pending[key] = null
    await this.#changed()
  }

  /**
   * Sends now the changes that wait. Without a connection, or before the spreadsheet is known (`pull()`,
   * `create()`), does nothing: they wait.
   * @returns {Promise<void>}
   */
  sync () {
    if (!this.#account.connected || this.#record === null || this.#record.fileId === null) {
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
        console.warn(`DriveSheet: '${this.#name}' cannot be written in Drive, the changes wait`, error.message)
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
   * Erases the local copy (the spreadsheet in Drive is kept), with the changes that wait.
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

  // lines: the key of each line of the tab after the headers ('' for a line without key), null when not known;
  // sheetId: the identifier of the tab in the spreadsheet (to delete lines), null when not known
  #empty () {
    return {rows: [], headers: [...this.#columns], extra: [], fileId: null, version: null, height: 0, width: 0, lines: null, sheetId: null, pending: {}}
  }

  #listen () {
    if (this.#listening) { return }
    this.#listening = true
    bus.on('googleConnected', () => this.sync())
    bus.on('googleExpired', () => this.#report())
    bus.on('googleDisconnected', () => this.#report())
  }

  // the local copy, read once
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

  async #changed () {
    await this.#save()
    this.#report()
    this.#later()
  }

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
      count: Object.keys(this.#record?.pending ?? {}).length,
      state: this.#running !== null ? 'saving' : this.#failed ? 'error' : state !== 'connected' ? 'offline' : 'queued',
      saved: false
    })
  }

  // a row with the values of the columns only: '' for the missing ones, the key as text
  #clean (row) {
    const clean = {}
    for (const column of this.#columns) { clean[column] = row[column] ?? '' }
    for (const header of this.#record?.headers ?? []) { if (!(header in clean) && header in row) { clean[header] = row[header] } }
    clean[this.#key] = `${clean[this.#key]}`
    return clean
  }

  // the rows of the tab, with the changes that wait, become the local copy
  #take (remote) {
    const record = this.#record
    const {pending} = record
    // the rows of the tab, in its order: the ones changed here replaced (their columns added by hand kept), the ones
    // deleted here left out; then the new rows of this browser
    const rows = remote.rows.filter(row => pending[row[this.#key]] !== null)
      .map(row => pending[row[this.#key]] === undefined ? row : {...row, ...pending[row[this.#key]]})
    const known = new Set(remote.rows.map(row => row[this.#key]))
    for (const [key, row] of Object.entries(pending)) { if (row !== null && !known.has(key)) { rows.push(row) } }
    Object.assign(record, {rows, headers: remote.headers, extra: remote.extra, height: remote.height, width: remote.width, lines: remote.lines, sheetId: null})
  }

  // the readings in progress done (failed or not)
  async #afterPull () {
    while (this.#pulling !== null) { await this.#pulling.catch(() => {}) }
  }

  // sends the changes that wait: the tab read again when changed elsewhere, merged; the rows changed written
  async #send () {
    const record = this.#record
    const pending = {...record.pending}
    if (Object.keys(pending).length === 0) { return }
    const version = await this.#version(record.fileId)
    if (version === null) { // the changes wait for pull() and create()
      record.fileId = null
      await this.#save()
      throw new Error('the spreadsheet is in the trash, or deleted')
    }
    if (version === '' || version !== record.version) { // changed elsewhere (another window, another computer, by hand): merged
      const remote = await this.#readTab(record.fileId)
      if (remote === null) { throw new Error('the spreadsheet does not exist any more') }
      this.#take(remote)
    }
    if (Array.isArray(record.lines)) { await this.#writeRows(record, pending) } else { await this.#writeTab(record) }
    record.version = await this.#version(record.fileId).catch(() => null)
    // the rows sent are no longer pending, unless they changed again meanwhile
    for (const [key, row] of Object.entries(pending)) { if (record.pending[key] === row) { delete record.pending[key] } }
    await this.#save()
    this.#registry.report(this.#source, {count: Object.keys(record.pending).length, state: 'saving', saved: true})
  }

  // the tab: {rows, headers, extra (rows without key), height, width, lines}; null when the spreadsheet is gone
  async #readTab (fileId) {
    let answer
    try {
      answer = await this.#account.request(`${SHEETS}/${fileId}/values/${encodeURIComponent(quote(this.#tab))}`, {
        query: {valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING'}, source: 'drive'
      })
    } catch (error) {
      if (error.status === 404) { return null }
      if (error.status === 400 && /range/i.test(error.message)) { // the tab was renamed or deleted: added again
        await this.#account.request(`${SHEETS}/${fileId}:batchUpdate`, {
          method: 'POST', body: {requests: [{addSheet: {properties: {title: this.#tab, gridProperties: {frozenRowCount: 1}}}}]}, source: 'drive'
        })
        return {rows: [], headers: [...this.#columns], extra: [], height: 0, width: 0, lines: []}
      }
      throw error
    }
    const values = answer?.values ?? []
    const written = (values[0] ?? []).map(header => `${header}`.trim())
    const known = written.filter((header, index) => header !== '' && written.indexOf(header) === index)
    const headers = [...known, ...this.#columns.filter(column => !known.includes(column))]
    const rows = []
    const extra = []
    const lines = []
    for (const line of values.slice(1)) {
      const row = {}
      written.forEach((header, index) => { if (header !== '') { row[header] = line[index] ?? '' } })
      for (const header of headers) { row[header] = row[header] ?? '' }
      const key = `${row[this.#key]}`
      lines.push(key)
      if (key === '') {
        if (line.some(value => value !== '' && value !== null)) { extra.push(row) }
        continue
      }
      row[this.#key] = key
      rows.push(row)
    }
    return {rows, headers, extra, height: values.length, width: written.length, lines}
  }

  // the whole tab, in one request: the cells beyond the new size are emptied
  async #writeTab (record) {
    const {headers} = record
    const lines = [headers, ...[...record.rows, ...record.extra].map(row => headers.map(header => row[header] ?? ''))]
    const width = Math.max(headers.length, record.width)
    const height = Math.max(lines.length, record.height)
    const values = Array.from({length: height}, (_, y) => Array.from({length: width}, (_, x) => lines[y]?.[x] ?? ''))
    await this.#account.request(`${SHEETS}/${record.fileId}/values/${encodeURIComponent(quote(this.#tab))}`, {
      method: 'PUT', query: {valueInputOption: 'RAW'}, body: {majorDimension: 'ROWS', values}, source: 'drive'
    })
    record.height = lines.length
    record.width = headers.length
    record.lines = [...record.rows.map(row => row[this.#key]), ...record.extra.map(() => '')]
  }

  // the rows changed only: the deleted lines taken out (from the last), the rows changed written on their lines (and
  // the headers when columns were added), the new rows after the last line; at most three requests
  async #writeRows (record, pending) {
    const {headers, lines} = record
    const tab = quote(this.#tab)
    const last = columnName(headers.length)
    const cells = row => headers.map(header => row[header] ?? '')
    const gone = []
    lines.forEach((key, index) => { if (key !== '' && pending[key] === null) { gone.push(index) } })
    if (gone.length > 0) {
      record.sheetId = record.sheetId ?? await this.#sheetId(record.fileId)
      gone.reverse()
      await this.#account.request(`${SHEETS}/${record.fileId}:batchUpdate`, {
        method: 'POST',
        body: {requests: gone.map(index => ({deleteDimension: {range: {sheetId: record.sheetId, dimension: 'ROWS', startIndex: index + 1, endIndex: index + 2}}}))},
        source: 'drive'
      })
      for (const index of gone) { lines.splice(index, 1) }
      record.height = Math.max(lines.length + 1, record.height - gone.length)
    }
    const data = headers.length > record.width ? [{range: `${tab}!A1:${last}1`, values: [headers]}] : []
    const rows = new Map(record.rows.map(row => [row[this.#key], row]))
    const added = []
    for (const [key, change] of Object.entries(pending)) {
      const row = rows.get(key)
      if (change === null || row === undefined) { continue }
      let found = false
      lines.forEach((line, index) => {
        if (line !== key) { return }
        found = true
        data.push({range: `${tab}!A${index + 2}:${last}${index + 2}`, values: [cells(row)]})
      })
      if (!found) { added.push(row) }
    }
    if (data.length > 0) {
      await this.#account.request(`${SHEETS}/${record.fileId}/values:batchUpdate`, {
        method: 'POST', body: {valueInputOption: 'RAW', data}, source: 'drive'
      })
    }
    if (added.length > 0) {
      const start = lines.length + 2
      const answer = await this.#account.request(`${SHEETS}/${record.fileId}/values/${encodeURIComponent(`${tab}!A${start}`)}:append`, {
        method: 'POST', query: {valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS'}, body: {majorDimension: 'ROWS', values: added.map(cells)}, source: 'drive'
      })
      // where Google wrote them (after the last line of the tab)
      const first = Number(/!\$?[A-Z]+\$?(\d+)/.exec(answer?.updates?.updatedRange ?? '')?.[1] ?? start)
      while (lines.length < first - 2) { lines.push('') }
      added.forEach((row, index) => { lines[first - 2 + index] = row[this.#key] })
    }
    record.height = Math.max(record.height, lines.length + 1)
    record.width = Math.max(record.width, headers.length)
  }

  // the identifier of the tab in the spreadsheet
  async #sheetId (fileId) {
    const {sheets = []} = await this.#account.request(`${SHEETS}/${fileId}`, {query: {fields: 'sheets.properties(sheetId,title)'}, source: 'drive'}) ?? {}
    const sheet = sheets.find(s => s.properties?.title === this.#tab)
    if (sheet === undefined) { throw new Error(`the tab '${this.#tab}' is not in the spreadsheet`) }
    return sheet.properties.sheetId
  }

  // the version of the spreadsheet in Drive (raised at each change of the file): null when it is deleted or in the
  // trash (a file in the trash can still be read and written through its identifier); '' when Drive does not give it
  async #version (fileId) {
    try {
      const file = await this.#account.request(`${DRIVE}/${fileId}`, {query: {fields: 'trashed,version'}, source: 'drive'})
      return file?.trashed === true ? null : String(file?.version ?? '')
    } catch (error) {
      if (error.status === 404) { return null }
      throw error
    }
  }

  // the spreadsheet, in its folders, or null
  async #findFile () {
    let parent = null
    for (const folder of this.#path) {
      parent = await this.#folder(folder, parent, false)
      if (parent === null) { return null }
    }
    const {files = []} = await this.#account.request(DRIVE, {
      query: {q: `name = ${quote(this.#file)} and mimeType = '${SHEET_TYPE}' and ${parent === null ? "'root'" : quote(parent)} in parents and trashed = false`,
        fields: 'files(id)', spaces: 'drive'},
      source: 'drive'
    }) ?? {}
    return files[0]?.id ?? null
  }

  // a folder under its parent (the first one: anywhere), created when missing (unless create is false: null)
  async #folder (name, parent, create = true) {
    const where = parent === null ? '' : ` and ${quote(parent)} in parents`
    const {files = []} = await this.#account.request(DRIVE, {
      query: {q: `name = ${quote(name)} and mimeType = '${FOLDER_TYPE}'${where} and trashed = false`, fields: 'files(id)', spaces: 'drive'},
      source: 'drive'
    }) ?? {}
    if (files.length > 0) { return files[0].id }
    if (!create) { return null }
    const folder = await this.#account.request(DRIVE, {
      method: 'POST', query: {fields: 'id'}, body: {name, mimeType: FOLDER_TYPE, parents: parent === null ? [] : [parent]}, source: 'drive'
    })
    return folder.id
  }
}
