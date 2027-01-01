// Owns the one llama-server process: starts it for a model, keeps it warm, stops it when idle.

import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { promisify } from 'node:util'
import { PINNED_BUILD, detectBuild, detectGpu, resolveRuntime } from './runtime.js'
import { parseCacheFit, planLaunch } from './plan.js'
import { gpuDriverVersion, isPrepared, markPrepared, watchGpuCode } from './gpucode.js'

const run = promisify(execFile)
const LOAD_TIMEOUT_MS = 20 * 60_000
const STOP_GRACE_MS = 4000
// Settings that change how the engine is started; a change to any of them needs a reload.
const LAUNCH_SETTINGS = ['contextSize', 'speculative', 'draftLength', 'expertCacheMiB', 'expertCpuSharePercent', 'vramMarginMiB', 'threads', 'useGpu', 'runtimeDir', 'extraArgs', 'promptCacheOnDisk', 'kvCache']

// The conversation lives in slot 0; short side requests such as session titles use slot 1.
export const MAIN_SLOT = 0
export const SIDE_SLOT = 1
// Prompt cache on disk: the engine's memory of what it has read, kept across restarts.
const CACHE_MIN_TOKENS = 2048
// Idle time after an answer before the cache is written.
const CACHE_SAVE_IDLE_MS = 30_000
// After the first write, write again only when the conversation has grown this much, or on unload.
const CACHE_SAVE_GROWTH = 2
// Measured: about 58 KB per token including checkpoints.
const CACHE_BYTES_PER_TOKEN = 64 * 1024
const CACHE_FREE_MARGIN_BYTES = 3 * 1024 ** 3
const CACHE_REQUEST_TIMEOUT_MS = 5 * 60_000
// A request that has shown no sign of life for this long no longer counts as answering.
const STALE_LEASE_MS = 10 * 60_000

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason ?? new Error('aborted')); return }
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason ?? new Error('aborted')) }, { once: true })
})

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.unref()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

/** Stop an engine a crashed DSH left behind; it would hold the GPU and tens of GB of memory. */
async function reapOrphan(pidFile, logger) {
  let pid
  try { pid = Number((await readFile(pidFile, 'utf8')).trim()) } catch { return }
  await rm(pidFile, { force: true })
  if (!Number.isInteger(pid) || pid <= 0) return
  try {
    // Only a process that still is llama-server is ours to stop; the id may have been reused.
    const { stdout } = process.platform === 'win32'
      ? await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 })
      : await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 15000 })
    if (!/llama-server/i.test(stdout)) return
    process.kill(pid)
    logger.info(`aistra: stopped a leftover engine process (${pid})`)
  } catch {}
}

export const launchSignature = settings => JSON.stringify(LAUNCH_SETTINGS.map(key => settings[key]))

export class Engine {
  /**
   * @param {object} options
   * @param {string} options.dataDir
   * @param {(modelId: string) => object} options.settings effective settings for one model
   * @param {{info(m: string): void, warn(m: string): void}} options.logger
   */
  constructor({ dataDir, settings, logger }) {
    this.dataDir = dataDir
    this.settings = settings
    this.logger = logger
    this.current = undefined // the running engine session
    this.queue = Promise.resolve()
    this.active = 0
    this.activeSince = undefined
    this.download = undefined // { receivedMiB, totalMiB } while the engine downloads
    this.loading = undefined // { modelId, name, since } from the request until the model is ready
    this.loadAbort = undefined // cancels the load in progress
    this.lastError = undefined // { modelId, message, at } of the latest failed load
    this.idleTimer = undefined
    this.cacheTimer = undefined
    this.reading = undefined // { processed, total, cached } while a prompt is being read
    this.lastStats = undefined
    this.disposed = false
    this.leases = new Set() // requests in progress, each { touched, release }
    this.leaseWatch = undefined
    this.buildNumber = undefined // llama.cpp build of the engine last started
  }

