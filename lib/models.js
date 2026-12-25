// Discover GGUF models on disk, measure their weight layout, and pair drafters.

import { readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { readGguf, summarizeGguf } from './gguf.js'

const MAX_DEPTH = 4
const MAX_FILES = 2000
// A folder such as a whole drive stops being walked after this many directories.
const MAX_DIRECTORIES = 3000
const SHARD = /-(\d{5})-of-(\d{5})\.gguf$/i
const DRAFTER_ARCHITECTURES = new Map([
  ['dflash', 'draft-dflash'],
  ['dspark', 'draft-dspark'],
  ['lilicorr', 'draft-lilicorr'],
])
// Expert weights of MoE feed-forward blocks, as llama.cpp names them.
const EXPERT_TENSOR = /\.ffn_(?:gate|up|down|gate_up)_exps\./
// Tensors llama.cpp keeps in host memory regardless of GPU offload.
const HOST_TENSOR = /^(?:token_embd|per_layer_token_embd)\./

const MIB = 1024 * 1024
const normalize = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '')

async function listGguf(root, depth, out, budget) {
  if (budget.directories++ >= MAX_DIRECTORIES) return
  let entries
  try { entries = await readdir(root, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) { if (depth < MAX_DEPTH && !entry.name.startsWith('.') && entry.name !== 'node_modules') await listGguf(full, depth + 1, out, budget) } else if (entry.isFile() && /\.gguf$/i.test(entry.name)) out.push(full)
  }
}

/** Collect the shard files of one model; a file that is not a shard stands alone. */
async function shardFiles(first) {
  const match = SHARD.exec(first)
  if (!match) return [first]
  const total = Number(match[2])
  const files = []
  for (let i = 1; i <= total; i++) files.push(first.replace(SHARD, `-${String(i).padStart(5, '0')}-of-${match[2]}.gguf`))
  return files
}

/** Read one model's files; `cache` returns the previous result while the files are unchanged. */
async function describe(first, cache) {
  const files = await shardFiles(first)
  const stats = []
  for (const file of files) stats.push(await stat(file)) // a missing shard throws: the model is incomplete
  const signature = stats.map(info => `${info.size}:${info.mtimeMs}`).join('|')
  const cached = cache.get(first)
  if (cached?.signature === signature) return cached.entry
  let bytes = 0
  let expertBytes = 0
  let hostBytes = 0
  let head
  for (const [index, file] of files.entries()) {
    bytes += stats[index].size
    const gguf = await readGguf(file, { tensors: true })
    if (index === 0) head = gguf
    for (const tensor of gguf.tensors) {
      if (EXPERT_TENSOR.test(tensor.name)) expertBytes += tensor.bytes
      else if (HOST_TENSOR.test(tensor.name)) hostBytes += tensor.bytes
    }
  }
  const summary = summarizeGguf(head.metadata)
  const tags = Array.isArray(head.metadata['general.tags']) ? head.metadata['general.tags'].map(String) : []
  const finetune = typeof head.metadata['general.finetune'] === 'string' ? head.metadata['general.finetune'] : ''
  const entry = {
    file: first,
    files,
    bytes,
    summary,
    tags,
    finetune,
    // MiB of weights by where the engine can place them.
    layout: {
      totalMiB: Math.round(bytes / MIB),
      expertMiB: Math.round(expertBytes / MIB),
      hostMiB: Math.round(hostBytes / MIB),
      denseMiB: Math.round((bytes - expertBytes - hostBytes) / MIB),
    },
  }
  cache.set(first, { signature, entry })
  return entry
}

function modelId(file, taken) {
  const base = path.basename(file).replace(SHARD, '').replace(/\.gguf$/i, '')
  let id = base.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'model'
  if (taken.has(id)) id = `${id}-${createHash('sha1').update(file).digest('hex').slice(0, 6)}`
  taken.add(id)
  return id
}

