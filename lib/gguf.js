// Minimal GGUF header reader: metadata key/values only, no tensor data.
// Large arrays (vocabularies, merges) are skipped and reported by length.

import { open } from 'node:fs/promises'

const MAGIC = 0x46554747 // "GGUF" little-endian
const KEEP_ARRAY_MAX = 64
const KEEP_STRING_MAX = 256 * 1024
const HEADER_LIMIT = 512 * 1024 * 1024

const FIXED_SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }

class Reader {
  constructor(handle) {
    this.handle = handle
    this.buf = Buffer.alloc(1 << 20)
    this.pos = 0 // read cursor within buf
    this.end = 0 // valid bytes in buf
    this.offset = 0 // file offset of buf[0]
  }

  get left() { return this.end - this.pos }

  async fill(need) {
    if (this.left >= need) return
    if (need > this.buf.length) {
      const grown = Buffer.alloc(Math.max(need, this.buf.length * 2))
      this.buf.copy(grown, 0, this.pos, this.end)
      this.buf = grown
    } else {
      this.buf.copy(this.buf, 0, this.pos, this.end)
    }
    this.offset += this.pos
    this.end -= this.pos
    this.pos = 0
    while (this.end < need) {
      const { bytesRead } = await this.handle.read(this.buf, this.end, this.buf.length - this.end, this.offset + this.end)
      if (bytesRead === 0) throw new Error('unexpected end of GGUF header')
      this.end += bytesRead
    }
  }

  async skip(bytes) {
    if (bytes <= this.left) { this.pos += bytes; return }
    // Jump the file offset instead of reading through skipped data.
    this.offset += this.pos + bytes
    this.pos = 0
    this.end = 0
  }

  get position() { return this.offset + this.pos }

  async u32() { if (this.left < 4) await this.fill(4); const v = this.buf.readUInt32LE(this.pos); this.pos += 4; return v }
  async u64() {
    if (this.left < 8) await this.fill(8)
    const v = this.buf.readBigUInt64LE(this.pos); this.pos += 8
    return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v
  }

  async string(keep = true) {
    const length = await this.u64()
    if (typeof length !== 'number' || length > HEADER_LIMIT) throw new Error('invalid GGUF string length')
    if (!keep || length > KEEP_STRING_MAX) { await this.skip(length); return keep ? `<${length} bytes>` : undefined }
    if (this.left < length) await this.fill(length)
    const text = this.buf.toString('utf8', this.pos, this.pos + length)
    this.pos += length
    return text
  }

  async scalar(type) {
    const size = FIXED_SIZE[type]
    if (size === undefined) throw new Error(`unsupported GGUF value type ${type}`)
    if (this.left < size) await this.fill(size)
    const p = this.pos
    this.pos += size
    switch (type) {
      case 0: return this.buf.readUInt8(p)
      case 1: return this.buf.readInt8(p)
      case 2: return this.buf.readUInt16LE(p)
      case 3: return this.buf.readInt16LE(p)
      case 4: return this.buf.readUInt32LE(p)
      case 5: return this.buf.readInt32LE(p)
      case 6: return this.buf.readFloatLE(p)
      case 7: return this.buf.readUInt8(p) !== 0
      case 10: { const v = this.buf.readBigUInt64LE(p); return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString() }
      case 11: { const v = this.buf.readBigInt64LE(p); return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString() }
      case 12: return this.buf.readDoubleLE(p)
    }
  }

  async value(type) {
    if (type === 8) return this.string()
    if (type !== 9) return this.scalar(type)
    const elementType = await this.u32()
    const count = await this.u64()
    if (typeof count !== 'number') throw new Error('invalid GGUF array length')
    const keep = count <= KEEP_ARRAY_MAX
    if (elementType === 8) {
      if (keep) {
        const items = []
        for (let i = 0; i < count; i++) items.push(await this.string())
        return items
      }
      // Vocabularies hold hundreds of thousands of strings: step over them in the buffer and
      // wait only when it runs out, so a scan does not allocate a promise per string.
      for (let i = 0; i < count; i++) {
        if (this.left < 8) await this.fill(8)
        const length = this.buf.readBigUInt64LE(this.pos)
        this.pos += 8
        if (length > BigInt(HEADER_LIMIT)) throw new Error('invalid GGUF string length')
        const bytes = Number(length)
        if (bytes <= this.left) this.pos += bytes
        else await this.skip(bytes)
      }
      return { array: 'string', count }
    }
    if (elementType === 9) throw new Error('nested GGUF arrays are not supported')
    const size = FIXED_SIZE[elementType]
    if (size === undefined) throw new Error(`unsupported GGUF array element type ${elementType}`)
    if (!keep) { await this.skip(size * count); return { array: elementType, count } }
    const items = []
    for (let i = 0; i < count; i++) items.push(await this.scalar(elementType))
    return items
  }
}

/**
 * Read the metadata of one GGUF file.
 * @param {string} file absolute path
 * @param {{tensors?: boolean}} [options] `tensors: true` also returns each tensor's name and byte size
 * @returns {Promise<{version:number,tensorCount:number,metadata:Record<string,unknown>,tensors?:{name:string,bytes:number}[]}>}
 */