  /** The engine build a launch would use, as far as it is known before starting. */
  expectedBuild(settings) {
    return this.buildNumber ?? (settings.runtimeDir ? undefined : PINNED_BUILD)
  }

  /** Serialize starts and stops so two requests never race two processes onto one GPU. */
  exclusive(task) {
    const next = this.queue.then(task, task)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /**
   * Make sure `model` is loaded with its current settings and return how to reach it.
   * @param {object} model entry from scanModels
   * @param {AbortSignal} [signal]
   */
  async acquire(model, signal) {
    const session = await this.exclusive(async () => {
      if (this.disposed) throw new Error('Aistra is shutting down')
      const settings = this.settings(model.id)
      const signature = launchSignature(settings)
      const running = this.current && this.current.child.exitCode === null ? this.current : undefined
      if (running?.modelId === model.id && (running.signature === signature || this.active > 0)) return running
      if (running && this.active > 0) {
        throw new Error(`Another local model (${running.modelName}) is still answering, and only one local model runs at a time. Wait for it to finish or stop it, then send the message again.`)
      }
      await this.stopCurrent({ save: true })
      this.loading = { modelId: model.id, name: model.name, since: Date.now() }
      this.loadAbort = new AbortController()
      this.lastError = undefined
      const combined = signal ? AbortSignal.any([signal, this.loadAbort.signal]) : this.loadAbort.signal
      try {
        return await this.start(model, settings, signature, combined)
      } catch (error) {
        if (this.loadAbort.signal.aborted) throw new Error('Loading was cancelled.')
        if (!combined.aborted) this.lastError = { modelId: model.id, message: String(error?.message ?? error), at: Date.now() }
        throw error
      } finally {
        this.loading = undefined
        this.loadAbort = undefined
        this.download = undefined
      }
    })
    this.active++
    this.activeSince ??= Date.now()
    clearTimeout(this.idleTimer)
    clearTimeout(this.cacheTimer)
    let released = false
    const lease = {
      baseURL: session.baseURL,
      apiKey: session.apiKey,
      plan: session.plan,
      logFile: session.logFile,
      touched: Date.now(),
      /** Mark the request as alive; a request silent for too long is released by the watch. */
      touch: () => { lease.touched = Date.now() },
      /** Report how far the engine has read the prompt of a main-slot request. */
      progress: (reading) => { if (!released) this.reading = reading },
      /** @param {object} [stats] timings of the finished request; `main` marks a main-slot request. */
      release: (stats) => {
        if (released) return
        released = true
        this.leases.delete(lease)
        if (this.leases.size === 0) { clearInterval(this.leaseWatch); this.leaseWatch = undefined }
        this.active--
        if (this.active === 0) { this.activeSince = undefined; this.reading = undefined }
        if (stats?.main) {
          this.reading = undefined
          if (stats.partial) {
            // A cancelled request still leaves what it read in the engine.
            session.contextTokens = stats.readTokens
          } else {
            this.lastStats = { modelId: model.id, at: Date.now(), ...stats }
            session.contextTokens = (stats.promptTokens ?? 0) + (stats.cachedTokens ?? 0) + (stats.outputTokens ?? 0)
            // An answer means this driver's GPU code is compiled; later starts need no warning.
            if (session.gpuCode?.firstRun) {
              session.gpuCode.firstRun = false
              void markPrepared(this.preparedFile(), session.gpuCode.driver, session.build).catch(() => {})
            }
          }
        }
        this.armIdleTimer()
        this.armCacheTimer()
      },
    }
    this.leases.add(lease)
    this.watchLeases()
    return lease
  }

  /**
   * A caller that drops a request without finishing or cancelling it would otherwise count as
   * answering forever, which keeps the model loaded. Such a request is released once it has
   * been silent for STALE_LEASE_MS.
   */
  watchLeases() {
    if (this.leaseWatch) return
    this.leaseWatch = setInterval(() => {
      const limit = Date.now() - STALE_LEASE_MS
      for (const lease of [...this.leases]) {
        if (lease.touched > limit) continue
        this.logger.warn('aistra: released a request that was abandoned without being finished')
        lease.release()
      }
    }, 60_000)
    this.leaseWatch.unref?.()
  }

  /** Load a model without sending it a request; the result shows in status(). */
  preload(model) {
    return this.acquire(model).then((lease) => { lease.release() })
  }

  armIdleTimer() {
    clearTimeout(this.idleTimer)
    const session = this.current
    if (this.active > 0 || !session) return
    const minutes = this.settings(session.modelId).idleUnloadMinutes
    if (!(minutes > 0)) return
    this.idleTimer = setTimeout(() => {
      this.exclusive(async () => {
        if (this.active > 0 || !this.current) return
        this.logger.info(`aistra: unloading ${this.current.modelId} after ${minutes} idle minutes`)
        await this.stopCurrent({ save: true })
      }).catch((error) => { this.logger.warn(`aistra: idle unload failed: ${error?.message ?? error}`) })
    }, minutes * 60_000)
    this.idleTimer.unref?.()
  }

  // --- Prompt cache on disk ------------------------------------------------------------------

  /** Record of the driver and engine build whose GPU code is known to be compiled. */
  preparedFile() {
    return path.join(this.dataDir, 'gpu-code.json')
  }

  cachePaths(modelId) {
    const dir = path.join(this.dataDir, 'cache')
    return { dir, name: `${modelId}.bin`, file: path.join(dir, `${modelId}.bin`), meta: path.join(dir, `${modelId}.json`) }
  }

  async slotAction(session, action, filename) {
    const response = await fetch(`${session.baseURL}/slots/${MAIN_SLOT}?action=${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${session.apiKey}` },
      body: JSON.stringify({ filename }),
      signal: AbortSignal.timeout(CACHE_REQUEST_TIMEOUT_MS),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body?.error?.message ?? `HTTP ${response.status}`)
    return body
  }

