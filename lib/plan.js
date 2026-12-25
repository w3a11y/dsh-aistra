// Turn one model, the detected GPU, and user settings into llama-server arguments.
//
// The rules encode what was measured on an 8 GB RTX 2070 (PCIe 3, DDR4) with a 35B-A3B MoE model:
//  - keeping every dense layer on the GPU and the experts in RAM beats llama.cpp's automatic split,
//  - the experts used most are cached on the GPU; the larger that cache, the faster the answers,
//    so everything that frees GPU memory for it (8-bit context memory, a smaller context window)
//    raises the speed,
//  - letting the CPU compute part of the cache misses was faster only with a small cache on a
//    cool laptop; with a larger cache, and always once the laptop is hot, uploading every miss
//    was as fast or faster, so the CPU share stays 0 unless the user sets one,
//  - drafting (the model's built-in MTP head, or a DFlash2 drafter) measured slower than plain
//    decoding while experts are in RAM: every drafted token routes to other experts, and the
//    draft context takes GPU memory from the expert cache. It only pays off when verification
//    runs entirely on the GPU.

// --- Estimates, used to choose a layout and to tell the user what a model needs ---------------
// GPU memory the engine needs beyond weights and context: CUDA context and fixed buffers.
const FIXED_MIB = 72
// Context memory: a fixed part plus a part per 1024 tokens, read from the engine's own accounting
// at 32k, 64k and 128k tokens.
const CONTEXT_BASE_MIB = 131
const CONTEXT_MIB_PER_KTOKEN = { f16: 26.6, q8_0: 13.3 }
// Working memory for the smallest read step; larger steps are only chosen while they fit.
const MIN_COMPUTE_MIB = 600
// Working memory that cannot hold cached experts while the model writes.
const COMPUTE_NOT_REUSED_MIB = 180
// A loaded drafter costs its file size plus its own context and buffers.
const DRAFTER_OVERHEAD_MIB = 320
const EXPERT_CACHE_FLOOR_MIB = 256

const DRAFT_LENGTH_FULL_GPU = 7
const DRAFT_LENGTH_OFFLOADED = 3
// Built-in draft head: two tokens when the model is on the GPU whole (the depth its publishers
// recommend), one when experts are in system memory (measured here: longer drafts are slower).
const DRAFT_LENGTH_MTP_FULL_GPU = 2
const DRAFT_LENGTH_MTP_OFFLOADED = 1

// Two slots that share one context: the conversation, and short side requests such as titles.
const SLOTS = 2

// --- Engines older than build 13435 ------------------------------------------------------------
// They cannot size the expert cache themselves, so it is estimated here.
const LEGACY = {
  baseOverheadMiB: 950,
  contextMiBPerKToken: { f16: 21, q8_0: 12 },
  cacheCeilingMiB: 2400,
  // Read step: tokens handled at once, with the GPU memory each size needs beyond the default 512.
  readBatches: [{ tokens: 2048, mib: 400 }, { tokens: 1024, mib: 100 }],
  // The largest step is used only while this much GPU memory still remains for the expert cache.
  cacheGoodMiB: 1200,
}

/** What an engine build can do. An unreadable build number counts as an old engine. */
export function engineFeatures(build) {
  return {
    // --moe-cache-fit sizes the expert cache, the read step and the loading mode from free memory.
    cacheFit: build >= 13435,
    // The CPU computes its share of cache misses while the GPU works.
    cpuShare: build >= 13379,
  }
}

/**
 * @param {object} input
 * @param {object} input.model entry from scanModels
 * @param {{name:string,totalMiB:number,freeMiB:number}|undefined} input.gpu
 * @param {object} input.settings resolved plugin settings
 * @param {number} [input.build] llama.cpp build number of the engine
 * @returns {{args: string[], contextSize: number, placement: string, speculative: string, kv: string, slots: number, readBatch: number|undefined, cpuShare: number, notes: string[], estimate: {gpuMiB?: number, cacheMiB: number, systemMiB: number}}}
 */
