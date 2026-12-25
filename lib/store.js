// Preferences the user changes while DSH runs: global overrides, per-model settings, extra model paths.
// They live in one JSON file so a change never restarts the plugin or unloads a model.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const EMPTY = () => ({ version: 1, global: {}, models: {}, paths: [] })

export class Store {
  /** @param {string} file absolute path of the JSON file */
  constructor(file) {
    this.file = file
    this.data = EMPTY()
    this.writing = Promise.resolve()
  }

  async load() {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'))
      const plain = value => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {})
      this.data = {
        version: 1,
        global: plain(parsed.global),
        models: plain(parsed.models),
        paths: Array.isArray(parsed.paths) ? parsed.paths.filter(item => typeof item === 'string' && item.length > 0) : [],
      }
    } catch (error) {
      // A missing file is the first run; an unreadable one starts over rather than blocking the plugin.
      this.data = EMPTY()
      if (error?.code !== 'ENOENT') throw new Error(`could not read ${this.file}: ${error?.message ?? error}`)
    }
  }

  /** Apply a change and write the file; writes are serialized and atomic. */
  update(change) {
    change(this.data)
    const snapshot = JSON.stringify(this.data, null, 2)
    const write = this.writing.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true })
      const temporary = `${this.file}.tmp`
      await writeFile(temporary, snapshot)
      await rename(temporary, this.file)
    })
    // A failed write is reported to its caller only; later writes still run.
    this.writing = write.catch(() => {})
    return write
  }
}
