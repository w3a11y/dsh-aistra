// Facts about this computer: processor, memory modules, graphics cards, and their current use.

import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LIVE_TTL_MS = 1500

// SMBIOS memory type codes for the generations still in use.
const MEMORY_TYPES = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5', 35: 'LPDDR5', 30: 'LPDDR4', 29: 'LPDDR3' }

let staticInfo
let live = { at: 0, value: undefined, pending: undefined }

async function windowsHardware() {
  const script = [
    '$ErrorActionPreference = "SilentlyContinue"',
    '$m = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity, Speed, ConfiguredClockSpeed, Manufacturer, SMBIOSMemoryType)',
    '$c = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed',
    '$g = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM)',
    '@{ memory = $m; cpu = $c; video = $g } | ConvertTo-Json -Depth 4 -Compress',
  ].join('; ')
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000 })
  return JSON.parse(stdout)
}

async function readStatic() {
  const cpus = os.cpus()
  const info = {
    cpu: { name: cpus[0]?.model?.trim() ?? 'Unknown processor', cores: undefined, threads: cpus.length, maxMHz: undefined },
    memory: { totalBytes: os.totalmem(), modules: [] },
    video: [],
  }
  if (process.platform !== 'win32') return info
  try {
    const hardware = await windowsHardware()
    if (hardware.cpu) {
      info.cpu.name = String(hardware.cpu.Name ?? info.cpu.name).trim()
      info.cpu.cores = Number(hardware.cpu.NumberOfCores) || undefined
      info.cpu.threads = Number(hardware.cpu.NumberOfLogicalProcessors) || info.cpu.threads
      info.cpu.maxMHz = Number(hardware.cpu.MaxClockSpeed) || undefined
    }
    info.memory.modules = [].concat(hardware.memory ?? []).map(module => ({
      bytes: Number(module.Capacity) || 0,
      speedMHz: Number(module.ConfiguredClockSpeed) || Number(module.Speed) || undefined,
      type: MEMORY_TYPES[module.SMBIOSMemoryType],
      manufacturer: typeof module.Manufacturer === 'string' ? module.Manufacturer.trim() : undefined,
    })).filter(module => module.bytes > 0)
    info.video = [].concat(hardware.video ?? []).map(card => String(card.Name ?? '').trim()).filter(Boolean)
  } catch {
    // The basic facts from Node stay; module details are simply absent.
  }
  return info
}

async function nvidiaGpus() {
  try {
    const { stdout } = await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 10000 })
    return stdout.trim().split(/\r?\n/).filter(Boolean).map((line) => {
      const [name, total, used, utilization, temperature] = line.split(',').map(part => part.trim())
      const number = text => (Number.isFinite(Number(text)) ? Number(text) : undefined)
      const whole = text => (number(text) === undefined ? undefined : Math.round(number(text)))
      return { name, totalMiB: number(total), usedMiB: number(used), utilizationPercent: whole(utilization), temperatureC: whole(temperature) }
    })
  } catch { return undefined }
}

/** Working-set memory of one process in bytes, or undefined when it cannot be read. */
async function processMemory(pid) {
  if (!Number.isInteger(pid)) return undefined
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 })
      const fields = [...stdout.matchAll(/"([^"]*)"/g)].map(match => match[1])
      const kilobytes = Number((fields[4] ?? '').replace(/[^\d]/g, ''))
      return kilobytes > 0 ? kilobytes * 1024 : undefined
    }
    const { stdout } = await run('ps', ['-o', 'rss=', '-p', String(pid)], { timeout: 10000 })
    const kilobytes = Number(stdout.trim())
    return kilobytes > 0 ? kilobytes * 1024 : undefined
  } catch { return undefined }
}

/**
 * Hardware facts plus current memory and GPU use. Live values are cached briefly so several
 * open panels cost one probe.
 * @param {number} [enginePid] the engine process, to report its own memory
 */
export async function systemSnapshot(enginePid) {
  staticInfo ??= readStatic()
  const hardware = await staticInfo
  if (Date.now() - live.at > LIVE_TTL_MS) {
    live.pending ??= (async () => {
      const [gpus, engineBytes] = await Promise.all([nvidiaGpus(), processMemory(enginePid)])
      live = { at: Date.now(), value: { gpus, engineBytes }, pending: undefined }
    })().catch(() => { live.pending = undefined })
    await live.pending
  }
  const gpus = live.value?.gpus
    ?? hardware.video.map(name => ({ name, totalMiB: undefined, usedMiB: undefined, utilizationPercent: undefined, temperatureC: undefined }))
  return {
    cpu: hardware.cpu,
    memory: { totalBytes: hardware.memory.totalBytes, freeBytes: os.freemem(), modules: hardware.memory.modules },
    gpus,
    engineBytes: live.value?.engineBytes,
  }
}