function isProjector(entry) {
  return entry.summary.type === 'mmproj' || entry.summary.type === 'projector' || /mmproj/i.test(path.basename(entry.file))
}

/** Choose the drafter trained for this model: its declared base name must appear in the model's own name. */
function pairDrafter(model, drafters) {
  const haystacks = [model.summary.name, model.summary.basename, path.basename(model.file)].filter(Boolean).map(normalize)
  let best
  for (const drafter of drafters) {
    const base = normalize(drafter.summary.basename ?? (drafter.summary.name ?? '').replace(/d(?:flash|spark)\d*/i, ''))
    if (base.length < 4 || !haystacks.some(text => text.includes(base))) continue
    // Prefer the longest (most specific) base name, then the smaller file.
    if (!best || base.length > best.base.length || (base.length === best.base.length && drafter.bytes < best.drafter.bytes)) best = { base, drafter }
  }
  return best?.drafter
}

/**
 * Scan directories for loadable models.
 * @param {string[]} directories folders to search; a path to one .gguf file is accepted too
 * @param {{warn(message: string): void}} logger
 * @param {Map<string, object>} [cache] kept by the caller so unchanged files are not read again
 * @returns {Promise<{models: Map<string, object>, skipped: {file: string, reason: string}[]}>}
 */
export async function scanModels(directories, logger, cache = new Map()) {
  const files = []
  const budget = { directories: 0 }
  for (const directory of directories) {
    const info = await stat(directory).catch(() => undefined)
    if (info?.isFile() && /\.gguf$/i.test(directory)) {
      // A single file brings its sibling drafters and shards along.
      await listGguf(path.dirname(directory), MAX_DEPTH, files, budget)
    } else if (info?.isDirectory()) {
      await listGguf(directory, 0, files, budget)
    }
  }
  const firsts = [...new Set(files)].filter((file) => {
    const match = SHARD.exec(file)
    return !match || Number(match[1]) === 1
  }).sort()

  const described = []
  const skipped = []
  for (const file of firsts) {
    try { described.push(await describe(file, cache)) } catch (error) {
      const reason = error?.code === 'ENOENT' ? `a part is missing: ${path.basename(error.path ?? '')}` : String(error?.message ?? error)
      skipped.push({ file, reason })
      logger.warn(`aistra: skipping ${file}: ${reason}`)
    }
  }
  for (const file of cache.keys()) { if (!firsts.includes(file)) cache.delete(file) }

  const drafters = []
  const chat = []
  for (const entry of described) {
    if (DRAFTER_ARCHITECTURES.has(entry.summary.architecture)) {
      const generation = [entry.finetune, ...entry.tags].some(text => /dflash2/i.test(text)) ? 'draft-dflash2' : DRAFTER_ARCHITECTURES.get(entry.summary.architecture)
      drafters.push({ ...entry, specType: generation })
    } else if (!isProjector(entry) && entry.summary.architecture !== 'unknown' && entry.summary.type !== 'adapter') {
      chat.push(entry)
    } else {
      skipped.push({ file: entry.file, reason: 'not a chat model' })
    }
  }

  const taken = new Set()
  const models = new Map()
  for (const entry of chat) {
    const id = modelId(entry.file, taken)
    const drafter = pairDrafter(entry, drafters)
    const quant = /-((?:I?Q\d[\w]*|BF16|F16|F32))(?:-\d{5}-of-\d{5})?\.gguf$/i.exec(path.basename(entry.file))?.[1]
    const name = [entry.summary.name ?? id, quant].filter(Boolean).join(' ')
    models.set(id, {
      id,
      name,
      quant,
      file: entry.file,
      bytes: entry.bytes,
      summary: entry.summary,
      layout: entry.layout,
      hasMtpHead: entry.summary.nextnPredictLayers > 0,
      drafter: drafter && { file: drafter.file, specType: drafter.specType, mib: Math.round(drafter.bytes / MIB), name: drafter.summary.name },
    })
  }
  return { models, skipped }
}
