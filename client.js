// Browser half of Aistra: the "Run local model" panel in Settings > Models, and the model status
// entry below the message box of a session.
// It talks to the Host half over aistra/api and holds no model logic of its own.
window.__ModuleLoader__.load({
  id: 'dsh-aistra',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'aistra'
    const API = 'aistra/api/'
    // The provider id of Aistra's models, as the Host half registers it.
    const PROVIDER = 'aistra'

    const EN = {
      open: 'Run local model',
      openLoaded: '{name} is loaded',
      openLoading: 'Loading {name}…',
      title: 'Run local model',
      tag: 'Aistra',
      close: 'Close',
      intro: 'Load a model file from this computer and use it like any other model. After loading, choose it in the model picker under "Aistra (local)".',
      connecting: 'Reading this computer…',
      offline: 'Cannot reach the local model service: {message}',
      computer: 'This computer',
      processor: 'Processor',
      cores: '{cores} cores, {threads} threads',
      threads: '{threads} threads',
      memory: 'Memory',
      memoryUsed: '{used} of {total} GB in use',
      graphics: 'Graphics card',
      graphicsNone: 'No graphics card found. Models run on the processor.',
      graphicsUsed: '{used} of {total} GB in use',
      graphicsLoad: '{load}% busy',
      graphicsTemperature: '{temperature} °C',
      engineIdle: 'No model is loaded.',
      engineIdleHint: 'A model loads when you send it a message.',
      engineDownload: 'Downloading the engine. This happens once.',
      engineDownloadProgress: '{received} of {total} MB',
      engineLoadingNote: 'Recently used files load in seconds; others can take several minutes.',
      engineGpuCodeFirst: 'This is the first start since the graphics driver or the engine changed. The graphics card\'s code is prepared once, which can take a few minutes. Later starts take seconds.',
      engineGpuCodeParts: 'Preparing the graphics card\'s code: {parts} parts done so far. This happens once after a graphics driver or engine update and can take a few minutes.',
      barDownload: 'Engine download',
      barLoading: 'Loading model',
      engineReading: 'Reading the prompt.',
      engineReadingProgress: '{processed} of {total} tokens',
      barReading: 'Reading the prompt',
      engineRestored: 'Continued from the prompt cache on disk: {tokens} tokens restored in {seconds} s.',
      engineContext: '{context} tokens of context',
      engineSpeed: 'Last answer: {speed} tokens per second. Prompt: {prompt} tokens, {reused} reused without reading again.',
      engineReload: 'Its settings changed. Reload to use them.',
      engineError: 'Loading failed: {message}',
      statusTitle: 'Aistra model status',
      pill: 'Aistra',
      pill_idle: 'Not loaded',
      pill_ready: 'Ready',
      pill_answering: 'Answering',
      pill_reading: 'Reading prompt {percent}%',
      pill_loading: 'Loading model',
      pill_preparing: 'Preparing graphics card',
      pill_download: 'Downloading engine {percent}%',
      pill_downloadUnknown: 'Downloading engine',
      pill_reload: 'Reload needed',
      pill_failed: 'Load failed',
      meterContext: 'Context window',
      meterContextValue: '{used} of {total} tokens',
      meterContextNote: 'DSH condenses the conversation at {limit} tokens at the latest, to keep room for the answer.',
      meterGraphics: 'Graphics memory',
      meterExperts: 'Experts on the graphics card',
      meterExpertsValue: '{percent}% · {cache} GB',
      meterExpertsNote: 'The more of them fit, the faster the answers. A smaller context window leaves room for more.',
      meterMemory: 'System memory',
      meterValue: '{used} of {total} GB',
      meterMemoryNote: 'The model uses {ram} GB.',
      placement_gpu: 'Runs entirely on the graphics card',
      'placement_gpu+cpu-experts': 'Main layers on the graphics card, experts in system memory',
      'placement_auto-fit': 'Too large for the graphics card alone: part runs from system memory, which is slower',
      placement_cpu: 'Runs on the processor',
      models: 'Models on this computer',
      modelsEmpty: 'No model files found. Put a .gguf file in {folder}, or add its folder below.',
      metaExperts: 'mixture of experts',
      metaTrained: 'up to {context} tokens',
      metaTools: 'tool calling',
      metaNoTools: 'no tool calling: DSH tools will not work',
      context: 'Context window',
      contextOption: '{size} tokens',
      reasoning: 'Reasoning',
      reasoningNone: 'Not supported',
      speculative: 'Draft model (speculative decoding)',
      speculative_auto: 'Automatic',
      speculative_off: 'Off',
      speculative_drafter: 'Use the draft model file',
      speculative_mtp: 'Use the built-in draft head',
      estimate: 'Needs about {gpu} GB of graphics memory and {ram} GB of system memory.',
      estimateRam: 'Needs about {ram} GB of system memory.',
      estimateTooBig: 'That is more than the {total} GB of memory in this computer, so it will run slowly from disk.',
      estimateCache: 'At this context window about {percent}% of the experts fit in graphics memory. A smaller context window leaves room for more, which makes answers faster.',
      load: 'Load',
      loadWait: 'Wait for the current answer to finish.',
      reload: 'Reload',
      unload: 'Unload',
      cancel: 'Cancel',
      loadedBadge: 'Loaded',
      loadingBadge: 'Loading',
      folders: 'Model folders',
      folderDefault: 'default',
      folderRemove: 'Remove',
      folderPath: 'Folder or .gguf file path',
      folderBrowse: 'Browse…',
      folderAdd: 'Add',
      rescan: 'Rescan',
      skipped: 'Skipped {file}: {reason}',
      advanced: 'Advanced',
      idle: 'Unload when idle',
      idleNever: 'Never',
      idleMinutes: 'After {minutes} minutes',
      useGpu: 'Use the graphics card',
      diskCache: 'Keep the prompt cache on disk',
      diskCacheHint: 'After a reload or an idle unload, the model continues without reading the prompt again. Uses about 60 MB of disk for every 1,000 tokens.',
      kvCache: 'Context memory',
      kvCache_auto: 'Automatic',
      kvCache_f16: 'Full precision',
      kvCache_q8_0: 'Compact (8-bit)',
      kvCacheHint: 'Compact takes about half the graphics memory for the context, which leaves more for the expert cache and so for speed. Answers can differ slightly. Automatic uses Compact whenever a model does not fit the graphics card whole.',
    }

    const CSS = `
.aistra-root { display: flex; flex-direction: column; gap: 12px; margin-top: -12px; color: var(--dsw-alias-label-primary); }
.aistra-open { box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 44px; padding: 0 14px; border: 1px dashed var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-xl); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 22px; cursor: pointer; }
.aistra-open-status { display: inline-flex; align-items: center; gap: 6px; margin-left: 6px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.aistra-card { border: 0.5px solid var(--dsw-alias-settings-card-stroke); background: var(--dsw-alias-settings-card-fill); border-radius: var(--dsw-radius-xl); padding: 12px 14px; display: flex; flex-direction: column; gap: 20px; }
.aistra-card:focus { outline: none; }
.aistra-head { display: flex; align-items: center; gap: 10px; min-height: 28px; }
.aistra-title { font-size: 14px; line-height: 22px; font-weight: 500; }
.aistra-tag { flex: none; padding: 1px 6px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-xs); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.aistra-end { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; }
.aistra-text { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.aistra-strong { margin: 0; font-size: 13px; line-height: 20px; font-weight: 500; overflow-wrap: anywhere; }
.aistra-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.aistra-warn { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-label); overflow-wrap: anywhere; }
.aistra-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.aistra-section-title { margin: 0; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.aistra-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.aistra-tile { box-sizing: border-box; min-width: 0; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.aistra-tile-label { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.aistra-bar { display: block; height: 6px; border-radius: 3px; background: var(--dsw-alias-border-l3); overflow: hidden; }
.aistra-bar-fill { display: block; height: 100%; border-radius: 3px; background: var(--dsw-alias-state-business-primary); transition: width 0.3s; }
.aistra-bar-fill[data-tone='warn'] { background: var(--dsw-alias-state-warn-label); }
.aistra-bar-fill[data-tone='danger'] { background: var(--dsw-alias-state-error-primary); }
.aistra-bar[data-indeterminate] .aistra-bar-fill { width: 35%; animation: aistra-slide 1.4s ease-in-out infinite; }
@keyframes aistra-slide { from { transform: translateX(-100%); } to { transform: translateX(290%); } }
@media (prefers-reduced-motion: reduce) { .aistra-bar[data-indeterminate] .aistra-bar-fill { width: 100%; opacity: 0.5; animation: none; } }
.aistra-model { box-sizing: border-box; min-width: 0; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md); padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.aistra-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.aistra-grow { flex: 1 1 200px; min-width: 0; }
.aistra-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.aistra-label { font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.aistra-input { box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); font: inherit; font-size: 14px; line-height: 22px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.aistra-input:focus { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.aistra-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.aistra-input:disabled { opacity: 0.6; cursor: default; }
select.aistra-input { appearance: none; padding-right: 32px; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 12px center; background-size: 12px 12px; }
.aistra-button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; flex: none; height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; }
.aistra-button[data-kind='primary'] { border: none; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.aistra-button[data-kind='danger'] { border: none; color: var(--dsw-alias-state-error-primary); }
.aistra-button:disabled, .aistra-open:disabled { opacity: 0.4; cursor: default; }
.aistra-button:focus-visible, .aistra-open:focus-visible, .aistra-switch:focus-visible, .aistra-fold > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.aistra-dot { box-sizing: border-box; display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-border-l3); }
.aistra-dot[data-state='on'] { background: var(--dsw-alias-state-success-primary); }
.aistra-dot[data-state='busy'] { background: var(--dsw-alias-state-warn-label); }
.aistra-path { flex: 1 1 200px; min-width: 0; font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.aistra-fold > summary { cursor: pointer; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); border-radius: var(--dsw-radius-xs); }
.aistra-fold[open] > summary { margin-bottom: 10px; }
.aistra-switch { box-sizing: border-box; flex: none; width: 32px; height: 18px; padding: 2px; border: none; border-radius: 9px; background: var(--dsw-alias-border-l3); cursor: pointer; }
.aistra-switch::before { content: ''; display: block; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground); transition: transform 0.15s; }
.aistra-switch[aria-checked='true'] { background: var(--dsw-alias-state-business-primary); }
.aistra-switch[aria-checked='true']::before { transform: translateX(14px); }
.aistra-switch:disabled { opacity: 0.4; cursor: default; }
.aistra-pill-anchor { display: inline-flex; min-width: 0; font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px)); }
.aistra-pill { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; max-width: 100%; padding: 1px 8px; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-variant-numeric: tabular-nums; line-height: inherit; white-space: nowrap; cursor: pointer; }
.aistra-pill svg { width: 14px; height: 14px; flex: none; }
.aistra-pill[aria-expanded='true'] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
@media (hover: hover) { .aistra-pill:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); } }
.aistra-pill:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.aistra-pill-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.aistra-pill-sep { margin: 0 6px; color: var(--dsw-alias-separator-primary); }
.aistra-pill .aistra-bar { flex: none; width: 40px; height: 4px; }
.aistra-pill .aistra-dot { width: 6px; height: 6px; }
.aistra-status { position: fixed; z-index: 1100; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; width: min(340px, calc(100vw - 24px)); height: fit-content; min-height: 0; max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px))); margin: 0; padding: 16px; border: 0; border-radius: var(--dsw-radius-lg); background: var(--dsw-specific-menu); backdrop-filter: var(--dsw-menu-backdrop-filter); --dsw-elevation-stroke-color: var(--dsw-alias-border-l1); box-shadow: var(--dsw-elevation-prominent); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); cursor: default; overflow-x: hidden; overflow-y: auto; position-area: none; top: max(12px, var(--dsh-frame-overlay-top, 12px)); bottom: calc(anchor(top) + 8px); left: anchor(left); right: 12px; align-self: end; justify-self: start; position-try-fallbacks: --aistra-status-window, --aistra-status-below; }
@position-try --aistra-status-window { position-area: none; top: max(12px, var(--dsh-frame-overlay-top, 12px)); bottom: calc(anchor(top) + 8px); left: 12px; right: 12px; margin: 0; align-self: safe end; justify-self: safe end; }
@position-try --aistra-status-below { top: calc(anchor(bottom) + 8px); bottom: 12px; align-self: start; }
.aistra-status-title { display: flex; justify-content: space-between; gap: 16px; color: var(--dsw-alias-label-primary); font-weight: 500; }
.aistra-status-title-label { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.aistra-status-title-label svg { width: 14px; height: 14px; flex: none; }
.aistra-status-rule { margin-top: -4px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.aistra-status .aistra-strong { color: var(--dsw-alias-label-primary); }
.aistra-meter { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.aistra-meter-head { display: flex; justify-content: space-between; gap: 12px; color: var(--dsw-alias-label-tertiary); }
.aistra-meter-value { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; text-align: right; }
.aistra-meter-note { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
`

    const gb = bytes => (bytes / 1024 ** 3).toFixed(1)
    const mibToGb = mib => (mib / 1024).toFixed(1)
    const safeId = text => String(text).replace(/[^A-Za-z0-9_-]/g, '-')
    const samePath = (a, b) => a.toLowerCase() === b.toLowerCase()

    function chipIcon() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 3.25, y: 3.25, width: 7.5, height: 7.5, rx: 1.5, stroke: 'currentColor', strokeWidth: 1.1 }),
        h('path', { d: 'M5.5 1v2M8.5 1v2M5.5 11v2M8.5 11v2M1 5.5h2M1 8.5h2M11 5.5h2M11 8.5h2', stroke: 'currentColor', strokeWidth: 1.1, strokeLinecap: 'round' }))
    }

    /** `tone` colours the fill: by default from how full the bar is; 'none' for progress and shares that are not a warning when high. */
    function bar(label, fraction, indeterminate, tone) {
      const value = Math.max(0, Math.min(1, fraction ?? 0))
      const shown = tone === 'none' ? undefined : tone ?? (value > 0.95 ? 'danger' : value > 0.85 ? 'warn' : undefined)
      // Spans, so the bar is also valid inside a button.
      return h('span', {
        className: 'aistra-bar', role: 'progressbar', 'aria-label': label,
        ...indeterminate ? { 'data-indeterminate': '' } : { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(value * 100) },
      }, h('span', { className: 'aistra-bar-fill', 'data-tone': shown, style: indeterminate ? undefined : { width: `${(value * 100).toFixed(1)}%` } }))
    }

    function button(label, onClick, options = {}) {
      return h('button', { type: 'button', className: 'aistra-button', 'data-kind': options.kind, disabled: options.disabled === true, onClick, 'aria-label': options.ariaLabel }, label)
    }

    function memoryModules(modules) {
      const groups = new Map()
      for (const module of modules) {
        const key = `${module.bytes}|${module.type ?? ''}|${module.speedMHz ?? ''}`
        groups.set(key, { module, count: (groups.get(key)?.count ?? 0) + 1 })
      }
      return [...groups.values()].map(({ module, count }) => [
        `${count} × ${Math.round(module.bytes / 1024 ** 3)} GB`,
        module.type,
        module.speedMHz ? `${module.speedMHz} MHz` : undefined,
      ].filter(Boolean).join(' ')).join(', ')
    }

    function computerSection(t, system) {
      const usedBytes = system.memory.totalBytes - system.memory.freeBytes
      const cpu = system.cpu
      const tiles = [
        h('div', { className: 'aistra-tile', key: 'cpu' },
          h('span', { className: 'aistra-tile-label' }, t('processor')),
          h('p', { className: 'aistra-strong' }, cpu.name),
          h('p', { className: 'aistra-text' }, [cpu.cores ? t('cores', { cores: cpu.cores, threads: cpu.threads }) : t('threads', { threads: cpu.threads }), cpu.maxMHz ? `${(cpu.maxMHz / 1000).toFixed(1)} GHz` : undefined].filter(Boolean).join(' · '))),
        h('div', { className: 'aistra-tile', key: 'memory' },
          h('span', { className: 'aistra-tile-label' }, t('memory')),
          h('p', { className: 'aistra-strong' }, [`${gb(system.memory.totalBytes)} GB`, memoryModules(system.memory.modules)].filter(Boolean).join(' · ')),
          bar(t('memory'), usedBytes / system.memory.totalBytes),
          h('p', { className: 'aistra-text' }, t('memoryUsed', { used: gb(usedBytes), total: gb(system.memory.totalBytes) }))),
      ]
      if (system.gpus.length === 0) {
        tiles.push(h('div', { className: 'aistra-tile', key: 'gpu' },
          h('span', { className: 'aistra-tile-label' }, t('graphics')),
          h('p', { className: 'aistra-text' }, t('graphicsNone'))))
      }
      system.gpus.forEach((gpu, index) => {
        const known = gpu.totalMiB !== undefined && gpu.usedMiB !== undefined
        const facts = [
          known ? t('graphicsUsed', { used: mibToGb(gpu.usedMiB), total: mibToGb(gpu.totalMiB) }) : undefined,
          gpu.utilizationPercent !== undefined ? t('graphicsLoad', { load: gpu.utilizationPercent }) : undefined,
          gpu.temperatureC !== undefined ? t('graphicsTemperature', { temperature: gpu.temperatureC }) : undefined,
        ].filter(Boolean).join(' · ')
        tiles.push(h('div', { className: 'aistra-tile', key: `gpu-${index}` },
          h('span', { className: 'aistra-tile-label' }, t('graphics')),
          h('p', { className: 'aistra-strong' }, gpu.totalMiB !== undefined ? `${gpu.name} · ${mibToGb(gpu.totalMiB)} GB` : gpu.name),
          known ? bar(t('graphics'), gpu.usedMiB / gpu.totalMiB) : null,
          facts ? h('p', { className: 'aistra-text' }, facts) : null))
      })
      return h('section', { className: 'aistra-section' },
        h('h3', { className: 'aistra-section-title' }, t('computer')),
        h('div', { className: 'aistra-grid' }, tiles))
    }

    // How long after the last compiled part the engine still counts as compiling GPU code.
    const GPU_CODE_RECENT_MS = 60_000

    /**
     * The graphics driver compiles the engine's GPU code once per driver and engine version.
     * While that explains a wait, this says how: 'active' when parts were compiled just now (or
     * at all during a load), 'expected' on the first start with this driver.
     */
    function gpuCodeState(data) {
      const code = data.engine.gpuCode
      if (!code) return undefined
      if (code.parts > 0 && (data.engine.loading || data.now - code.at < GPU_CODE_RECENT_MS)) return 'active'
      return code.firstRun ? 'expected' : undefined
    }

    function gpuCodeNote(t, data) {
      const state = gpuCodeState(data)
      if (state === 'active') return t('engineGpuCodeParts', { parts: data.engine.gpuCode.parts })
      return state === 'expected' ? t('engineGpuCodeFirst') : undefined
    }

    /** What the engine is doing, as one state with the text and progress the status entry shows. */
    function engineSummary(t, data) {
      const engine = data.engine
      if (engine.download) {
        const total = engine.download.totalMiB
        const fraction = total > 0 ? engine.download.receivedMiB / total : undefined
        return { state: 'download', dot: 'busy', progress: true, fraction, text: fraction === undefined ? t('pill_downloadUnknown') : t('pill_download', { percent: Math.round(fraction * 100) }) }
      }
      const preparing = gpuCodeState(data) === 'active'
      if (engine.loading) return { state: 'loading', dot: 'busy', progress: true, text: t(preparing ? 'pill_preparing' : 'pill_loading') }
      if (engine.loaded) {
        if (engine.reading) {
          const fraction = engine.reading.total > 0 ? engine.reading.processed / engine.reading.total : 0
          return { state: 'reading', dot: 'busy', progress: true, fraction, text: preparing ? t('pill_preparing') : t('pill_reading', { percent: Math.floor(fraction * 100) }) }
        }
        if (engine.activeRequests > 0) return { state: 'answering', dot: 'busy', text: t('pill_answering') }
        if (engine.loaded.needsReload) return { state: 'reload', dot: 'on', text: t('pill_reload') }
        return { state: 'ready', dot: 'on', text: t('pill_ready') }
      }
      if (engine.lastError) return { state: 'failed', text: t('pill_failed') }
      return { state: 'idle', text: t('pill_idle') }
    }

    /** One labelled bar: the name left, the reading right, the bar below, an optional note under it. */
    function meter(key, label, value, fraction, options = {}) {
      return h('div', { className: 'aistra-meter', key },
        h('div', { className: 'aistra-meter-head' },
          h('span', null, label),
          // Readings change on every refresh; they stay out of announced regions.
          h('span', { className: 'aistra-meter-value', 'aria-live': 'off' }, value)),
        bar(label, fraction, options.indeterminate === true, options.tone),
        options.note ? h('p', { className: 'aistra-meter-note' }, options.note) : null)
    }

    /** Progress of an engine download or a model load, for the model card and the status entry. */
    function loadProgress(t, data) {
      const engine = data.engine
      if (engine.download) {
        const total = engine.download.totalMiB
        return meter('download', t('barDownload'), t('engineDownloadProgress', { received: engine.download.receivedMiB, total }), total > 0 ? engine.download.receivedMiB / total : 0, { indeterminate: !(total > 0), tone: 'none', note: t('engineDownload') })
      }
      if (engine.loading) {
        const seconds = Math.max(0, Math.round((data.now - engine.loading.since) / 1000))
        return meter('loading', t('barLoading'), `${seconds} s`, 0, { indeterminate: true, tone: 'none', note: gpuCodeNote(t, data) ?? t('engineLoadingNote') })
      }
      return null
    }

    /** The rows of the status dialog: the model, what it is doing, and how full each resource is. */
    function statusRows(t, data, busy, actions) {
      const engine = data.engine
      const loaded = engine.loaded
      const system = data.system
      const rows = []
      if (loaded) {
        rows.push(h('div', { key: 'model' },
          h('div', { className: 'aistra-row' },
            h('span', { className: 'aistra-dot', 'data-state': engine.activeRequests > 0 ? 'busy' : 'on' }),
            h('p', { className: 'aistra-strong aistra-grow' }, loaded.modelName)),
          h('p', { className: 'aistra-text' }, [t(`placement_${loaded.placement}`), t('engineContext', { context: loaded.contextSize.toLocaleString() })].join(' · '))))
      } else if (engine.loading) {
        rows.push(h('p', { className: 'aistra-strong', key: 'model' }, engine.loading.name))
      } else {
        rows.push(h('p', { className: 'aistra-text', key: 'model' }, data.models.length > 0 ? `${t('engineIdle')} ${t('engineIdleHint')}` : t('engineIdle')))
      }

      const progress = loadProgress(t, data)
      if (progress) rows.push(progress)
      if (loaded && engine.reading) {
        rows.push(meter('reading', t('barReading'), t('engineReadingProgress', { processed: engine.reading.processed.toLocaleString(), total: engine.reading.total.toLocaleString() }),
          engine.reading.total > 0 ? engine.reading.processed / engine.reading.total : 0, { tone: 'none', note: gpuCodeNote(t, data) }))
      }

      if (loaded) {
        // While a prompt is read its size is the conversation's size; afterwards the engine's own count is.
        const used = Math.min(loaded.contextSize, engine.reading?.total ?? loaded.contextTokens ?? 0)
        const limit = loaded.promptLimit
        rows.push(meter('context', t('meterContext'), t('meterContextValue', { used: used.toLocaleString(), total: loaded.contextSize.toLocaleString() }), used / loaded.contextSize, {
          tone: limit !== undefined && used > limit ? 'warn' : 'none',
          note: limit !== undefined ? t('meterContextNote', { limit: limit.toLocaleString() }) : undefined,
        }))
      }
      const card = system.gpus.find(gpu => gpu.totalMiB !== undefined && gpu.usedMiB !== undefined)
      if (card) {
        const facts = [
          card.utilizationPercent !== undefined ? t('graphicsLoad', { load: card.utilizationPercent }) : undefined,
          card.temperatureC !== undefined ? t('graphicsTemperature', { temperature: card.temperatureC }) : undefined,
        ].filter(Boolean).join(' · ')
        // A loaded model fills the graphics memory on purpose; that is not a warning.
        rows.push(meter('graphics', t('meterGraphics'), t('meterValue', { used: mibToGb(card.usedMiB), total: mibToGb(card.totalMiB) }), card.usedMiB / card.totalMiB, { tone: loaded ? 'none' : undefined, note: facts || undefined }))
      }
      const loadedModel = loaded ? data.models.find(model => model.id === loaded.modelId) : undefined
      if (loaded?.estimate?.cacheMiB > 0 && loadedModel?.expertMiB > 0) {
        const share = Math.min(1, loaded.estimate.cacheMiB / loadedModel.expertMiB)
        rows.push(meter('experts', t('meterExperts'), t('meterExpertsValue', { percent: Math.round(share * 100), cache: mibToGb(loaded.estimate.cacheMiB) }), share, { tone: 'none', note: t('meterExpertsNote') }))
      }
      const usedBytes = system.memory.totalBytes - system.memory.freeBytes
      rows.push(meter('memory', t('meterMemory'), t('meterValue', { used: gb(usedBytes), total: gb(system.memory.totalBytes) }), usedBytes / system.memory.totalBytes, {
        note: loaded && system.engineBytes !== undefined ? t('meterMemoryNote', { ram: gb(system.engineBytes) }) : undefined,
      }))

      if (loaded && engine.lastStats?.tokensPerSecond !== undefined && engine.lastStats.modelId === loaded.modelId) {
        const stats = engine.lastStats
        const reused = stats.cachedTokens ?? 0
        rows.push(h('p', { className: 'aistra-text', key: 'speed' }, t('engineSpeed', { speed: Number(stats.tokensPerSecond).toFixed(1), prompt: ((stats.promptTokens ?? 0) + reused).toLocaleString(), reused: reused.toLocaleString() })))
      } else if (loaded?.restored) {
        rows.push(h('p', { className: 'aistra-text', key: 'restored' }, t('engineRestored', { tokens: loaded.restored.tokens.toLocaleString(), seconds: loaded.restored.seconds.toFixed(1) })))
      }
      if (loaded?.needsReload) rows.push(h('p', { className: 'aistra-warn', key: 'reload' }, t('engineReload')))
      if (engine.lastError && !engine.loading && !engine.download) rows.push(h('p', { className: 'aistra-error', key: 'error' }, t('engineError', { message: engine.lastError.message })))
      if (engine.loading || engine.download) {
        rows.push(h('div', { className: 'aistra-row', key: 'actions' }, button(t('cancel'), actions.unload, { disabled: busy })))
      } else if (loaded) {
        rows.push(h('div', { className: 'aistra-row', key: 'actions' },
          loaded.needsReload ? button(t('reload'), () => actions.load(loaded.modelId), { kind: 'primary', disabled: busy || engine.activeRequests > 0 }) : null,
          button(t('unload'), actions.unload, { disabled: busy })))
      }
      return rows
    }

    /**
     * Whether a session runs on a local model: the model chosen for its next message, or the one
     * that answered its latest one. Undefined when DSH offers neither fact.
     * @param {string | undefined} chosenProvider provider of the model shown in the model picker
     * @param {{lastUsed?: {provider?: string} | null, next?: {provider?: string} | null} | undefined} selection
     */
    function sessionUsesLocal(chosenProvider, selection) {
      if (chosenProvider === PROVIDER || selection?.next?.provider === PROVIDER || selection?.lastUsed?.provider === PROVIDER) return true
      // Without the model picker's state, a session that has not sent a request yet runs on a
      // default model this page cannot name.
      return chosenProvider === undefined && !selection?.next && !selection?.lastUsed ? undefined : false
    }

    /** The status entry below the message box: a pure function of the shared view and its open state. */
    function statusEntry(t, view, open, parts) {
      const data = view.data
      const engine = data?.engine
      if (!data) return null
      // Shown in the sessions that run on a local model. Where DSH does not say which model a
      // session uses, it is shown while the engine holds or loads a model.
      if (!(parts.uses ?? Boolean(engine.loaded || engine.loading || engine.download))) return null
      const summary = engineSummary(t, data)
      const title = t('statusTitle')
      const panel = open
        ? h('div', { ref: parts.panelRef, className: 'aistra-status', role: 'dialog', 'aria-label': title, style: { positionAnchor: parts.anchorName } },
            h('div', { className: 'aistra-status-title' },
              h('span', { className: 'aistra-status-title-label' }, chipIcon(), title),
              h('span', { 'aria-live': 'off' }, summary.text)),
            h('div', { className: 'aistra-status-rule', 'aria-hidden': true }),
            view.error ? h('p', { className: 'aistra-error', role: 'alert' }, view.error) : null,
            statusRows(t, data, view.busy, parts.actions))
        : null
      return h('span', { ref: parts.rootRef, className: 'aistra-pill-anchor', style: { anchorName: parts.anchorName }, 'data-composer-stat': 'aistra' },
        h('style', null, CSS),
        h('button', { type: 'button', className: 'aistra-pill', 'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-label': `${title}: ${summary.text}`, onClick: parts.toggle },
          chipIcon(),
          h('span', { className: 'aistra-pill-label' }, t('pill'), h('span', { className: 'aistra-pill-sep', 'aria-hidden': true }, '·'), summary.text),
          summary.progress ? bar(summary.text, summary.fraction ?? 0, summary.fraction === undefined, 'none') : null),
        panel === null ? null : parts.Portal ? h(parts.Portal, null, panel) : panel)
    }

    function contextSizes(model) {
      const limit = model.trainedContext ?? 1048576
      const sizes = [4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576].filter(size => size <= limit)
      if (!sizes.includes(model.settings.contextSize)) sizes.push(model.settings.contextSize)
      return sizes.sort((a, b) => a - b)
    }

    function select(id, label, value, options, onChange, disabled) {
      return h('div', { className: 'aistra-field' },
        h('label', { className: 'aistra-label', htmlFor: id }, label),
        h('select', { id, className: 'aistra-input', value, disabled, onChange: event => onChange(event.target.value) },
          options.map(option => h('option', { key: option.value, value: option.value }, option.label))))
    }

    function modelCard(t, data, model, busy, actions) {
      const engine = data.engine
      const isLoaded = engine.loaded?.modelId === model.id
      const isLoading = engine.loading?.modelId === model.id
      // Settings stay editable while another request is in flight; changes are queued.
      const locked = isLoading
      const waiting = !isLoaded && !isLoading && engine.activeRequests > 0
      const id = `aistra-${safeId(model.id)}`
      const meta = [
        `${gb(model.bytes)} GB`,
        model.quant,
        model.expertCount > 0 ? t('metaExperts') : undefined,
        model.trainedContext ? t('metaTrained', { context: model.trainedContext.toLocaleString() }) : undefined,
        model.supportsTools ? t('metaTools') : t('metaNoTools'),
      ].filter(Boolean).join(' · ')
      const speculative = [
        { value: 'auto', label: t('speculative_auto') },
        { value: 'off', label: t('speculative_off') },
        ...model.drafter ? [{ value: 'drafter', label: t('speculative_drafter') }] : [],
        ...model.hasMtpHead ? [{ value: 'mtp', label: t('speculative_mtp') }] : [],
      ]
      const estimate = model.plan.estimate
      const tooBig = estimate.systemMiB * 1024 * 1024 > data.system.memory.totalBytes
      const save = settings => actions.configure(model.id, settings)
      const failed = !engine.loading && !engine.download && engine.lastError?.modelId === model.id
      return h('li', { className: 'aistra-model', key: model.id },
        h('div', { className: 'aistra-row' },
          h('span', { className: 'aistra-dot', 'data-state': isLoaded ? 'on' : isLoading ? 'busy' : undefined }),
          h('p', { className: 'aistra-strong aistra-grow' }, model.name),
          isLoaded ? h('span', { className: 'aistra-tag' }, t('loadedBadge')) : null,
          isLoading ? h('span', { className: 'aistra-tag' }, t('loadingBadge')) : null),
        h('p', { className: 'aistra-text' }, meta),
        h('div', { className: 'aistra-grid' },
          select(`${id}-context`, t('context'), String(model.settings.contextSize),
            contextSizes(model).map(size => ({ value: String(size), label: t('contextOption', { size: size % 1024 === 0 ? `${size / 1024}K` : size.toLocaleString() }) })),
            value => save({ contextSize: Number(value) }), locked),
          model.reasoningLevels.length > 0
            ? select(`${id}-reasoning`, t('reasoning'), model.settings.reasoning ?? model.reasoningLevels[0].id,
              model.reasoningLevels.map(level => ({ value: level.id, label: level.name })),
              value => save({ reasoning: value }), locked)
            : select(`${id}-reasoning`, t('reasoning'), '', [{ value: '', label: t('reasoningNone') }], () => {}, true),
          select(`${id}-speculative`, t('speculative'), model.settings.speculative, speculative, value => save({ speculative: value }), locked)),
        h('p', { className: 'aistra-text' },
          [`${t(`placement_${model.plan.placement}`)}.`, estimate.gpuMiB !== undefined && estimate.gpuMiB > 0
            ? t('estimate', { gpu: mibToGb(estimate.gpuMiB), ram: mibToGb(estimate.systemMiB) })
            : t('estimateRam', { ram: mibToGb(estimate.systemMiB) })].join(' ')),
        model.plan.placement === 'gpu+cpu-experts' && estimate.cacheMiB > 0 && model.expertMiB > 0
          ? h('p', { className: 'aistra-text' }, t('estimateCache', { percent: Math.round(100 * estimate.cacheMiB / model.expertMiB) }))
          : null,
        tooBig ? h('p', { className: 'aistra-warn' }, t('estimateTooBig', { total: gb(data.system.memory.totalBytes) })) : null,
        model.plan.notes.map((note, index) => h('p', { className: 'aistra-text', key: index }, note)),
        isLoading ? loadProgress(t, data) : null,
        isLoaded && engine.loaded.needsReload ? h('p', { className: 'aistra-warn' }, t('engineReload')) : null,
        failed ? h('p', { className: 'aistra-error', role: 'alert' }, t('engineError', { message: engine.lastError.message })) : null,
        h('div', { className: 'aistra-row' },
          isLoading
            ? button(t('cancel'), actions.unload, { disabled: busy })
            : isLoaded
              ? [
                  engine.loaded.needsReload ? h(React.Fragment, { key: 'reload' }, button(t('reload'), () => actions.load(model.id), { kind: 'primary', disabled: busy || engine.activeRequests > 0 })) : null,
                  h(React.Fragment, { key: 'unload' }, button(t('unload'), actions.unload, { disabled: busy })),
                ]
              : button(t('load'), () => actions.load(model.id), { kind: 'primary', disabled: busy || Boolean(engine.loading) || Boolean(engine.download) || engine.activeRequests > 0, ariaLabel: `${t('load')} ${model.name}` })),
        waiting ? h('p', { className: 'aistra-text' }, t('loadWait')) : null)
    }

    function modelsSection(t, data, busy, actions) {
      const engine = data.engine
      // A failure of a model that is no longer listed still has to be shown somewhere.
      const orphanError = engine.lastError && !engine.loading && !engine.download && !data.models.some(model => model.id === engine.lastError.modelId)
      return h('section', { className: 'aistra-section' },
        h('h3', { className: 'aistra-section-title' }, t('models')),
        orphanError ? h('p', { className: 'aistra-error', role: 'alert' }, t('engineError', { message: engine.lastError.message })) : null,
        data.models.length === 0
          ? h('p', { className: 'aistra-text' }, t('modelsEmpty', { folder: data.folders[0] ?? '' }))
          : h('ul', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 } },
            data.models.map(model => modelCard(t, data, model, busy, actions))))
    }

    function foldersSection(t, data, view, busy, actions) {
      const draft = view.draftPath.trim()
      return h('section', { className: 'aistra-section' },
        h('h3', { className: 'aistra-section-title' }, t('folders')),
        data.folders.map((folder) => {
          const removable = data.savedFolders.some(saved => samePath(saved, folder))
          return h('div', { className: 'aistra-row', key: folder },
            h('span', { className: 'aistra-path' }, folder),
            removable
              ? button(t('folderRemove'), () => actions.removePath(folder), { kind: 'danger', disabled: busy, ariaLabel: `${t('folderRemove')} ${folder}` })
              : h('span', { className: 'aistra-tag' }, t('folderDefault')))
        }),
        h('div', { className: 'aistra-row' },
          h('input', {
            className: 'aistra-input aistra-grow', type: 'text', value: view.draftPath, placeholder: t('folderPath'), 'aria-label': t('folderPath'),
            onChange: event => actions.draft(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Enter' && draft !== '') actions.addPath(draft) },
          }),
          actions.browse ? button(t('folderBrowse'), actions.browse, { disabled: busy }) : null,
          button(t('folderAdd'), () => actions.addPath(draft), { disabled: busy || draft === '' }),
          button(t('rescan'), actions.rescan, { disabled: busy })),
        data.skipped.map(entry => h('p', { className: 'aistra-text', key: entry.file }, t('skipped', { file: entry.file.split(/[\\/]/).pop(), reason: entry.reason }))))
    }

    function advancedSection(t, data, busy, actions) {
      const minutes = data.global.idleUnloadMinutes
      const choices = [0, 5, 10, 20, 30, 60, 120]
      if (!choices.includes(minutes)) choices.push(minutes)
      const toggle = (id, label, key, hint) => h('div', { className: 'aistra-field' },
        h('span', { className: 'aistra-label', id }, label),
        h('div', { className: 'aistra-row', style: { minHeight: 32 } },
          h('button', { type: 'button', className: 'aistra-switch', role: 'switch', 'aria-checked': data.global[key] ? 'true' : 'false', 'aria-labelledby': id, onClick: () => actions.set(key, !data.global[key]) })),
        hint ? h('p', { className: 'aistra-text' }, hint) : null)
      return h('details', { className: 'aistra-fold' },
        h('summary', null, t('advanced')),
        h('div', { className: 'aistra-grid' },
          select('aistra-idle', t('idle'), String(minutes),
            choices.sort((a, b) => a - b).map(value => ({ value: String(value), label: value === 0 ? t('idleNever') : t('idleMinutes', { minutes: value }) })),
            value => actions.set('idleUnloadMinutes', Number(value)), false),
          toggle('aistra-gpu-label', t('useGpu'), 'useGpu'),
          toggle('aistra-cache-label', t('diskCache'), 'promptCacheOnDisk', t('diskCacheHint')),
          h('div', { className: 'aistra-field' },
            select('aistra-kv', t('kvCache'), data.global.kvCache, ['auto', 'f16', 'q8_0'].map(value => ({ value, label: t(`kvCache_${value}`) })), value => actions.set('kvCache', value), false),
            h('p', { className: 'aistra-text' }, t('kvCacheHint')))))
    }

    /** The whole control: the closed button, or the open panel. A pure function of `view`. */
    function panel(t, view, actions) {
      const data = view.data
      if (!view.open) {
        const engine = data?.engine
        const status = engine?.loading
          ? { state: 'busy', text: t('openLoading', { name: engine.loading.name }) }
          : engine?.loaded ? { state: 'on', text: t('openLoaded', { name: engine.loaded.modelName }) } : undefined
        return h('button', { type: 'button', className: 'aistra-open', onClick: actions.open },
          chipIcon(), t('open'),
          status ? h('span', { className: 'aistra-open-status' }, h('span', { className: 'aistra-dot', 'data-state': status.state }), status.text) : null)
      }
      const busy = view.busy
      return h('div', { className: 'aistra-card', role: 'region', 'aria-label': t('title'), tabIndex: -1 },
        h('div', { className: 'aistra-head' },
          h('span', { className: 'aistra-title' }, t('title')),
          h('span', { className: 'aistra-tag' }, t('tag')),
          h('span', { className: 'aistra-end' }, button(t('close'), actions.close))),
        h('p', { className: 'aistra-text' }, t('intro')),
        view.error ? h('p', { className: 'aistra-error', role: 'alert' }, view.error) : null,
        view.offline ? h('p', { className: 'aistra-error', role: 'alert' }, t('offline', { message: view.offline })) : null,
        data === undefined
          ? (view.offline ? null : h('p', { className: 'aistra-text' }, t('connecting')))
          : [
              h(React.Fragment, { key: 'computer' }, computerSection(t, data.system)),
              h(React.Fragment, { key: 'models' }, modelsSection(t, data, busy, actions)),
              h(React.Fragment, { key: 'folders' }, foldersSection(t, data, view, busy, actions)),
              h(React.Fragment, { key: 'advanced' }, advancedSection(t, data, busy, actions)),
            ])
    }

    function createController() {
      let value = { open: false, data: undefined, error: undefined, offline: undefined, busy: false, draftPath: '' }
      const listeners = new Set()
      const set = (patch) => { value = { ...value, ...patch }; for (const listener of [...listeners]) listener() }
      // Bumped around every action, so a state read that started earlier cannot overwrite its result.
      let epoch = 0
      let chain = Promise.resolve()
      // One refresh loop serves every mounted view; each view says how closely it follows the engine.
      const demands = new Set()
      let timer
      let ticking = false
      let lastFull = 0
      const wantsLive = () => [...demands].some(demand => demand() === 'live')
      const engineActive = () => {
        const engine = value.data?.engine
        return Boolean(engine && (engine.loading || engine.download || engine.activeRequests > 0))
      }
      const tick = async () => {
        timer = undefined
        if (demands.size === 0) return
        ticking = true
        try {
          if (!document.hidden) {
            // Hardware readings cost a probe on the Host; an idle engine is only asked what it is doing.
            const full = value.data === undefined || wantsLive() || engineActive() || Date.now() - lastFull > 30000
            await (full ? controller.refresh() : controller.refreshEngine())
          }
        } finally { ticking = false }
        if (demands.size > 0) timer = setTimeout(tick, engineActive() ? 1000 : wantsLive() ? 2500 : 3000)
      }
      const request = async (path, body) => {
        const response = await fetch(API + path, body === undefined
          ? { headers: { accept: 'application/json' } }
          : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        let payload
        try { payload = await response.json() } catch { payload = undefined }
        if (!response.ok || payload?.ok !== true) throw new Error(payload?.message ?? `HTTP ${response.status}`)
        return payload
      }
      const once = async (body) => {
        epoch += 1
        set({ busy: true, error: undefined })
        try {
          const payload = await request('action', body)
          epoch += 1
          set({ busy: false, data: payload.state, offline: undefined })
          return payload.result
        } catch (error) {
          epoch += 1
          set({ busy: false, error: String(error?.message ?? error) })
          return undefined
        }
      }
      const controller = {
        get: () => value,
        set,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        /**
         * Keep the state fresh while a view is mounted. `demand` returns 'live' while the view shows
         * hardware readings, anything else while it only shows what the engine is doing.
         * @returns {() => void} stop watching
         */
        watch(demand) {
          demands.add(demand)
          if (!ticking) { clearTimeout(timer); timer = setTimeout(tick, 0) }
          return () => {
            demands.delete(demand)
            if (demands.size === 0) { clearTimeout(timer); timer = undefined }
          }
        },
        async refresh() {
          const at = epoch
          try {
            const payload = await request('state')
            if (at === epoch) { lastFull = Date.now(); set({ data: payload.state, offline: undefined }) }
          } catch (error) {
            if (at === epoch) set({ offline: String(error?.message ?? error) })
          }
        },
        /** Read only what the engine is doing, and publish it when it changed. */
        async refreshEngine() {
          const at = epoch
          try {
            const payload = await request('engine')
            if (at !== epoch || value.data === undefined) return
            if (value.offline === undefined && JSON.stringify(payload.engine) === JSON.stringify(value.data.engine)) return
            set({ data: { ...value.data, engine: payload.engine, now: payload.now }, offline: undefined })
          } catch (error) {
            if (at === epoch) set({ offline: String(error?.message ?? error) })
          }
        },
        /** Run one action after any already queued; its failure is shown in the panel and its result returned. */
        run(body) {
          const result = chain.then(() => once(body))
          chain = result.catch(() => undefined)
          return result
        },
      }
      return controller
    }

    const plugin = {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'aistra: copy')
        const bound = ctx.locale.bind(NS)
        const t = (key, params) => {
          let text
          try { text = bound(key) } catch { text = undefined }
          if (typeof text !== 'string' || text === '' || text === key) text = EN[key] ?? key
          return params ? text.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name]))) : text
        }
        const controller = createController()
        // The native folder chooser is offered when this composition has one.
        let pickDirectory
        try {
          ctx.inject(['uiWorkspace'], (inner) => {
            inner.effect(() => {
              pickDirectory = () => inner.uiWorkspace.pickDirectory()
              return () => { pickDirectory = undefined }
            }, 'aistra: folder chooser')
          })
        } catch { pickDirectory = undefined }

        // DSH's own record of each session's model, when this composition has one; it arrives and
        // leaves with its plugin, so views subscribe to it.
        const directories = { value: undefined, listeners: new Set() }
        const setDirectories = (value) => { directories.value = value; for (const listener of [...directories.listeners]) listener() }
        try {
          ctx.inject(['modelDirectories'], (inner) => {
            inner.effect(() => {
              setDirectories(inner.modelDirectories)
              return () => setDirectories(undefined)
            }, 'aistra: session models')
          })
        } catch { directories.value = undefined }
        const subscribeDirectories = (listener) => { directories.listeners.add(listener); return () => { directories.listeners.delete(listener) } }
        const noSubscription = () => () => {}

        const actions = {
          open: () => controller.set({ open: true, error: undefined }),
          close: () => controller.set({ open: false, error: undefined }),
          draft: draftPath => controller.set({ draftPath }),
          load: model => controller.run({ action: 'load', model }),
          unload: () => controller.run({ action: 'unload' }),
          configure: (model, settings) => controller.run({ action: 'configure', model, settings }),
          set: (key, value) => controller.run({ action: 'set', key, value }),
          rescan: () => controller.run({ action: 'rescan' }),
          removePath: path => controller.run({ action: 'removePath', path }),
          async addPath(path) {
            const result = await controller.run({ action: 'addPath', path })
            if (result !== undefined) controller.set({ draftPath: '' })
          },
          get browse() {
            if (pickDirectory === undefined) return undefined
            return async () => {
              let chosen
              try { chosen = await pickDirectory() } catch (error) { controller.set({ error: String(error?.message ?? error) }); return }
              if (typeof chosen === 'string' && chosen !== '') await actions.addPath(chosen)
            }
          },
        }

        function RunLocalModel() {
          const view = React.useSyncExternalStore(controller.subscribe, controller.get)
          // Re-render when the language or its dictionaries change.
          React.useSyncExternalStore(listener => ctx.locale.subscribe(listener), () => ctx.locale.getSnapshot().revision)
          const root = React.useRef(null)
          const wasOpen = React.useRef(view.open)
          React.useEffect(() => {
            // Opening and closing replace the focused control; move focus to what replaced it.
            if (wasOpen.current === view.open) return
            wasOpen.current = view.open
            root.current?.querySelector(view.open ? '.aistra-card' : '.aistra-open')?.focus()
          }, [view.open])
          // Closed, the button only names what the engine is doing; open, the panel follows the hardware.
          React.useEffect(() => controller.watch(() => (controller.get().open ? 'live' : 'idle')), [])
          React.useEffect(() => { if (view.open) void controller.refresh() }, [view.open])
          return h('div', { className: 'aistra-root', ref: root }, h('style', null, CSS), panel(t, view, actions))
        }

        ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
          name: 'settings.models.footer', id: 'aistra-run-local-model', order: 10,
        }, RunLocalModel))

        /** Session entry beside the turn and token readings: what the local model is doing, and a dialog with its meters. */
        function ModelStatus(props) {
          const view = React.useSyncExternalStore(controller.subscribe, controller.get)
          React.useSyncExternalStore(listener => ctx.locale.subscribe(listener), () => ctx.locale.getSnapshot().revision)
          const [open, setOpen] = React.useState(false)
          const isOpen = React.useRef(open)
          isOpen.current = open
          const rootRef = React.useRef(null)
          const panelRef = React.useRef(null)
          const anchorName = `--aistra-status-${React.useId().replace(/[^\w-]/g, '')}`
          // The dialog leaves the composer, which would otherwise contain a fixed panel.
          const Portal = typeof props?.useDocumentPortal === 'function' ? props.useDocumentPortal() : undefined
          // Which model this session runs on: the model picker's own state covers the default model
          // of a new session, the session's history covers the model that answered last.
          const resolver = React.useSyncExternalStore(subscribeDirectories, () => directories.value)
          const sessionId = props?.sessionId
          const modelStore = React.useMemo(() => {
            try {
              const store = resolver !== undefined && sessionId !== undefined ? resolver.directoryFor(sessionId)?.store : undefined
              return typeof store?.subscribe === 'function' && typeof store.getSnapshot === 'function' ? store : undefined
            } catch { return undefined }
          }, [resolver, sessionId])
          const subscribeModel = React.useMemo(() => (modelStore ? listener => modelStore.subscribe(listener) : noSubscription), [modelStore])
          const chosenProvider = React.useSyncExternalStore(subscribeModel, () => (modelStore ? modelStore.getSnapshot().current?.provider ?? '' : undefined))
          const selection = typeof props?.useProjection === 'function' ? props.useProjection('modelSelection') ?? undefined : undefined
          const uses = sessionUsesLocal(chosenProvider, selection)
          // A session on another model neither shows the entry nor asks the Host for anything.
          React.useEffect(() => {
            if (uses === false) { setOpen(false); return undefined }
            return controller.watch(() => (isOpen.current ? 'live' : 'idle'))
          }, [uses])
          React.useEffect(() => {
            if (!open) return undefined
            void controller.refresh()
            const inside = target => target instanceof Node && (rootRef.current?.contains(target) === true || panelRef.current?.contains(target) === true)
            const onKeyDown = (event) => {
              if (event.key !== 'Escape') return
              setOpen(false)
              rootRef.current?.querySelector('button')?.focus()
            }
            // Capture, so a click on another entry closes this dialog before that entry opens its own.
            const onOutside = (event) => { if (!inside(event.target)) setOpen(false) }
            document.addEventListener('keydown', onKeyDown)
            document.addEventListener('pointerdown', onOutside, true)
            document.addEventListener('click', onOutside, true)
            return () => {
              document.removeEventListener('keydown', onKeyDown)
              document.removeEventListener('pointerdown', onOutside, true)
              document.removeEventListener('click', onOutside, true)
            }
          }, [open])
          return statusEntry(t, view, open, { rootRef, panelRef, anchorName, Portal, actions, uses, toggle: () => setOpen(!open) })
        }

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'aistra-model-status', order: 5,
        }, ModelStatus))
      },
    }
    // Exposed for the package's own render check; DSH ignores it.
    if (globalThis.__AISTRA_TEST__) Object.assign(globalThis.__AISTRA_TEST__, { panel, statusEntry, engineSummary, sessionUsesLocal, EN, createController })
    return plugin
  },
})
