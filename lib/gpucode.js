// The graphics driver compiles the engine's GPU code on first use and keeps the result on disk.
// After a driver or engine update that takes minutes, during which the engine is silent. Aistra
// watches the driver's cache folder so that this step can be told apart from a load that hangs.

import { execFile } from 'node:child_process'
import { watch } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Folder where the NVIDIA driver keeps compiled GPU code, or undefined when it keeps none. */
export function computeCacheDir(env = process.env) {
  if (env.CUDA_CACHE_DISABLE === '1') return undefined
  if (env.CUDA_CACHE_PATH) return env.CUDA_CACHE_PATH
  if (process.platform === 'win32') return env.APPDATA ? path.join(env.APPDATA, 'NVIDIA', 'ComputeCache') : undefined
  return path.join(os.homedir(), '.nv', 'ComputeCache')
}

/**
 * Report each part of GPU code the driver finishes compiling. A folder that does not exist yet,
 * or cannot be watched, reports nothing.
 * @param {(parts: number) => void} onPart called with the number of parts finished so far
 * @param {string} [dir]
 * @returns {() => void} stop watching
 */
export function watchGpuCode(onPart, dir = computeCacheDir()) {
  if (!dir) return () => {}
  const seen = new Set()
  let watcher
  try {
    watcher = watch(dir, { recursive: true }, (_event, name) => {
      if (typeof name !== 'string' || !name.endsWith('.bin') || seen.has(name)) return
      seen.add(name)
      onPart(seen.size)
    })
    watcher.on('error', () => {})
    watcher.unref?.()
  } catch { return () => {} }
  return () => { try { watcher.close() } catch {} }
}

/** Version of the installed NVIDIA driver, or undefined without one. */
export async function gpuDriverVersion() {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=driver_version', '--format=csv,noheader'], { windowsHide: true, timeout: 10000 })
    return stdout.trim().split(/\r?\n/)[0]?.trim() || undefined
  } catch { return undefined }
}

/**
 * Whether this driver and engine build have already answered a request here, which means their
 * GPU code is compiled. The record is a small file in Aistra's data folder.
 */
export async function isPrepared(file, driver, build) {
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    return saved.driver === driver && saved.build === build
  } catch { return false }
}

export async function markPrepared(file, driver, build) {
  await writeFile(file, JSON.stringify({ driver, build, at: new Date().toISOString() }))
}
