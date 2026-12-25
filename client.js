// Browser half of Aistra: the "Run local model" panel in Settings > Models.
// It talks to the Host half over aistra/api and holds no model logic of its own.
window.__ModuleLoader__.load({
  id: 'dsh-aistra',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'aistra'
    const API = 'aistra/api/'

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
      engine: 'Model status',
      engineIdle: 'No model is loaded.',
      engineDownload: 'Downloading the engine. This happens once.',
      engineDownloadProgress: '{received} of {total} MB',
      engineLoading: 'Loading {name}.',
      engineLoadingTime: '{seconds} s so far. Recently used files load in seconds; others can take several minutes.',
      barDownload: 'Engine download',
      barLoading: 'Loading model',
      engineLoaded: '{name}',
      engineReady: 'Ready. Choose it in the model picker under "Aistra (local)".',
      engineAnswering: 'Answering a message now.',
      engineReading: 'Reading the prompt.',
      engineReadingProgress: '{processed} of {total} tokens',
      barReading: 'Reading the prompt',
      engineRestored: 'Continued from the prompt cache on disk: {tokens} tokens restored in {seconds} s.',
      engineContext: '{context} tokens of context',
      engineMemory: 'Using about {gpu} GB of graphics memory and {ram} GB of system memory.',
      engineMemoryRam: 'Using {ram} GB of system memory.',
      engineCache: 'Expert cache: {cache} GB of graphics memory holds the most used experts ({percent}% of all).',
      engineSpeed: 'Last answer: {speed} tokens per second. Prompt: {prompt} tokens, {reused} reused without reading again.',
      engineReload: 'Its settings changed. Reload to use them.',
      engineError: 'Loading failed: {message}',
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
.aistra-bar { height: 6px; border-radius: 3px; background: var(--dsw-alias-border-l3); overflow: hidden; }
.aistra-bar-fill { height: 100%; border-radius: 3px; background: var(--dsw-alias-state-business-primary); transition: width 0.3s; }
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

    function bar(label, fraction, indeterminate) {
      const value = Math.max(0, Math.min(1, fraction ?? 0))
      const tone = value > 0.95 ? 'danger' : value > 0.85 ? 'warn' : undefined
      return h('div', {
        className: 'aistra-bar', role: 'progressbar', 'aria-label': label,
        ...indeterminate ? { 'data-indeterminate': '' } : { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(value * 100) },
      }, h('div', { className: 'aistra-bar-fill', 'data-tone': tone, style: indeterminate ? undefined : { width: `${(value * 100).toFixed(1)}%` } }))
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

    function engineSection(t, data, busy, actions) {
      const engine = data.engine
      const children = []
      if (engine.download) {
        const total = engine.download.totalMiB
        children.push(h('p', { className: 'aistra-text', key: 'text' }, t('engineDownload')))
        children.push(h(React.Fragment, { key: 'bar' }, bar(t('barDownload'), total > 0 ? engine.download.receivedMiB / total : 0, !(total > 0))))
        // Text that changes on every refresh stays out of the announced region.
        children.push(h('p', { className: 'aistra-text', key: 'progress', 'aria-live': 'off' }, t('engineDownloadProgress', { received: engine.download.receivedMiB, total })))
        children.push(h('div', { className: 'aistra-row', key: 'actions' }, button(t('cancel'), actions.unload, { disabled: busy })))
      } else if (engine.loading) {
        children.push(h('p', { className: 'aistra-text', key: 'text' }, t('engineLoading', { name: engine.loading.name })))
        children.push(h(React.Fragment, { key: 'bar' }, bar(t('barLoading'), 0, true)))
        children.push(h('p', { className: 'aistra-text', key: 'progress', 'aria-live': 'off' }, t('engineLoadingTime', { seconds: Math.max(0, Math.round((data.now - engine.loading.since) / 1000)) })))
        children.push(h('div', { className: 'aistra-row', key: 'actions' }, button(t('cancel'), actions.unload, { disabled: busy })))
      } else if (engine.loaded) {
        const loaded = engine.loaded
        const ram = data.system.engineBytes
        const gpu = loaded.estimate?.gpuMiB
        children.push(h('div', { className: 'aistra-row', key: 'head' },
          h('span', { className: 'aistra-dot', 'data-state': engine.activeRequests > 0 ? 'busy' : 'on' }),
          h('p', { className: 'aistra-strong aistra-grow' }, t('engineLoaded', { name: loaded.modelName })),
          loaded.needsReload ? button(t('reload'), () => actions.load(loaded.modelId), { kind: 'primary', disabled: busy || engine.activeRequests > 0 }) : null,
          button(t('unload'), actions.unload, { disabled: busy })))
        children.push(h('p', { className: 'aistra-text', key: 'placement' },
          [t(`placement_${loaded.placement}`), t('engineContext', { context: loaded.contextSize.toLocaleString() })].join(' · ')))
        if (engine.activeRequests === 0 && !loaded.needsReload) children.push(h('p', { className: 'aistra-text', key: 'ready' }, t('engineReady')))
        if (ram !== undefined) {
          children.push(h('p', { className: 'aistra-text', key: 'memory', 'aria-live': 'off' }, gpu !== undefined && gpu > 0
            ? t('engineMemory', { gpu: mibToGb(gpu), ram: gb(ram) })
            : t('engineMemoryRam', { ram: gb(ram) })))
        }
        const loadedModel = data.models.find(model => model.id === loaded.modelId)
        if (loaded.estimate?.cacheMiB > 0 && loadedModel?.expertMiB > 0) {
          children.push(h('p', { className: 'aistra-text', key: 'cache' }, t('engineCache', { cache: mibToGb(loaded.estimate.cacheMiB), percent: Math.round(100 * loaded.estimate.cacheMiB / loadedModel.expertMiB) })))
        }
        if (engine.reading) {
          children.push(h('p', { className: 'aistra-text', key: 'reading' }, t('engineReading')))
          children.push(h(React.Fragment, { key: 'reading-bar' }, bar(t('barReading'), engine.reading.total > 0 ? engine.reading.processed / engine.reading.total : 0)))
          children.push(h('p', { className: 'aistra-text', key: 'reading-progress', 'aria-live': 'off' }, t('engineReadingProgress', { processed: engine.reading.processed.toLocaleString(), total: engine.reading.total.toLocaleString() })))
        } else if (engine.activeRequests > 0) {
          children.push(h('p', { className: 'aistra-text', key: 'answering' }, t('engineAnswering')))
        }
        if (engine.lastStats?.tokensPerSecond !== undefined && engine.lastStats.modelId === loaded.modelId) {
          const stats = engine.lastStats
          const reused = stats.cachedTokens ?? 0
          children.push(h('p', { className: 'aistra-text', key: 'speed' }, t('engineSpeed', { speed: Number(stats.tokensPerSecond).toFixed(1), prompt: ((stats.promptTokens ?? 0) + reused).toLocaleString(), reused: reused.toLocaleString() })))
        } else if (loaded.restored) {
          children.push(h('p', { className: 'aistra-text', key: 'restored' }, t('engineRestored', { tokens: loaded.restored.tokens.toLocaleString(), seconds: loaded.restored.seconds.toFixed(1) })))
        }
        if (loaded.needsReload) children.push(h('p', { className: 'aistra-warn', key: 'reload' }, t('engineReload')))
      } else {
        children.push(h('p', { className: 'aistra-text', key: 'idle' }, t('engineIdle')))
      }
      if (engine.lastError && !engine.loading && !engine.download) children.push(h('p', { className: 'aistra-error', key: 'error' }, t('engineError', { message: engine.lastError.message })))
      return h('section', { className: 'aistra-section', 'aria-live': 'polite' },
        h('h3', { className: 'aistra-section-title' }, t('engine')),
        children)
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
      return h('section', { className: 'aistra-section' },
        h('h3', { className: 'aistra-section-title' }, t('models')),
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
              h(React.Fragment, { key: 'engine' }, engineSection(t, data, busy, actions)),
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
      return {
        get: () => value,
        set,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
        async refresh() {
          const at = epoch
          try {
            const payload = await request('state')
            if (at === epoch) set({ data: payload.state, offline: undefined })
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
          React.useEffect(() => {
            let stopped = false
            let timer
            const tick = async () => {
              if (!document.hidden) await controller.refresh()
              if (stopped) return
              const { open, data } = controller.get()
              const engine = data?.engine
              const active = Boolean(engine && (engine.loading || engine.download || engine.activeRequests > 0))
              // Closed, a slow read keeps the button's status true; open, the panel follows the engine.
              timer = setTimeout(tick, active ? 1000 : open ? 2500 : 10000)
            }
            void tick()
            return () => { stopped = true; clearTimeout(timer) }
          }, [view.open])
          return h('div', { className: 'aistra-root', ref: root }, h('style', null, CSS), panel(t, view, actions))
        }

        ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
          name: 'settings.models.footer', id: 'aistra-run-local-model', order: 10,
        }, RunLocalModel))
      },
    }
    // Exposed for the package's own render check; DSH ignores it.
    if (globalThis.__AISTRA_TEST__) Object.assign(globalThis.__AISTRA_TEST__, { panel, EN, createController })
    return plugin
  },
})
