// The settings table: defaults, value checks, and layering of row config, saved global values and per-model values.

import os from 'node:os'
import path from 'node:path'

export const SETTINGS = {
  // Folders searched for .gguf files, four levels deep.
  modelDirs: { default: [path.join(os.homedir(), 'Models')], kind: 'strings' },
  // Context window offered to DSH; capped by the model's trained context.
  contextSize: { default: 65536, kind: 'integer', min: 2048, max: 1048576, perModel: true },
  // Cap on one answer, thinking included, when a request sets none; 0 means no cap, so an answer
  // can use whatever the context window has left.
  maxOutputTokens: { default: 0, kind: 'integer', min: 0, max: 1048576, perModel: true },
  // Reasoning level a model starts with; used when the model's chat template supports it.
  reasoning: { default: 'off', kind: 'string', perModel: true },
  // Speculative decoding: auto, off, drafter (force the paired drafter) or mtp (the model's own head).
  speculative: { default: 'auto', kind: 'enum', values: ['auto', 'off', 'drafter', 'mtp'], perModel: true },
  // Tokens drafted per step; 0 lets Aistra choose.
  draftLength: { default: 0, kind: 'integer', min: 0, max: 32, perModel: true },
  // GPU cache for experts kept in system memory, in MiB; -1 lets Aistra choose, 0 disables it.
  expertCacheMiB: { default: -1, kind: 'integer', min: -1, max: 1048576, perModel: true },
  // Percent of expert-cache misses the CPU computes instead of uploading them to the GPU.
  expertCpuSharePercent: { default: 0, kind: 'integer', min: 0, max: 100 },
  // GPU memory left unused so the driver never spills into system memory.
  vramMarginMiB: { default: 350, kind: 'integer', min: 0, max: 16384 },
  // CPU threads; 0 uses the engine default.
  threads: { default: 0, kind: 'integer', min: 0, max: 512 },
  // Unload the model after this many idle minutes; 0 keeps it loaded.
  idleUnloadMinutes: { default: 20, kind: 'integer', min: 0, max: 100000 },
  useGpu: { default: true, kind: 'boolean' },
  // Keep what the engine has read on disk, so a reload does not read the prompt again.
  promptCacheOnDisk: { default: true, kind: 'boolean' },
  // Precision of the context kept in GPU memory: f16 is exact, q8_0 takes about half the memory.
  // auto uses q8_0 whenever the model does not fit the GPU whole, because the memory it frees
  // goes to the expert cache.
  kvCache: { default: 'auto', kind: 'enum', values: ['auto', 'f16', 'q8_0'] },
  // Download the pinned official engine on first use.
  autoDownloadRuntime: { default: true, kind: 'boolean' },
  // Use an existing llama.cpp folder instead of the managed engine.
  runtimeDir: { default: '', kind: 'string' },
  // Extra llama-server arguments appended last.
  extraArgs: { default: [], kind: 'strings', allowEmpty: true },
}

export const expandHome = directory => path.resolve(directory.replace(/^~(?=$|[\\/])/, os.homedir()))

/** Check one setting value; returns `{ value }` or `{ error }` describing what is expected. */
export function checkSetting(key, value) {
  const spec = SETTINGS[key]
  if (!spec) return { error: 'a known setting' }
  switch (spec.kind) {
    case 'integer':
      return Number.isInteger(value) && value >= spec.min && value <= spec.max ? { value } : { error: `a whole number from ${spec.min} to ${spec.max}` }
    case 'boolean':
      return typeof value === 'boolean' ? { value } : { error: 'true or false' }
    case 'enum':
      return spec.values.includes(value) ? { value } : { error: `one of ${spec.values.join(', ')}` }
    case 'string':
      return typeof value === 'string' ? { value } : { error: 'text' }
    default:
      return Array.isArray(value) && value.every(item => typeof item === 'string' && item.length > 0) && (spec.allowEmpty || value.length > 0)
        ? { value: [...value] }
        : { error: 'a list of non-empty texts' }
  }
}

/** Parse command text into a value of the setting's kind. */
export function parseSetting(key, text) {
  const spec = SETTINGS[key]
  const unquoted = text.replace(/^"(.*)"$/s, '$1').replace(/^'(.*)'$/s, '$1')
  if (spec.kind === 'integer') return checkSetting(key, /^-?\d+$/.test(unquoted) ? Number(unquoted) : Number.NaN)
  if (spec.kind === 'boolean') return checkSetting(key, { true: true, on: true, yes: true, false: false, off: false, no: false }[unquoted.toLowerCase()])
  if (spec.kind === 'enum') return checkSetting(key, unquoted.toLowerCase())
  if (spec.kind === 'string') return checkSetting(key, unquoted)
  return { error: 'a list; use /aistra add <folder> for model folders' }
}

/** Copy valid values of `source` over `target`, reporting the rest. */
function overlay(target, source, warn, onlyPerModel = false) {
  if (source === null || typeof source !== 'object') return
  for (const [key, spec] of Object.entries(SETTINGS)) {
    if (source[key] === undefined || source[key] === null || (onlyPerModel && !spec.perModel)) continue
    const checked = checkSetting(key, source[key])
    if ('value' in checked) target[key] = checked.value
    else warn(`aistra: ignoring ${key}=${JSON.stringify(source[key])}; expected ${checked.error}`)
  }
}

/**
 * Layer the settings: defaults, then the plugin row's config, then saved global values,
 * then the values saved for one model.
 * @param {unknown} rowConfig
 * @param {{global: object, models: Record<string, object>, paths: string[]}} saved
 * @param {string} [modelId]
 * @param {(message: string) => void} [warn]
 */
export function effectiveSettings(rowConfig, saved, modelId, warn = () => {}) {
  const settings = {}
  for (const [key, spec] of Object.entries(SETTINGS)) settings[key] = Array.isArray(spec.default) ? [...spec.default] : spec.default
  overlay(settings, rowConfig, warn)
  overlay(settings, saved.global, warn)
  if (modelId !== undefined) overlay(settings, saved.models[modelId], warn, true)
  settings.modelDirs = [...new Set([...settings.modelDirs, ...saved.paths].map(expandHome))]
  return settings
}
