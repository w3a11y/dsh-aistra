// The operations behind the panel, the /aistra command and the agent tool: one implementation, three callers.

import { stat } from 'node:fs/promises'
import path from 'node:path'
import { answerReserve, effortName, defaultReasoning } from './adapter.js'
import { planLaunch } from './plan.js'
import { SETTINGS, checkSetting, expandHome } from './settings.js'
import { systemSnapshot } from './system.js'

const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)

export class OperationError extends Error {}

/**
 * @param {object} options
 * @param {import('./engine.js').Engine} options.engine
 * @param {import('./store.js').Store} options.store
 * @param {(modelId?: string) => object} options.settings effective settings
 * @param {() => {models: Map<string, object>, skipped: object[]}} options.catalog
 * @param {() => Promise<void>} options.rescan
 * @param {() => void} options.changed tell DSH that model metadata changed
 */
export function createOperations({ engine, store, settings, catalog, rescan, changed }) {
  const model = (id) => {
    const found = catalog().models.get(id)
    if (!found) throw new OperationError(`There is no local model "${id}". Rescan, then choose a model again.`)
    return found
  }

  /**
   * The GPU as a launch would find it. The engine's own measurement at the last launch is
   * preferred: it leaves out memory the system reserves, which the driver's figures include.
   */
  const planningGpu = (system) => {
    const card = [...system.gpus].filter(gpu => gpu.totalMiB !== undefined).sort((a, b) => b.totalMiB - a.totalMiB)[0]
    if (!card) return undefined
    const atLaunch = engine.status().loaded?.gpuFreeMiB
    if (atLaunch !== undefined) return { name: card.name, totalMiB: card.totalMiB, freeMiB: atLaunch }
    const free = card.totalMiB - (card.usedMiB ?? 0)
    return { name: card.name, totalMiB: card.totalMiB, freeMiB: engine.lastGpu ? Math.min(free, engine.lastGpu.freeMiB) : free }
  }

  const describe = (entry, gpu) => {
    const own = settings(entry.id)
    const plan = planLaunch({ model: entry, gpu: own.useGpu ? gpu : undefined, settings: own, build: engine.expectedBuild(own) })
    const controls = entry.summary.reasoning
    return {
      id: entry.id,
      name: entry.name,
      file: entry.file,
      bytes: entry.bytes,
      architecture: entry.summary.architecture,
      sizeLabel: entry.summary.sizeLabel,
      quant: entry.quant,
      trainedContext: entry.summary.contextLength,
      expertCount: entry.summary.expertCount,
      expertMiB: entry.layout.expertMiB,
      supportsTools: entry.summary.templateSupportsTools,
      drafter: entry.drafter ? { name: entry.drafter.name ?? path.basename(entry.drafter.file), file: entry.drafter.file } : undefined,
      hasMtpHead: entry.hasMtpHead,
      reasoningLevels: controls.levels.map(level => ({ id: level, name: effortName(level) })),
      settings: {
        contextSize: Math.max(2048, Math.min(own.contextSize, entry.summary.contextLength ?? 8192)),
        reasoning: defaultReasoning(entry, own),
        speculative: own.speculative,
      },
      plan: { placement: plan.placement, speculative: plan.speculative, estimate: plan.estimate, notes: plan.notes },
    }
  }

  const operations = {
    /**
     * The engine alone: what is loaded and what it is doing. It reads no hardware, so a status
     * display can ask for it often.
     */
    engineState() {
      const status = engine.status()
      if (!status.loaded) return { ...status, loaded: undefined }
      const { pid: _pid, ...loaded } = status.loaded
      // Past this many tokens a conversation leaves too little of the window for an answer.
      return { ...status, loaded: { ...loaded, promptLimit: loaded.contextSize - answerReserve(loaded.contextSize) } }
    },

    /** Everything the panel shows: this computer, the engine, and each model with its settings. */
    async state() {
      const status = engine.status()
      const system = await systemSnapshot(status.loaded?.pid)
      const gpu = planningGpu(system)
      const { models, skipped } = catalog()
      const global = settings()
      return {
        // The Host's clock, so a browser on another machine still shows correct elapsed times.
        now: Date.now(),
        system,
        engine: operations.engineState(),
        models: [...models.values()].map(entry => describe(entry, gpu)),
        skipped: skipped.map(entry => ({ file: entry.file, reason: entry.reason })),
        folders: global.modelDirs,
        savedFolders: store.data.paths.map(expandHome),
        global: { idleUnloadMinutes: global.idleUnloadMinutes, useGpu: global.useGpu, promptCacheOnDisk: global.promptCacheOnDisk, kvCache: global.kvCache },
      }
    },

    /** Start loading a model; progress and failure show in state(). */
    async load(id) {
      const entry = model(id)
      const status = engine.status()
      if (status.loading) throw new OperationError(`${status.loading.name} is still loading. Wait for it, or unload first.`)
      if (status.activeRequests > 0 && status.loaded?.modelId !== id) throw new OperationError(`${status.loaded?.modelName ?? 'A model'} is answering a message. Wait for it to finish, then load another model.`)
      engine.preload(entry).catch(() => {})
      return { started: entry.name }
    },

    async unload() {
      const status = engine.status()
      const was = status.loaded?.modelName ?? status.loading?.name
      await engine.unload()
      return { unloaded: was }
    },

    /** Save settings for one model; values are checked against what the model supports. */
    async configure(id, patch) {
      const entry = model(id)
      const next = {}
      for (const [key, value] of Object.entries(patch ?? {})) {
        if (!SETTINGS[key]?.perModel) throw new OperationError(`"${key}" is not a per-model setting.`)
        const checked = checkSetting(key, value)
        if ('error' in checked) throw new OperationError(`${key} must be ${checked.error}.`)
        next[key] = checked.value
      }
      if (next.contextSize !== undefined && next.contextSize > (entry.summary.contextLength ?? next.contextSize)) {
        throw new OperationError(`${entry.name} supports at most ${entry.summary.contextLength} tokens of context.`)
      }
      if (next.reasoning !== undefined && !entry.summary.reasoning.levels.includes(next.reasoning)) {
        const levels = entry.summary.reasoning.levels
        throw new OperationError(levels.length > 0 ? `${entry.name} supports these reasoning levels: ${levels.join(', ')}.` : `${entry.name} has no reasoning control.`)
      }
      if (next.speculative === 'drafter' && !entry.drafter) throw new OperationError(`No drafter file for ${entry.name} was found next to it.`)
      if (next.speculative === 'mtp' && !entry.hasMtpHead) throw new OperationError(`${entry.name} has no built-in draft head.`)
      await store.update((data) => { data.models[id] = { ...data.models[id], ...next } })
      changed()
      return { saved: next, needsReload: engine.needsReload() }
    },

    /** Save one global setting. */
    async set(key, value) {
      if (!SETTINGS[key] || SETTINGS[key].kind === 'strings') throw new OperationError(`Unknown setting "${key}".`)
      const checked = checkSetting(key, value)
      if ('error' in checked) throw new OperationError(`${key} must be ${checked.error}.`)
      await store.update((data) => { data.global[key] = checked.value })
      changed()
      return { saved: { [key]: checked.value }, needsReload: engine.needsReload() }
    },

    /** Search another folder for models; a path to a .gguf file adds the folder it is in. */
    async addPath(input) {
      const text = String(input ?? '').trim().replace(/^"(.*)"$/s, '$1')
      if (text === '') throw new OperationError('Give a folder, or the path of a .gguf file.')
      let folder = expandHome(text)
      const info = await stat(folder).catch(() => undefined)
      if (info?.isFile() && /\.gguf$/i.test(folder)) folder = path.dirname(folder)
      else if (!info?.isDirectory()) throw new OperationError(`${folder} is not a folder or a .gguf file on this computer.`)
      const before = new Set(catalog().models.keys())
      if (!settings().modelDirs.some(existing => samePath(existing, folder))) {
        await store.update((data) => { data.paths.push(folder) })
      }
      await rescan()
      const added = [...catalog().models.values()].filter(entry => !before.has(entry.id)).map(entry => entry.name)
      return { folder, added }
    },

    /** Stop searching a folder that was added here. */
    async removePath(input) {
      const folder = expandHome(String(input ?? ''))
      if (!store.data.paths.some(existing => samePath(expandHome(existing), folder))) throw new OperationError(`${folder} was not added here, so it cannot be removed here.`)
      await store.update((data) => { data.paths = data.paths.filter(existing => !samePath(expandHome(existing), folder)) })
      await rescan()
      return { folder }
    },

    async rescan() {
      await rescan()
      const { models, skipped } = catalog()
      return { models: [...models.values()].map(entry => entry.name), skipped }
    },
  }
  return operations
}
