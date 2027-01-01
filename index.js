// Aistra: local GGUF models as a DSH model provider, served by a built-in llama.cpp engine.

import os from 'node:os'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { AistraAdapter, PROVIDER, effortName, noModelsText } from './lib/adapter.js'
import { Engine } from './lib/engine.js'
import { scanModels } from './lib/models.js'
import { OperationError, createOperations } from './lib/operations.js'
import { SETTINGS, effectiveSettings, parseSetting } from './lib/settings.js'
import { Store } from './lib/store.js'

export const name = 'dsh-aistra'
export const inject = ['llm']

const RESCAN_AFTER_MS = 30_000
const API_PATH = '/aistra/api'
const MAX_BODY_BYTES = 64 * 1024

const gigabytes = bytes => `${(bytes / 1024 ** 3).toFixed(1)} GB`
const seconds = since => `${Math.max(0, Math.round((Date.now() - since) / 1000))} s`

function placementText(loaded) {
  switch (loaded.placement) {
    case 'gpu': return `entirely on the GPU (${loaded.gpu})`
    case 'gpu+cpu-experts': return `main layers on the GPU (${loaded.gpu}), experts in system memory`
    case 'auto-fit': return `split between the GPU (${loaded.gpu}) and system memory by the engine (slower)`
    default: return 'on the CPU'
  }
}

function statusText(state, settings) {
  const status = state.engine
  const lines = []
  if (status.download) {
    lines.push(`Downloading the engine: ${status.download.receivedMiB} of ${status.download.totalMiB} MB. This happens once.`)
  } else if (status.loading) {
    const compiling = status.gpuCode?.parts > 0
      ? ` The graphics driver is compiling the engine's GPU code (${status.gpuCode.parts} parts done), which happens once after a driver or engine update and can take a few minutes.`
      : status.gpuCode?.firstRun ? ' This is the first start since the graphics driver or the engine changed, so the graphics card\'s code is compiled once, which can take a few minutes.' : ''
    lines.push(`Loading ${status.loading.name}: ${seconds(status.loading.since)} so far. A large file loads in seconds when recently used and in several minutes otherwise.${compiling}`)
  } else if (status.loaded && status.reading) {
    lines.push(`${status.loaded.modelName} is reading the prompt: ${status.reading.processed} of ${status.reading.total} tokens.`)
  } else if (status.loaded && status.activeRequests > 0) {
    lines.push(`${status.loaded.modelName} is answering a message (started ${seconds(status.activeSince)} ago). A long first prompt takes a minute or more to read before the first word appears.`)
  } else if (status.loaded) {
    lines.push(`Loaded: ${status.loaded.modelName}, ${placementText(status.loaded)}, ${status.loaded.contextSize}-token context. Loaded in ${status.loaded.loadSeconds.toFixed(1)} s.${status.loaded.needsReload ? ' Its settings changed since; it reloads with them on your next message.' : ''}`)
  } else {
    lines.push(state.models.length > 0 ? 'No model is loaded. A model loads when you send it a message, or from Settings > Models > Run local model.' : noModelsText(settings))
  }
  if (status.lastError) lines.push(`Last load failed: ${status.lastError.message}`)
  const last = status.lastStats
  if (last?.tokensPerSecond !== undefined) {
    const draft = last.draftGenerated ? ` Drafted tokens accepted: ${last.draftAccepted} of ${last.draftGenerated}.` : ''
    lines.push(`Last answer: ${last.outputTokens} tokens at ${Number(last.tokensPerSecond).toFixed(1)} tokens per second. Prompt: ${last.promptTokens} tokens read at ${Number(last.promptTokensPerSecond ?? 0).toFixed(0)} tokens per second, ${last.cachedTokens ?? 0} reused from cache.${draft}`)
  }
  if (state.models.length > 0) {
    lines.push(`Models in ${state.folders.join(', ')}:`)
    for (const model of state.models) {
      const reasoning = model.settings.reasoning === undefined ? '' : `, reasoning ${effortName(model.settings.reasoning).toLowerCase()}`
      lines.push(`- ${model.name}, ${gigabytes(model.bytes)}, context ${model.settings.contextSize}${reasoning} (${path.basename(model.file)})${model.drafter ? `, drafter: ${path.basename(model.drafter.file)}` : ''}`)
    }
  }
  for (const entry of state.skipped) lines.push(`Skipped: ${path.basename(entry.file)} (${entry.reason})`)
  if (status.loaded) {
    const loaded = status.loaded
    const cache = loaded.estimate?.cacheMiB > 0
      ? `, expert cache ${loaded.estimate.cacheMiB} MiB${loaded.cpuShare > 0 ? ` with the CPU computing ${Math.round(loaded.cpuShare * 100)}% of its misses` : ''}`
      : ''
    lines.push(`Details: engine ${loaded.build}, context memory ${loaded.contextMemory === 'q8_0' ? 'compact (8-bit)' : 'full precision'}${cache}${loaded.readBatch ? `, prompt read in steps of ${loaded.readBatch} tokens` : ''}, speculative decoding ${loaded.speculative === 'none' ? 'off' : loaded.speculative}, log ${loaded.logFile}`)
    for (const note of status.loaded.notes) lines.push(`Note: ${note}`)
  }
  return lines.join('\n')
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) { req.resume(); throw new OperationError('The request is too large.') }
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks, size).toString('utf8') || '{}')
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    return body
  } catch { throw new OperationError('The request body must be a JSON object.') }
}