  /** After a load: give the engine back what it had read before it was last stopped. */
  async restoreCache(session, model) {
    if (!session.cacheOnDisk) return
    const { name, file, meta } = this.cachePaths(model.id)
    let saved
    try { saved = JSON.parse(await readFile(meta, 'utf8')) } catch { return }
    // A cache is only valid for the exact model file and engine build it was made with, and must
    // fit the context.
    if (saved.modelFile !== model.file || saved.modelBytes !== model.bytes || saved.kv !== session.kv || saved.build !== session.build || !(saved.tokens + 256 <= session.plan.contextSize)) return
    try {
      const started = Date.now()
      const result = await this.slotAction(session, 'restore', name)
      session.contextTokens = session.savedTokens = Number(result.n_restored) || saved.tokens
      session.restored = { tokens: session.contextTokens, seconds: (Date.now() - started) / 1000 }
      this.logger.info(`aistra: restored ${session.contextTokens} cached prompt tokens in ${session.restored.seconds.toFixed(1)} s`)
    } catch (error) {
      this.logger.warn(`aistra: the saved prompt cache could not be restored (${error?.message ?? error}); it will be rebuilt`)
      await rm(meta, { force: true }).catch(() => {})
      await rm(file, { force: true }).catch(() => {})
    }
  }