export async function readGguf(file, options = {}) {
  const handle = await open(file, 'r')
  try {
    const reader = new Reader(handle)
    if (await reader.u32() !== MAGIC) throw new Error('not a GGUF file')
    const version = await reader.u32()
    if (version < 2 || version > 3) throw new Error(`unsupported GGUF version ${version}`)
    const tensorCount = await reader.u64()
    const kvCount = await reader.u64()
    if (typeof kvCount !== 'number' || kvCount > 100000) throw new Error('invalid GGUF metadata count')
    if (typeof tensorCount !== 'number' || tensorCount > 1000000) throw new Error('invalid GGUF tensor count')
    const metadata = {}
    for (let i = 0; i < kvCount; i++) {
      const key = await reader.string()
      const type = await reader.u32()
      metadata[key] = await reader.value(type)
      if (reader.position > HEADER_LIMIT) throw new Error('GGUF header is too large')
    }
    if (options.tensors !== true) return { version, tensorCount, metadata }
    // Tensor infos carry offsets into the data section; sizes follow from the gaps.
    const infos = []
    for (let i = 0; i < tensorCount; i++) {
      const name = await reader.string()
      const dimensions = await reader.u32()
      if (dimensions > 8) throw new Error('invalid GGUF tensor rank')
      for (let d = 0; d < dimensions; d++) await reader.u64()
      await reader.u32() // element type
      const offset = await reader.u64()
      if (typeof offset !== 'number') throw new Error('invalid GGUF tensor offset')
      infos.push({ name, offset })
    }
    const alignment = typeof metadata['general.alignment'] === 'number' && metadata['general.alignment'] > 0 ? metadata['general.alignment'] : 32
    const dataStart = Math.ceil(reader.position / alignment) * alignment
    const dataBytes = (await handle.stat()).size - dataStart
    const ordered = [...infos].sort((a, b) => a.offset - b.offset)
    const tensors = ordered.map((info, index) => ({
      name: info.name,
      bytes: Math.max(0, (index + 1 < ordered.length ? ordered[index + 1].offset : dataBytes) - info.offset),
    }))
    return { version, tensorCount, metadata, tensors }
  } finally {
    await handle.close()
  }
}

const EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/**
 * Read which reasoning controls a chat template accepts.
 * `effort` templates take a named level, `toggle` templates only switch thinking on or off.
 * @param {unknown} template Jinja chat template text
 * @returns {{kind: 'effort'|'toggle'|'none', levels: string[], offBy?: 'effort'|'toggle', toggle: boolean}}
 *   `toggle` says the template also reads `enable_thinking`, which the engine otherwise sets to true.
 */
export function reasoningControls(template) {
  if (typeof template !== 'string') return { kind: 'none', levels: [], toggle: false }
  const toggles = /\benable_thinking\b/.test(template)
  if (/\breasoning_effort\b/.test(template)) {
    // Templates validate the level against a literal list; that list is the supported set.
    const list = /reasoning_effort\s+(?:is\s+)?(?:not\s+)?in\s+[([]([^)\]]+)[)\]]/.exec(template)
    let levels = list ? [...list[1].matchAll(/['"]([\w-]+)['"]/g)].map(match => match[1]) : []
    if (levels.length < 2) levels = ['low', 'medium', 'high']
    levels = [...new Set(levels)].sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b))
    if (levels.includes('off')) return { kind: 'effort', levels, offBy: 'effort', toggle: toggles }
    return toggles ? { kind: 'effort', levels: ['off', ...levels], offBy: 'toggle', toggle: true } : { kind: 'effort', levels, toggle: false }
  }
  if (toggles) return { kind: 'toggle', levels: ['off', 'on'], offBy: 'toggle', toggle: true }
  return { kind: 'none', levels: [], toggle: false }
}

/**
 * Reduce raw metadata to the facts the engine needs.
 * @param {Record<string,unknown>} metadata
 */
export function summarizeGguf(metadata) {
  const arch = typeof metadata['general.architecture'] === 'string' ? metadata['general.architecture'] : 'unknown'
  const get = suffix => metadata[`${arch}.${suffix}`]
  const number = value => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
  const template = metadata['tokenizer.chat_template']
  return {
    architecture: arch,
    name: typeof metadata['general.name'] === 'string' ? metadata['general.name'] : undefined,
    basename: typeof metadata['general.basename'] === 'string' ? metadata['general.basename'] : undefined,
    type: typeof metadata['general.type'] === 'string' ? metadata['general.type'] : undefined,
    sizeLabel: typeof metadata['general.size_label'] === 'string' ? metadata['general.size_label'] : undefined,
    fileType: number(metadata['general.file_type']),
    contextLength: number(get('context_length')),
    blockCount: number(get('block_count')),
    embeddingLength: number(get('embedding_length')),
    expertCount: number(get('expert_count')),
    expertUsedCount: number(get('expert_used_count')),
    nextnPredictLayers: number(get('nextn_predict_layers')) ?? 0,
    splitCount: number(metadata['split.count']),
    splitNo: number(metadata['split.no']),
    hasChatTemplate: typeof template === 'string' && template.length > 0,
    templateSupportsTools: typeof template === 'string' && /tool/i.test(template),
    reasoning: reasoningControls(template),
  }
}