export function apply(ctx, config) {
  const logger = {
    info: message => ctx.logger.info(message),
    warn: message => ctx.logger.warn(message),
  }
  const dataDir = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'aistra')
  const store = new Store(path.join(dataDir, 'settings.json'))
  const ready = store.load().catch((error) => { logger.warn(`aistra: ${error?.message ?? error}; starting with default settings`) })
  // Row config problems are reported once, at start.
  effectiveSettings(config, store.data, undefined, logger.warn)
  const settings = modelId => effectiveSettings(config, store.data, modelId)

  let catalog = { models: new Map(), skipped: [] }
  // Parsed model files, reused while a file's size and date are unchanged.
  const scanCache = new Map()
  let scannedAt = 0
  let scanning
  let registered = false
  const announce = () => {
    try { ctx.emit('llm/models-updated', PROVIDER) } catch (error) { logger.warn(`aistra: could not announce models: ${error?.message ?? error}`) }
  }
  // A small diagnostics file: what this Host process registered and found.
  const writeState = () => mkdir(dataDir, { recursive: true }).then(() => writeFile(path.join(dataDir, 'state.json'), JSON.stringify({
    pid: process.pid,
    updatedAt: new Date().toISOString(),
    provider: PROVIDER,
    registered,
    modelDirs: settings().modelDirs,
    models: [...catalog.models.values()].map(model => ({ id: model.id, name: model.name, file: model.file, layout: model.layout, reasoning: model.summary.reasoning.levels, drafter: model.drafter?.file })),
    skipped: catalog.skipped,
  }, null, 2))).catch(() => {})
  const rescan = () => {
    scanning ??= (async () => {
      await ready
      const folders = settings().modelDirs
      // The default folder exists from the start, so "put a file here" always has a place.
      await mkdir(folders[0], { recursive: true }).catch(() => {})
      const next = await scanModels(folders, logger, scanCache)
      const before = JSON.stringify([...catalog.models.keys()])
      const first = scannedAt === 0
      catalog = next
      scannedAt = Date.now()
      void writeState()
      if (first || JSON.stringify([...next.models.keys()]) !== before) {
        logger.info(`aistra: ${next.models.size} local model(s): ${[...next.models.keys()].join(', ') || 'none'}`)
        announce()
      }
    })().catch((error) => {
      logger.warn(`aistra: model scan failed: ${error?.message ?? error}`)
    }).finally(() => { scanning = undefined })
    return scanning
  }

  const engine = new Engine({ dataDir, settings, logger })
  const adapter = new AistraAdapter({
    models: () => {
      // Pick up models added while DSH runs without blocking the caller.
      if (Date.now() - scannedAt > RESCAN_AFTER_MS) void rescan()
      return catalog.models
    },
    engine,
    settings,
    logger,
  })
  // The first catalog read waits for the first scan so the picker is never empty by accident.
  const listModels = adapter.listModels.bind(adapter)
  adapter.listModels = async (provider) => {
    if (scannedAt === 0) await rescan()
    return listModels(provider)
  }
  const operations = createOperations({ engine, store, settings, catalog: () => catalog, rescan, changed: announce })
  const fresh = async () => {
    if (scannedAt === 0) await rescan()
    return operations.state()
  }

  ctx.effect(() => {
    const unregister = ctx.llm.registerAdapter([PROVIDER], adapter)
    registered = true
    const onExit = () => engine.dispose()
    process.once('exit', onExit)
    return () => {
      process.off('exit', onExit)
      unregister()
      engine.dispose()
    }
  }, 'aistra.engine')

  // --- /aistra command -------------------------------------------------------------------------
  const commands = {
    async status() {
      return statusText(await fresh(), settings())
    },
    async unload() {
      const { unloaded } = await operations.unload()
      return unloaded ? `${unloaded} is unloaded; GPU and system memory are free again.` : 'No model was loaded.'
    },
    async rescan() {
      const { models, skipped } = await operations.rescan()
      const found = models.length > 0 ? `Found ${models.length} model${models.length === 1 ? '' : 's'} in ${settings().modelDirs.join(', ')}: ${models.join(', ')}.` : noModelsText(settings())
      return [found, ...skipped.map(entry => `Skipped: ${path.basename(entry.file)} (${entry.reason})`)].join('\n')
    },
    async add(argument) {
      if (argument === '') throw new OperationError('Give the folder to add, for example: /aistra add D:\\Models')
      const { folder, added } = await operations.addPath(argument)
      return `Now searching ${folder}. ${added.length > 0 ? `Found ${added.length} new model${added.length === 1 ? '' : 's'}: ${added.join(', ')}.` : 'It has no new .gguf model files.'}`
    },
    async set(argument) {
      const [key, ...rest] = argument.split(/\s+/)
      const settable = Object.keys(SETTINGS).filter(candidate => SETTINGS[candidate].kind !== 'strings')
      const current = settings()
      if (!key) return `Settings for every model: ${settable.map(candidate => `${candidate}=${JSON.stringify(current[candidate])}`).join(', ')}. Change one with /aistra set <name> <value>. Settings for one model are in Settings > Models > Run local model.`
      if (!settable.includes(key)) throw new OperationError(`Unknown setting "${key}". Settings: ${settable.join(', ')}.`)
      if (rest.length === 0) throw new OperationError(`Give a value, for example: /aistra set ${key} ${JSON.stringify(SETTINGS[key].default)}`)
      const checked = parseSetting(key, rest.join(' '))
      if ('error' in checked) throw new OperationError(`${key} must be ${checked.error}.`)
      const { needsReload } = await operations.set(key, checked.value)
      return `${key} is now ${JSON.stringify(checked.value)}.${needsReload ? ' The loaded model reloads with it on your next message.' : ''}`
    },
  }
  ctx.inject(['commands'], (inner) => {
    inner.effect(() => inner.commands.register({
      name: 'aistra',
      description: 'Local models: status, unload, rescan, add a model folder, change a setting',
      input: { hint: '[status | unload | rescan | add <folder> | set <name> <value>]' },
      handler: async (invocation) => {
        const input = invocation.rawInput.trim()
        const action = (input.split(/\s+/)[0] || 'status').toLowerCase()
        const argument = input === '' ? '' : input.slice(action.length).trim()
        if (!Object.hasOwn(commands, action)) return { kind: 'error', text: `Unknown action "${action}". Use /aistra, /aistra unload, /aistra rescan, /aistra add <folder> or /aistra set <name> <value>.` }
        try {
          return { kind: 'success', text: await commands[action](argument) }
        } catch (error) {
          return { kind: 'error', text: String(error?.message ?? error) }
        }
      },
    }), 'aistra.command')
  })

  // --- Routes for the Run local model panel ----------------------------------------------------
  const actions = {
    load: body => operations.load(String(body.model ?? '')),
    unload: () => operations.unload(),
    configure: body => operations.configure(String(body.model ?? ''), body.settings),
    set: body => operations.set(String(body.key ?? ''), body.value),
    addPath: body => operations.addPath(body.path),
    removePath: body => operations.removePath(body.path),
    rescan: () => operations.rescan(),
  }
  ctx.inject(['webServer'], (inner) => {
    inner.effect(() => inner.webServer.register({
      kind: 'prefix',
      auth: 'required',
      path: API_PATH,
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') { sendJson(res, 403, { ok: false, message: 'Owner access is required.' }); return }
        const route = new URL(String(req.url), 'http://localhost').pathname.slice(API_PATH.length)
        try {
          if (route === '/state' && req.method === 'GET') { sendJson(res, 200, { ok: true, state: await fresh() }); return }
          if (route === '/engine' && req.method === 'GET') { sendJson(res, 200, { ok: true, now: Date.now(), engine: operations.engineState() }); return }
          if (route === '/action' && req.method === 'POST') {
            const body = await readJsonBody(req)
            if (!Object.hasOwn(actions, body.action)) throw new OperationError(`Unknown action "${body.action}".`)
            const result = await actions[body.action](body)
            sendJson(res, 200, { ok: true, result, state: await fresh() })
            return
          }
          sendJson(res, 404, { ok: false, message: 'Not found.' })
        } catch (error) {
          sendJson(res, error instanceof OperationError ? 400 : 500, { ok: false, message: String(error?.message ?? error) })
        }
      },
    }), 'aistra.routes')
  })

  // --- Agent tool: the same operations the panel offers ----------------------------------------
  ctx.inject(['tools'], (inner) => {
    inner.effect(() => inner.tools.register({
      name: 'local_model',
      description: 'Manage local GGUF models run by the Aistra plugin on this computer. Actions: status (hardware, loaded model, models with their settings and supported reasoning levels), load, unload, configure (context_size, reasoning, speculative for one model), rescan, add_path (a folder or .gguf file). Loading takes seconds to minutes; call status to follow it. Do not unload the model this conversation is running on.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['status', 'load', 'unload', 'configure', 'rescan', 'add_path'] },
          model: { type: 'string', description: 'Model id from status; required for load and configure.' },
          context_size: { type: 'integer', description: 'configure: context window in tokens.' },
          reasoning: { type: 'string', description: 'configure: default reasoning level, one of the model\'s supported levels.' },
          speculative: { type: 'string', enum: ['auto', 'off', 'drafter', 'mtp'], description: 'configure: speculative decoding mode.' },
          path: { type: 'string', description: 'add_path: absolute folder or .gguf file path.' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object' },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }],
      },
      isConcurrencySafe: args => args?.action === 'status',
      execute: async (args) => {
        // Tool results must be plain JSON: absent values are dropped, not sent as undefined.
        const plain = async value => JSON.parse(JSON.stringify(await value))
        const input = args !== null && typeof args === 'object' ? args : {}
        switch (input.action) {
          case 'status': {
            const state = await fresh()
            return plain({ system: state.system, engine: state.engine, models: state.models, folders: state.folders, skipped: state.skipped })
          }
          case 'load': return plain(operations.load(String(input.model ?? '')))
          case 'unload': return plain(operations.unload())
          case 'configure': return plain(operations.configure(String(input.model ?? ''), {
            ...input.context_size === undefined ? {} : { contextSize: input.context_size },
            ...input.reasoning === undefined ? {} : { reasoning: input.reasoning },
            ...input.speculative === undefined ? {} : { speculative: input.speculative },
          }))
          case 'rescan': return plain(operations.rescan())
          case 'add_path': return plain(operations.addPath(input.path))
          default: throw new OperationError(`Unknown action "${input.action}".`)
        }
      },
    }), 'aistra.tool')
  })

  void rescan()
}
