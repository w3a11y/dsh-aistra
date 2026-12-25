// Locate the bundled llama.cpp runtime, downloading a pinned official build on first use.

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { access, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

const run = promisify(execFile)

// Official ggml-org/llama.cpp release assets, pinned by SHA-256 as published on the release page.
const BUILD = 'b13712'
/** Build number of the engine Aistra installs itself. */
export const PINNED_BUILD = Number(BUILD.slice(1))
const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}`
const PACKAGES = {
  'win32-x64-cuda': {
    directory: `${BUILD}-win-cuda-13.5-x64`,
    totalMiB: 626,
    archives: [
      { name: `llama-${BUILD}-bin-win-cuda-13.5-x64.zip`, sha256: 'a9e90f33388c6c58017137243b78a17caaf465fe9e1d93f1ffcc80cf48675304' },
      { name: 'cudart-llama-bin-win-cuda-13.5-x64.zip', sha256: 'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba' },
    ],
  },
  'win32-x64-cpu': {
    directory: `${BUILD}-win-cpu-x64`,
    totalMiB: 27,
    archives: [
      { name: `llama-${BUILD}-bin-win-cpu-x64.zip`, sha256: '6581956c33d377e206cb29090cbc36266412b47c2e9a20f710739e7f1ab3957a' },
    ],
  },
}
// Managed engine folders are named after their build, as in b13712-win-cuda-13.5-x64.
const MANAGED_DIRECTORY = /^b\d+-/

const serverName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
const exists = file => access(file).then(() => true, () => false)

async function findServer(directory) {
  if (await exists(path.join(directory, serverName))) return path.join(directory, serverName)
  // Some archives unpack into one subdirectory.
  let entries = []
  try { entries = await readdir(directory, { withFileTypes: true }) } catch { return undefined }
  for (const entry of entries) {
    if (entry.isDirectory() && await exists(path.join(directory, entry.name, serverName))) return path.join(directory, entry.name, serverName)
  }
  return undefined
}

async function hasNvidiaGpu() {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], { windowsHide: true, timeout: 15000 })
    return stdout.trim().length > 0
  } catch { return false }
}

const DOWNLOAD_HELP = 'Aistra could not download its engine (about 630 MB from github.com). Check the internet connection, then send the message again.'

async function download(url, file, sha256, onProgress, signal, logger) {
  let response
  try {
    response = await fetch(url, { signal, redirect: 'follow' })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(`${DOWNLOAD_HELP} (${error?.cause?.code ?? error?.message ?? error})`)
  }
  if (!response.ok || response.body === null) throw new Error(`${DOWNLOAD_HELP} (HTTP ${response.status})`)
  const total = Number(response.headers.get('content-length') ?? 0)
  const hash = createHash('sha256')
  let received = 0
  let reported = 0
  const body = Readable.fromWeb(response.body)
  body.on('data', (chunk) => {
    hash.update(chunk)
    received += chunk.length
    if (received - reported >= 32 * 1024 * 1024) { reported = received; onProgress(received, total) }
  })
  try {
    await pipeline(body, createWriteStream(file))
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(`${DOWNLOAD_HELP} (${error?.code ?? error?.message ?? error})`)
  }
  const digest = hash.digest('hex')
  if (digest !== sha256) {
    await rm(file, { force: true })
    logger.warn(`aistra: checksum mismatch for ${path.basename(file)}: expected ${sha256}, got ${digest}`)
    throw new Error(`The engine download was damaged (checksum mismatch for ${path.basename(file)}). Send the message again to download it again.`)
  }
}

/**
 * Resolve the llama-server executable.
 * @param {object} options
 * @param {string} options.dataDir plugin data directory
 * @param {string} [options.runtimeDir] user-supplied llama.cpp directory; never downloaded into
 * @param {boolean} options.allowDownload
 * @param {{info(message: string): void, warn(message: string): void}} options.logger
 * @param {(progress: {receivedMiB: number, totalMiB: number}) => void} [options.onDownload]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{server: string, build: string}>}
 */
export async function resolveRuntime({ dataDir, runtimeDir, allowDownload, logger, onDownload, signal }) {
  if (runtimeDir) {
    const server = await findServer(runtimeDir)
    if (!server) throw new Error(`The engine folder set as runtimeDir has no ${serverName}: ${runtimeDir}. Fix it with /aistra set runtimeDir <folder>, or clear it with /aistra set runtimeDir "" to let Aistra download its own engine.`)
    return { server, build: 'custom' }
  }

  const root = path.join(dataDir, 'runtime')
  const nvidia = await hasNvidiaGpu()
  const key = `${process.platform}-${process.arch}-${nvidia ? 'cuda' : 'cpu'}`
  const pack = PACKAGES[key]
  if (pack) {
    const server = await findServer(path.join(root, pack.directory))
    if (server) return { server, build: pack.directory }
  }
  // An engine of another build: used when the pinned one cannot be downloaded.
  let fallback
  try {
    for (const entry of (await readdir(root, { withFileTypes: true })).filter(entry => entry.isDirectory() && !entry.name.endsWith('.partial')).sort().reverse()) {
      const server = await findServer(path.join(root, entry.name))
      if (server) { fallback = { server, build: entry.name }; break }
    }
  } catch {}

  if (!pack || !allowDownload) {
    if (fallback) return fallback
    if (!pack) throw new Error(`Aistra cannot download an engine for this system (${key}). Install llama.cpp yourself, then run /aistra set runtimeDir <folder containing ${serverName}>.`)
    throw new Error('The engine is not installed and automatic download is off. Run /aistra set autoDownloadRuntime true, or /aistra set runtimeDir <folder containing llama-server>.')
  }

  const target = path.join(root, pack.directory)
  const partial = `${target}.partial`
  try {
    await rm(partial, { recursive: true, force: true })
    await mkdir(partial, { recursive: true })
    // Sizes of the pinned archives, used when the server sends no length.
    let doneMiB = 0
    for (const archive of pack.archives) {
      const file = path.join(partial, archive.name)
      logger.info(`aistra: downloading engine ${archive.name}`)
      let lastMiB = 0
      await download(`${RELEASE}/${archive.name}`, file, archive.sha256, (received, total) => {
        lastMiB = Math.round(received / 1048576)
        logger.info(`aistra: ${archive.name} ${lastMiB}${total > 0 ? ` / ${Math.round(total / 1048576)}` : ''} MiB`)
        onDownload?.({ receivedMiB: doneMiB + lastMiB, totalMiB: pack.totalMiB })
      }, signal, logger)
      doneMiB += lastMiB
      // bsdtar ships with Windows 10 and later and reads zip archives.
      await run('tar', ['-xf', file, '-C', partial], { windowsHide: true, timeout: 10 * 60_000 })
      await rm(file, { force: true })
    }
    if (!await findServer(partial)) throw new Error(`the downloaded engine does not contain ${serverName}`)
    await rm(target, { recursive: true, force: true })
    await rename(partial, target)
  } catch (error) {
    await rm(partial, { recursive: true, force: true }).catch(() => {})
    if (!fallback || signal?.aborted) throw error
    // An update that cannot be downloaded now does not stop the engine already installed.
    logger.warn(`aistra: the engine update to ${BUILD} could not be installed (${error?.message ?? error}); keeping ${fallback.build}`)
    return fallback
  }
  logger.info(`aistra: engine ${pack.directory} installed`)
  // Older managed builds are removed: each takes several hundred MB.
  try {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== pack.directory && MANAGED_DIRECTORY.test(entry.name)) {
        await rm(path.join(root, entry.name), { recursive: true, force: true })
        logger.info(`aistra: removed the older engine ${entry.name}`)
      }
    }
  } catch {}
  return { server: await findServer(target), build: pack.directory }
}

/**
 * The llama.cpp build number of an engine, read from the engine itself, so that a folder the
 * user supplies is recognized too. Undefined when it cannot be read.
 * @param {string} server llama-server executable
 * @returns {Promise<number|undefined>}
 */
export async function detectBuild(server) {
  try {
    const { stdout, stderr } = await run(server, ['--version'], { windowsHide: true, timeout: 60000, cwd: path.dirname(server) })
    const match = /\(build (\d+)/.exec(`${stdout}\n${stderr}`) ?? /\bb(\d{4,})\b/.exec(`${stdout}\n${stderr}`)
    return match ? Number(match[1]) : undefined
  } catch { return undefined }
}

/**
 * Ask the engine which GPU it will use and how much memory is free right now.
 * @param {string} server llama-server executable
 * @returns {Promise<{id:string,name:string,totalMiB:number,freeMiB:number}|undefined>}
 */
export async function detectGpu(server) {
  try {
    const { stdout, stderr } = await run(server, ['--list-devices'], { windowsHide: true, timeout: 60000, cwd: path.dirname(server) })
    const devices = []
    for (const line of `${stdout}\n${stderr}`.split(/\r?\n/)) {
      const match = /^\s*(\w+\d*):\s+(.+?)\s+\((\d+)\s+MiB,\s+(\d+)\s+MiB free\)/.exec(line)
      if (match) devices.push({ id: match[1], name: match[2], totalMiB: Number(match[3]), freeMiB: Number(match[4]) })
    }
    // One GPU is planned for; the largest wins when several are present.
    devices.sort((a, b) => b.totalMiB - a.totalMiB)
    return devices[0]
  } catch { return undefined }
}