export function planLaunch({ model, gpu, settings, build }) {
  const features = engineFeatures(build)
  const notes = []
  const trained = model.summary.contextLength ?? 8192
  const contextSize = Math.max(2048, Math.min(settings.contextSize, trained))
  const args = ['-m', model.file, '-c', String(contextSize), '--parallel', String(SLOTS), '--kv-unified', '--jinja', '--no-webui']
  if (settings.threads > 0) args.push('-t', String(settings.threads))

  const { denseMiB, expertMiB, hostMiB } = model.layout
  const drafter = model.drafter
  const drafterMiB = drafter ? drafter.mib + DRAFTER_OVERHEAD_MIB : 0
  const kTokens = Math.ceil(contextSize / 1024)
  const contextMiB = kv => (features.cacheFit
    ? FIXED_MIB + CONTEXT_BASE_MIB + kTokens * CONTEXT_MIB_PER_KTOKEN[kv]
    : LEGACY.baseOverheadMiB + kTokens * LEGACY.contextMiBPerKToken[kv])
  let placement
  let speculative = 'none'
  let draftLength = 0
  let readBatch
  let cpuShare = 0
  // Full precision unless the user chose otherwise or the experts have to share the GPU.
  let kv = settings.kvCache === 'q8_0' ? 'q8_0' : 'f16'
  // Estimated memory for the chosen layout: GPU memory, and weights held in system memory.
  const estimate = { gpuMiB: 0, cacheMiB: 0, systemMiB: denseMiB + expertMiB + hostMiB }

  const wants = settings.speculative // auto | off | drafter | mtp
  const chooseSpeculative = (fullyOnGpu, budgetLeftMiB) => {
    if (wants === 'off') return
    const mtp = () => { speculative = 'draft-mtp'; draftLength = settings.draftLength || (fullyOnGpu ? DRAFT_LENGTH_MTP_FULL_GPU : DRAFT_LENGTH_MTP_OFFLOADED) }
    if (wants === 'mtp') {
      if (model.hasMtpHead) mtp(); else notes.push('This model has no built-in MTP head; speculative decoding is off.')
      return
    }
    const useDrafter = () => {
      speculative = drafter.specType
      draftLength = settings.draftLength || (fullyOnGpu ? DRAFT_LENGTH_FULL_GPU : DRAFT_LENGTH_OFFLOADED)
    }
    if (wants === 'drafter') {
      if (!drafter) notes.push('No drafter trained for this model was found beside it; speculative decoding is off.')
      else if (drafterMiB > budgetLeftMiB) notes.push('Not enough free GPU memory for the drafter; speculative decoding is off.')
      else useDrafter()
      return
    }
    // Automatic: draft only when the target verifies on the GPU alone.
    if (!fullyOnGpu) {
      if (drafter || model.hasMtpHead) notes.push('Drafting stays off: with experts in system memory it measured slower. It can be forced in the model settings.')
      return
    }
    if (drafter && drafterMiB <= budgetLeftMiB) useDrafter()
  }

  if (!gpu) {
    placement = 'cpu'
    args.push('-ngl', '0')
    notes.push('No GPU was detected; the model runs on the CPU.')
    chooseSpeculative(false, 0)
  } else {
    const budgetMiB = gpu.freeMiB - settings.vramMarginMiB
    const whole = contextKv => denseMiB + expertMiB + contextMiB(contextKv) + MIN_COMPUTE_MIB <= budgetMiB
    // Compact context memory is preferred to moving weights off the GPU.
    if (settings.kvCache === 'auto' && !whole(kv) && whole('q8_0')) kv = 'q8_0'
    if (whole(kv)) {
      placement = 'gpu'
      args.push('-ngl', 'all', '--fit', 'off')
      const usedMiB = denseMiB + expertMiB + contextMiB(kv)
      // The largest read step that still fits.
      const step = LEGACY.readBatches.find(candidate => usedMiB + MIN_COMPUTE_MIB + candidate.mib <= budgetMiB)
      if (step) { readBatch = step.tokens; args.push('-ub', String(readBatch), '-b', String(Math.max(2048, readBatch))) }
      chooseSpeculative(true, budgetMiB - usedMiB - MIN_COMPUTE_MIB - (step?.mib ?? 0))
      estimate.gpuMiB = Math.round(usedMiB + MIN_COMPUTE_MIB + (step?.mib ?? 0))
      estimate.systemMiB = hostMiB
    } else {
      // The experts go to system memory. Compact context memory then leaves more GPU memory for
      // the expert cache, which is what sets the speed.
      if (settings.kvCache === 'auto') kv = 'q8_0'
      const fixedMiB = denseMiB + contextMiB(kv)
      if (expertMiB > 0 && features.cacheFit && fixedMiB + MIN_COMPUTE_MIB <= budgetMiB) {
        placement = 'gpu+cpu-experts'
        // The engine measures the memory itself and takes all that is left for the cache, the
        // read step and pinned system memory.
        args.push('-ngl', 'all', '--cpu-moe', '--fit', 'off', '--moe-cache-fit', '--fit-target', String(Math.max(128, settings.vramMarginMiB)))
        let leftMiB = budgetMiB - fixedMiB - COMPUTE_NOT_REUSED_MIB
        chooseSpeculative(false, leftMiB - EXPERT_CACHE_FLOOR_MIB)
        if (speculative !== 'none' && speculative !== 'draft-mtp') leftMiB -= drafterMiB
        const cacheMiB = Math.max(0, Math.min(expertMiB, settings.expertCacheMiB >= 0 ? settings.expertCacheMiB : leftMiB))
        if (settings.expertCacheMiB >= 0) args.push('--moe-cache-mib', String(settings.expertCacheMiB))
        if (features.cpuShare && cacheMiB > 0 && settings.expertCpuSharePercent > 0) {
          cpuShare = settings.expertCpuSharePercent / 100
          args.push('--moe-cache-cpu-share', cpuShare.toFixed(2))
        }
        estimate.cacheMiB = Math.floor(cacheMiB)
        estimate.gpuMiB = Math.floor(Math.min(budgetMiB, fixedMiB + COMPUTE_NOT_REUSED_MIB + cacheMiB))
        estimate.systemMiB = expertMiB + hostMiB
      } else if (expertMiB > 0 && !features.cacheFit && fixedMiB + LEGACY.readBatches.at(-1).mib <= budgetMiB) {
        placement = 'gpu+cpu-experts'
        args.push('-ngl', 'all', '--cpu-moe', '--fit', 'off')
        const step = LEGACY.readBatches.find((candidate, index) => budgetMiB - fixedMiB - candidate.mib >= (index === 0 ? LEGACY.cacheGoodMiB : EXPERT_CACHE_FLOOR_MIB)) ?? LEGACY.readBatches.at(-1)
        readBatch = step.tokens
        args.push('-ub', String(readBatch), '-b', String(Math.max(2048, readBatch)))
        let leftMiB = budgetMiB - fixedMiB - step.mib
        chooseSpeculative(false, leftMiB - EXPERT_CACHE_FLOOR_MIB)
        if (speculative !== 'none' && speculative !== 'draft-mtp') leftMiB -= drafterMiB
        const cacheMiB = Math.min(expertMiB, LEGACY.cacheCeilingMiB, settings.expertCacheMiB >= 0 ? settings.expertCacheMiB : leftMiB)
        if (cacheMiB >= EXPERT_CACHE_FLOOR_MIB) args.push('--moe-cache-mib', String(Math.floor(cacheMiB)))
        estimate.cacheMiB = cacheMiB >= EXPERT_CACHE_FLOOR_MIB ? Math.floor(cacheMiB) : 0
        estimate.gpuMiB = fixedMiB + step.mib + estimate.cacheMiB
        estimate.systemMiB = expertMiB + hostMiB
      } else {
        // Dense weights and context alone do not fit: let llama.cpp split layers itself.
        placement = 'auto-fit'
        args.push('--fit', 'on', '--fit-target', String(Math.max(256, settings.vramMarginMiB)))
        notes.push('The model and this context window do not fit the graphics memory together; llama.cpp splits the model itself, which is slower. A smaller context window makes it faster.')
        chooseSpeculative(false, 0)
        estimate.gpuMiB = undefined
      }
    }
  }
  if (kv === 'q8_0') args.push('-ctk', 'q8_0', '-ctv', 'q8_0')

  if (speculative !== 'none') {
    args.push('--spec-type', speculative, '--spec-draft-n-max', String(draftLength))
    if (speculative !== 'draft-mtp') {
      args.push('-md', drafter.file)
      if (estimate.gpuMiB !== undefined && gpu) estimate.gpuMiB += drafterMiB
    }
  }
  for (const extra of settings.extraArgs) args.push(extra)
  return { args, contextSize, placement, speculative, kv, slots: SLOTS, readBatch, cpuShare, notes, estimate }
}

/**
 * Read back what the engine chose with --moe-cache-fit from its log lines.
 * @param {string[]} lines engine log lines that start with common_moe_cache_fit
 * @returns {{cacheMiB?: number, reusedMiB?: number, readBatch?: number, pinnedMiB?: number, unchanged: boolean}}
 */
export function parseCacheFit(lines) {
  const fit = { unchanged: false }
  for (const line of lines) {
    let match
    if (/nothing is changed/.test(line)) fit.unchanged = true
    else if ((match = /--moe-cache-mib\s*:\s*(\d+)/.exec(line))) fit.cacheMiB = Number(match[1])
    else if ((match = /--ubatch-size\s*:\s*(\d+)/.exec(line))) {
      fit.readBatch = Number(match[1])
      const reused = /cache keeps (\d+) MiB/.exec(line)
      if (reused) fit.reusedMiB = Number(reused[1])
    } else if ((match = /--load-mode\s*:\s*none \((\d+) MiB/.exec(line))) fit.pinnedMiB = Number(match[1])
  }
  return fit
}