  /** Write what the engine has read to disk, when it changed and the disk has room. */
  async saveCache(session) {
    if (!session?.cacheOnDisk || session.loadedAt === undefined || session.child.exitCode !== null) return
    if (!(session.contextTokens >= CACHE_MIN_TOKENS) || session.contextTokens === session.savedTokens) return
    const { dir, name, file, meta } = this.cachePaths(session.modelId)
    try {
      const existing = await stat(file).then(info => info.size, () => 0)
      const disk = await statfs(dir)
      const needed = session.contextTokens * CACHE_BYTES_PER_TOKEN + CACHE_FREE_MARGIN_BYTES - existing
      if (disk.bavail * disk.bsize < needed) {
        if (!session.cacheSkipped) this.logger.warn(`aistra: not enough free disk space in ${dir} to keep the prompt cache (${Math.round(needed / 1024 ** 3)} GB needed)`)
        session.cacheSkipped = true
        return
      }
      // The description is removed first, so a write that is cut short never passes for a valid cache.
      await rm(meta, { force: true })
      const started = Date.now()
      const result = await this.slotAction(session, 'save', name)
      const tokens = Number(result.n_saved) || session.contextTokens
      await writeFile(meta, JSON.stringify({ modelFile: session.modelFile, modelBytes: session.modelBytes, kv: session.kv, build: session.build, tokens, bytes: result.n_written, savedAt: new Date().toISOString() }))
      session.savedTokens = session.contextTokens
      session.cacheBytes = Number(result.n_written) || undefined
      this.logger.info(`aistra: saved ${tokens} cached prompt tokens to disk (${Math.round((result.n_written ?? 0) / 1048576)} MiB) in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    } catch (error) {
      this.logger.warn(`aistra: the prompt cache could not be saved (${error?.message ?? error})`)
    }
  }

  /** After an answer: save once the engine has been idle a while, if enough is new. */
  armCacheTimer() {
    clearTimeout(this.cacheTimer)
    const session = this.current
    if (this.active > 0 || !session?.cacheOnDisk || !(session.contextTokens >= CACHE_MIN_TOKENS)) return
    const worthIt = session.savedTokens === undefined || session.contextTokens >= session.savedTokens * CACHE_SAVE_GROWTH
    if (!worthIt) return
    this.cacheTimer = setTimeout(() => {
      this.exclusive(async () => {
        if (this.active > 0 || this.current !== session) return
        await this.saveCache(session)
      }).catch(() => {})
    }, CACHE_SAVE_IDLE_MS)
    this.cacheTimer.unref?.()
  }

  async start(model, settings, signature, signal) {
    const logDir = path.join(this.dataDir, 'logs')
    await mkdir(logDir, { recursive: true })
    const pidFile = path.join(this.dataDir, 'engine.pid')
    // Before measuring free GPU memory: a leftover engine would still be holding it.
    await reapOrphan(pidFile, this.logger)
    const runtime = await resolveRuntime({
      dataDir: this.dataDir,
      runtimeDir: settings.runtimeDir,
      allowDownload: settings.autoDownloadRuntime,
      logger: this.logger,
      onDownload: (progress) => { this.download = progress },
      signal,
    })
    this.download = undefined
    this.buildNumber = await detectBuild(runtime.server)
    const gpu = settings.useGpu ? await detectGpu(runtime.server) : undefined
    this.lastGpu = gpu
    const plan = planLaunch({ model, gpu, settings, build: this.buildNumber })
    // The driver compiles the engine's GPU code on first use: once per driver and engine build.
    const driver = gpu ? await gpuDriverVersion() : undefined
    const gpuCode = { driver, parts: 0, at: undefined, firstRun: driver !== undefined && !(await isPrepared(this.preparedFile(), driver, runtime.build)) }
    const port = await freePort()
    const apiKey = randomBytes(24).toString('hex')
    const logFile = path.join(logDir, 'engine.log')
    // The log of the previous run is kept once, for looking back after a reload.
    await rename(logFile, path.join(logDir, 'engine.previous.log')).catch(() => {})
    const log = createWriteStream(logFile, { flags: 'w' })
    // The log is a convenience: no failure to write it may reach the Host as an unhandled error.
    let logOpen = true
    const closeLog = () => { if (logOpen) { logOpen = false; log.end() } }
    log.on('error', () => { logOpen = false })
    const cache = this.cachePaths(model.id)
    if (settings.promptCacheOnDisk) await mkdir(cache.dir, { recursive: true })
    const args = [
      ...plan.args,
      ...settings.promptCacheOnDisk ? ['--slot-save-path', cache.dir] : [],
      '--host', '127.0.0.1', '--port', String(port), '--api-key', apiKey, '--alias', model.id,
    ]
    log.write(`# ${new Date().toISOString()} ${runtime.server}\n# ${args.map(arg => (arg === apiKey ? '<key>' : arg)).join(' ')}\n`)
    this.logger.info(`aistra: loading ${model.id} (${plan.placement}, context ${plan.contextSize}, speculative ${plan.speculative})${gpu ? ` on ${gpu.name}, ${gpu.freeMiB} MiB free` : ''}`)
    for (const note of plan.notes) this.logger.info(`aistra: ${note}`)

    const child = spawn(runtime.server, args, { cwd: path.dirname(runtime.server), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    if (child.pid !== undefined) await writeFile(pidFile, String(child.pid)).catch(() => {})
    const stopWatching = gpu ? watchGpuCode((parts) => {
      if (gpuCode.parts === 0) this.logger.info('aistra: the graphics driver is compiling the engine\'s GPU code; this happens once after a driver or engine update and can take a few minutes')
      gpuCode.parts = parts
      gpuCode.at = Date.now()
    }) : () => {}
    const tail = []
    const fitLines = [] // what the engine chose for the expert cache
    const capture = (chunk) => {
      if (logOpen) log.write(chunk)
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (!line.trim()) continue
        tail.push(line)
        if (tail.length > 30) tail.shift()
        if (fitLines.length < 40 && line.includes('common_moe_cache_fit')) fitLines.push(line)
      }
    }
    child.stdout.on('data', capture)
    child.stderr.on('data', capture)
    child.stdout.on('error', () => {})
    child.stderr.on('error', () => {})
    const session = {
      modelId: model.id, modelName: model.name, modelFile: model.file, modelBytes: model.bytes, signature, child,
      baseURL: `http://127.0.0.1:${port}`, apiKey, plan, gpu, build: runtime.build, logFile, startedAt: Date.now(), loadedAt: undefined,
      cacheOnDisk: settings.promptCacheOnDisk === true, contextTokens: 0, savedTokens: undefined, restored: undefined,
      kv: plan.kv, gpuCode,
    }
    let spawnError
    child.on('error', (error) => { spawnError = error; closeLog() })
    // Output can still arrive after 'exit'; the log closes once both pipes have ended.
    child.on('close', closeLog)
    child.on('exit', (code, signalName) => {
      stopWatching()
      void rm(pidFile, { force: true }).catch(() => {})
      if (this.current === session) {
        this.current = undefined
        if (!session.stopping) this.logger.warn(`aistra: engine exited unexpectedly (code ${code ?? signalName}); see ${logFile}`)
      }
    })
    this.current = session

    try {
      const deadline = Date.now() + LOAD_TIMEOUT_MS
      for (;;) {
        if (spawnError) throw new Error(`The engine could not start (${spawnError.message}). Engine: ${runtime.server}`)
        if (child.exitCode !== null) {
          if (tail.some(line => /out of memory|unable to allocate|failed to allocate|bad_alloc/i.test(line))) {
            throw new Error(`${model.name} does not fit in memory on this computer. Close other apps that use the GPU, choose a smaller context window, or use a smaller model file. Engine log: ${logFile}`)
          }
          const last = tail.filter(line => /error|failed|unable|invalid/i.test(line)).at(-1) ?? tail.at(-1) ?? `exit code ${child.exitCode}`
          throw new Error(`The engine stopped while loading ${model.name}. Last engine message: "${last.trim().slice(0, 300)}". Full log: ${logFile}`)
        }
        if (Date.now() > deadline) throw new Error(`${model.name} did not finish loading within 20 minutes. Try again; if it repeats, see ${logFile}.`)
        try {
          const response = await fetch(`${session.baseURL}/health`, { signal: AbortSignal.timeout(3000) })
          if (response.ok) break
        } catch {}
        await sleep(500, signal)
      }
    } catch (error) {
      await this.stopCurrent()
      throw signal?.aborted ? new Error('Loading was cancelled.') : error
    }
    session.loadedAt = Date.now()
    if (fitLines.length > 0) {
      // Replace the estimates by what the engine measured and chose.
      const fit = parseCacheFit(fitLines)
      if (fit.unchanged) plan.notes.push('The engine could not make room for an expert cache at this context window, so answers are slower. A smaller context window fixes this.')
      if (fit.cacheMiB !== undefined) plan.estimate.cacheMiB = fit.cacheMiB + (fit.reusedMiB ?? 0)
      if (fit.readBatch !== undefined) plan.readBatch = fit.readBatch
      session.pinnedMiB = fit.pinnedMiB
    }
    this.logger.info(`aistra: ${model.id} ready in ${((session.loadedAt - session.startedAt) / 1000).toFixed(1)} s${gpuCode.parts > 0 ? `, which includes compiling ${gpuCode.parts} parts of GPU code` : ''}`)
    await this.restoreCache(session, model)
    return session
  }

  /** @param {{save?: boolean}} [options] `save` writes the prompt cache first; only for a planned stop of an idle engine. */
  async stopCurrent({ save = false } = {}) {
    const session = this.current
    if (!session) return
    clearTimeout(this.cacheTimer)
    if (save && this.active === 0) await this.saveCache(session)
    this.current = undefined
    session.stopping = true
    const child = session.child
    if (child.exitCode !== null || child.pid === undefined) return
    const exited = new Promise(resolve => child.once('exit', resolve))
    try { child.kill() } catch { return }
    const timer = setTimeout(() => { try { child.kill('SIGKILL') } catch {} }, STOP_GRACE_MS)
    await exited
    clearTimeout(timer)
  }

  /** Unload now, cancelling a load in progress. */
  async unload() {
    clearTimeout(this.idleTimer)
    // The abort is not queued: it must reach a load that currently holds the queue.
    this.loadAbort?.abort()
    await this.exclusive(() => this.stopCurrent({ save: true }))
  }

  /** Whether the loaded model was started with settings that have since changed. */
  needsReload() {
    const session = this.current
    return session?.loadedAt !== undefined && session.signature !== launchSignature(this.settings(session.modelId))
  }

  status() {
    const session = this.current
    const code = session?.gpuCode
    return {
      loaded: session && session.loadedAt !== undefined ? {
        modelId: session.modelId,
        modelName: session.modelName,
        pid: session.child.pid,
        placement: session.plan.placement,
        contextSize: session.plan.contextSize,
        speculative: session.plan.speculative,
        estimate: session.plan.estimate,
        gpuFreeMiB: session.gpu?.freeMiB,
        contextMemory: session.plan.kv,
        readBatch: session.plan.readBatch,
        cpuShare: session.plan.cpuShare,
        pinnedMiB: session.pinnedMiB,
        notes: session.plan.notes,
        gpu: session.gpu?.name,
        build: session.build,
        loadSeconds: (session.loadedAt - session.startedAt) / 1000,
        logFile: session.logFile,
        needsReload: this.needsReload(),
        contextTokens: session.contextTokens,
        restored: session.restored,
        cacheOnDisk: session.cacheOnDisk,
        cacheBytes: session.cacheBytes,
      } : undefined,
      loading: this.loading,
      download: this.download,
      reading: this.reading,
      // The one-time compiling of GPU code, while it can explain a wait.
      gpuCode: code && (code.firstRun || code.parts > 0) ? { firstRun: code.firstRun, parts: code.parts, at: code.at } : undefined,
      lastError: this.lastError,
      activeRequests: this.active,
      activeSince: this.activeSince,
      lastStats: this.lastStats,
    }
  }

  dispose() {
    this.disposed = true
    clearTimeout(this.idleTimer)
    clearTimeout(this.cacheTimer)
    clearInterval(this.leaseWatch)
    this.loadAbort?.abort()
    const session = this.current
    this.current = undefined
    if (session && session.child.exitCode === null) {
      session.stopping = true
      try { session.child.kill() } catch {}
    }
  }
}
