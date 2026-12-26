// DSH LLM adapter: harness messages -> llama-server chat completions -> harness stream chunks.
// The adapter is a plain object with the LlmAdapter method set; dsh-llm calls it structurally.

import { MAIN_SLOT, SIDE_SLOT } from './engine.js'

export const PROVIDER = 'aistra'
// Listed when no model file exists, so the provider stays visible and can explain itself.
export const PLACEHOLDER_MODEL = 'no-models'

const EFFORT_NAMES = { off: 'No thinking', on: 'Thinking', none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
export const effortName = level => EFFORT_NAMES[level] ?? level

/** The reasoning level a model starts with: the saved one when the model supports it, else off, else the template's own default. */
export function defaultReasoning(model, settings) {
  const { levels } = model.summary.reasoning
  if (levels.includes(settings.reasoning)) return settings.reasoning
  return levels.includes('off') ? 'off' : undefined
}

/**
 * Chat-template arguments that select one reasoning level, as this model's template expects them.
 * The engine passes enable_thinking=true unless told otherwise, and templates reject that
 * together with an "off" level, so a template that reads the toggle always gets it explicitly.
 */
export function reasoningArguments(model, level) {
  const controls = model.summary.reasoning
  if (controls.kind === 'none' || level === undefined || !controls.levels.includes(level)) return undefined
  const toggle = controls.toggle ? { enable_thinking: level !== 'off' } : {}
  if (controls.kind === 'toggle' || (level === 'off' && controls.offBy === 'toggle')) return toggle
  return { ...toggle, reasoning_effort: level }
}

// Retry only what a second attempt can fix; a model that failed to load fails the same way again.
const RETRY_POLICY = Object.freeze({
  mode: 'normal',
  maxRetries: 1,
  retryableCodes: Object.freeze(['TRANSPORT', 'EMPTY_RESPONSE', 'INVALID_TOOL_ARGUMENTS']),
  initialDelayMs: 500,
  maxDelayMs: 10000,
  jitterRatio: 0.1,
})

export function noModelsText(settings) {
  return `No model files found. Download a .gguf model file (for example from huggingface.co), put it in ${settings.modelDirs[0]}, then run /aistra rescan.`
}

const textOf = (content, separator = '\n\n') => content.filter(block => block.type === 'text' && block.text.length > 0).map(block => block.text).join(separator)

/**
 * Part of the context window kept free for the answer. A conversation that leaves less than this
 * is reported as too long before the model starts writing, so DSH condenses it and tries again
 * instead of the answer being cut off when the window fills. It also leaves the room the
 * condensing request itself needs for its summary.
 */
export function answerReserve(contextWindow) {
  return Math.max(Math.min(2048, Math.floor(contextWindow / 4)), Math.min(16384, Math.floor(contextWindow / 6)))
}

const overflowText = (tokens, contextWindow) => `The conversation is ${tokens.toLocaleString('en-US')} tokens long, which leaves too little of this model's ${contextWindow.toLocaleString('en-US')}-token context window for an answer. DSH condenses the conversation and tries again. If it cannot, run /compact, start a new session, or choose a larger context window in Settings > Models > Run local model.`

/** A terminal failure chunk; dsh-llm routes on `code`. */
const failure = (kind, code, message, status) => ({
  type: 'finish',
  reason: { kind, failure: { message, code, ...status === undefined ? {} : { status } } },
})

function reminder(text) {
  return `<system-reminder>\n${text.replaceAll('</system-reminder>', '<\\/system-reminder>')}\n</system-reminder>`
}

/** llama.cpp chat templates parse tool arguments, so they must be a JSON object. */
function safeArguments(raw) {
  try {
    const parsed = JSON.parse(raw)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return raw
  } catch {}
  return JSON.stringify({ input: raw })
}

/** Convert the projected harness history into OpenAI-style chat messages. */
export function toChatMessages(options) {
  const system = options.system ? [options.system] : []
  let index = 0
  for (; index < options.messages.length && options.messages[index].role === 'system'; index++) {
    const text = textOf(options.messages[index].content)
    if (text) system.push(text)
  }
  const messages = []
  if (system.length > 0) messages.push({ role: 'system', content: system.join('\n\n') })
  const pushUser = (text) => {
    if (!text) return
    const last = messages[messages.length - 1]
    // Chat templates expect alternating turns; adjacent user-side texts merge.
    if (last?.role === 'user') last.content += `\n\n${text}`
    else messages.push({ role: 'user', content: text })
  }
  for (const message of options.messages.slice(index)) {
    switch (message.role) {
      case 'system':
      case 'developer': {
        // Templates read only a leading system message; later instructions arrive as reminders.
        const text = textOf(message.content)
        if (text) pushUser(reminder(text))
        break
      }
      case 'user':
        pushUser(textOf(message.content))
        break
      case 'assistant': {
        const text = textOf(message.content, '')
        const reasoning = message.content.filter(block => block.type === 'reasoning').map(block => block.text).join('')
        const calls = message.content.filter(block => block.type === 'tool-call').map(block => ({
          id: block.id,
          type: 'function',
          function: { name: block.name, arguments: safeArguments(block.arguments) },
        }))
        if (!text && calls.length === 0) break
        messages.push({
          role: 'assistant',
          content: text,
          ...reasoning ? { reasoning_content: reasoning } : {},
          ...calls.length > 0 ? { tool_calls: calls } : {},
        })
        break
      }
      case 'tool':
        messages.push({ role: 'tool', tool_call_id: message.toolCallId, content: textOf(message.content) || '(no output)' })
        break
      default:
        break
    }
  }
  return messages
}

/** Parse a server-sent event stream into JSON payloads. */
async function* sseEvents(body) {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    for (;;) {
      const end = buffer.indexOf('\n')
      if (end < 0) break
      const line = buffer.slice(0, end).replace(/\r$/, '')
      buffer = buffer.slice(end + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '' || data === '[DONE]') continue
      yield JSON.parse(data)
    }
  }
}

function classifyHttp(status, text) {
  let message = text
  let type = ''
  try {
    const parsed = JSON.parse(text)
    message = parsed?.error?.message ?? text
    type = String(parsed?.error?.type ?? '')
  } catch {}
  if (/exceed_context_size|context size|context window|too many tokens/i.test(`${type} ${message}`)) return ['CONTEXT_WINDOW_EXCEEDED', message]
  if (status === 401 || status === 403) return ['AUTH', message]
  if (status === 400 || status === 404 || status === 422) return ['INVALID_REQUEST', message]
  if (status === 503 || status === 429) return ['RATE_LIMIT', message]
  return ['SERVER', message]
}

export class AistraAdapter {
  /**
   * @param {object} options
   * @param {() => Map<string, object>} options.models current model table
   * @param {import('./engine.js').Engine} options.engine
   * @param {() => object} options.settings
   * @param {{info(m: string): void, warn(m: string): void}} options.logger
   */
  constructor({ models, engine, settings, logger }) {
    this.models = models
    this.engine = engine
    this.settings = settings
    this.logger = logger
  }

  providerInfo(provider) { return { id: provider, name: 'Aistra (local)' } }
  providerRetryPolicy() { return RETRY_POLICY }
  imageRequestPricing() { return undefined }
  imageRequestTarget(_provider, _model, image) {
    return { width: image.width, height: image.height, maxImageBytes: image.bytes, imageTargetBytes: image.bytes }
  }

  async listModels(provider) {
    const models = [...this.models().values()]
    if (models.length === 0) {
      return [{ provider, id: PLACEHOLDER_MODEL, name: 'No models yet: add a .gguf file', inputModalities: ['text'] }]
    }
    return models.map(model => ({
      provider,
      id: model.id,
      name: model.name,
      description: describeModel(model),
      inputModalities: ['text'],
      badge: { text: `Local · ${Math.round(model.bytes / 1024 ** 3)} GB`, tone: 'neutral' },
    }))
  }

  async resolveModel(provider, id) {
    const model = this.models().get(id)
    if (!model) return { provider, id, name: id === PLACEHOLDER_MODEL ? 'No models yet' : id, inputModalities: ['text'] }
    const settings = this.settings(id)
    const contextWindow = Math.max(2048, Math.min(settings.contextSize, model.summary.contextLength ?? 8192))
    const controls = model.summary.reasoning
    const initial = defaultReasoning(model, settings)
    return {
      provider,
      id,
      name: model.name,
      description: describeModel(model),
      inputModalities: ['text'],
      context: { contextWindow },
      // Without a cap an answer is limited by the context window alone, which stream() guards.
      ...settings.maxOutputTokens > 0 ? { defaultMaxTokens: Math.min(settings.maxOutputTokens, Math.floor(contextWindow / 2)) } : {},
      // The selectable levels are the ones this model's own chat template accepts.
      ...controls.levels.length > 0
        ? {
            reasoning: {
              efforts: controls.levels.map(level => ({ id: level, name: effortName(level) })),
              ...initial === undefined ? {} : { defaultEffort: initial },
            },
          }
        : {},
    }
  }

  async prepareCall(provider, model, signal) {
    return { model: await this.resolveModel(provider, model, signal), stream: options => this.stream(options) }
  }

  async* stream(options) {
    const model = this.models().get(options.model)
    if (!model) {
      if (this.models().size === 0) yield failure('error', 'NO_LOCAL_MODELS', noModelsText(this.settings(options.model)))
      else yield failure('error', 'UNKNOWN_MODEL', `Aistra has no local model "${options.model}". It may have been moved or deleted. Run /aistra rescan, then choose a model again.`)
      return
    }
    const signal = options.signal
    let lease
    try {
      lease = await this.engine.acquire(model, signal)
    } catch (error) {
      if (signal?.aborted) yield failure('aborted', 'ABORTED', 'Cancelled while the model was loading. Loading stopped and starts again with your next message.')
      else yield failure('error', 'MODEL_LOAD_FAILED', String(error?.message ?? error))
      return
    }

    let stats
    let read // prompt tokens the engine holds for this request, known even when it is cancelled
    const stopped = `The local engine stopped while answering (it may have run out of memory). Send the message again to restart it. Engine log: ${lease.logFile}`
    // Short side requests (session titles) get their own slot, so they neither wait behind a long
    // prompt nor push the conversation out of the engine's memory. Compaction reads the
    // conversation itself, so it stays with it.
    const main = options.purpose === undefined || options.purpose === 'compaction'
    // The conversation's own requests must leave room for an answer. The condensing request is
    // exempt: it is what makes that room.
    const contextWindow = lease.plan.contextSize
    const guarded = main && options.purpose !== 'compaction' && Number.isFinite(contextWindow) && contextWindow > 0
    const promptLimit = guarded ? contextWindow - answerReserve(contextWindow) : Infinity
    // Stops the engine when this adapter ends the request itself.
    const ended = new AbortController()
    const requestSignal = signal ? AbortSignal.any([signal, ended.signal]) : ended.signal
    // The engine is done with this request once its stream ends or is cancelled. Releasing at that
    // moment, and not only when this generator finishes, matters: a caller may stop reading after
    // the last event, or after cancelling, and never resume the generator.
    const release = () => lease.release(stats ?? (main && read !== undefined ? { main: true, partial: true, readTokens: read } : undefined))
    signal?.addEventListener('abort', release, { once: true })
    try {
      const tools = (options.tools ?? []).filter(tool => !tool.deferLoading).map(tool => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      }))
      const reasoning = reasoningArguments(model, options.reasoningEffort ?? defaultReasoning(model, this.settings(model.id)))
      const body = {
        model: model.id,
        messages: toChatMessages(options),
        stream: true,
        stream_options: { include_usage: true },
        cache_prompt: true,
        return_progress: true,
        ...lease.plan.slots > 1 ? { id_slot: main ? MAIN_SLOT : SIDE_SLOT } : {},
        ...tools.length > 0 ? { tools } : {},
        ...options.maxTokens === undefined ? {} : { max_tokens: options.maxTokens },
        ...options.temperature === undefined ? {} : { temperature: options.temperature },
        ...options.stop === undefined || options.stop.length === 0 ? {} : { stop: options.stop },
        ...reasoning === undefined ? {} : { chat_template_kwargs: reasoning },
      }

      let response
      try {
        response = await fetch(`${lease.baseURL}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${lease.apiKey}` },
          body: JSON.stringify(body),
          signal: requestSignal,
        })
      } catch (error) {
        release()
        if (signal?.aborted) yield failure('aborted', 'ABORTED', 'The request was cancelled.')
        else yield failure('error', 'TRANSPORT', stopped)
        return
      }
      if (!response.ok || response.body === null) {
        const [code, message] = classifyHttp(response.status, await response.text().catch(() => ''))
        release()
        yield failure('error', code, message || `The engine answered HTTP ${response.status}.`, response.status)
        return
      }

      // One open text or reasoning block at a time; tool calls keep their own blocks.
      let nextIndex = 0
      let open // { index, type, text }
      const toolBlocks = new Map() // provider tool index -> { index, id, name, arguments }
      let finishReason
      let usage
      let timings
      let reading = false
      let tooLong // prompt tokens of a conversation that leaves no room for an answer
      const closeOpen = function* () {
        if (!open) return
        yield { type: 'block-end', index: open.index, block: { type: open.type, text: open.text } }
        open = undefined
      }
      const write = function* (type, text) {
        if (open && open.type !== type) yield* closeOpen()
        if (!open) {
          open = { index: nextIndex++, type, text: '' }
          yield { type: 'block-start', index: open.index, blockType: type }
        }
        open.text += text
        yield { type: type === 'text' ? 'text-delta' : 'reasoning-delta', index: open.index, text }
      }

      try {
        for await (const event of sseEvents(response.body)) {
          lease.touch()
          if (event.error) {
            const [code, message] = classifyHttp(Number(event.error.code) || 500, JSON.stringify(event))
            release()
            yield* closeOpen()
            yield failure('error', code, message)
            return
          }
          if (event.usage) usage = event.usage
          if (event.timings) timings = event.timings
          const progress = event.prompt_progress
          if (main && progress && Number.isFinite(progress.processed) && progress.total > 0) {
            read = progress.processed
            reading = true
            lease.progress({ processed: progress.processed, total: progress.total, cached: progress.cache ?? 0 })
            if (progress.total > promptLimit) { tooLong = progress.total; break }
          }
          const choice = event.choices?.[0]
          if (!choice) continue
          const delta = choice.delta ?? {}
          if (reading && (delta.reasoning_content || delta.content || delta.tool_calls)) { reading = false; lease.progress(undefined) }
          if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) yield* write('reasoning', delta.reasoning_content)
          if (typeof delta.content === 'string' && delta.content.length > 0) yield* write('text', delta.content)
          for (const call of delta.tool_calls ?? []) {
            const key = call.index ?? 0
            let block = toolBlocks.get(key)
            if (!block) {
              yield* closeOpen()
              block = { index: nextIndex++, id: call.id || `call_${key}_${Date.now().toString(36)}`, name: '', arguments: '' }
              toolBlocks.set(key, block)
              yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
            }
            const name = call.function?.name
            if (typeof name === 'string' && name.length > 0) block.name = name
            const piece = typeof call.function?.arguments === 'string' ? call.function.arguments : ''
            block.arguments += piece
            if (piece.length > 0 || name) {
              yield { type: 'tool-call-delta', index: block.index, id: block.id, ...block.name ? { name: block.name } : {}, argumentsDelta: piece }
            }
          }
          if (choice.finish_reason) finishReason = choice.finish_reason
        }
      } catch (error) {
        release()
        yield* closeOpen()
        if (signal?.aborted) yield failure('aborted', 'ABORTED', 'The request was cancelled.')
        else yield failure('error', 'TRANSPORT', stopped)
        return
      }

      if (tooLong !== undefined) {
        ended.abort()
        release()
        yield* closeOpen()
        this.logger.info(`aistra: ${model.id} prompt of ${tooLong} tokens leaves no room to answer in ${contextWindow}; asking DSH to condense the conversation`)
        yield failure('error', 'CONTEXT_WINDOW_EXCEEDED', overflowText(tooLong, contextWindow))
        return
      }

      if (timings) {
        stats = {
          main,
          promptTokens: timings.prompt_n,
          cachedTokens: timings.cache_n,
          promptTokensPerSecond: timings.prompt_per_second,
          outputTokens: timings.predicted_n,
          tokensPerSecond: timings.predicted_per_second,
          draftGenerated: timings.draft_n,
          draftAccepted: timings.draft_n_accepted,
        }
        this.logger.info(`aistra: ${model.id} ${timings.predicted_n} tokens at ${Number(timings.predicted_per_second ?? 0).toFixed(1)} tok/s, prompt ${timings.prompt_n} new + ${timings.cache_n ?? 0} cached at ${Number(timings.prompt_per_second ?? 0).toFixed(0)} tok/s`)
      }
      release()

      yield* closeOpen()
      let invalidArguments
      for (const block of [...toolBlocks.values()].sort((a, b) => a.index - b.index)) {
        const args = block.arguments.length > 0 ? block.arguments : '{}'
        try { JSON.parse(args) } catch { invalidArguments ??= `Tool call "${block.name}" has arguments that are not valid JSON.` }
        yield { type: 'block-end', index: block.index, block: { type: 'tool-call', id: block.id, name: block.name, arguments: args } }
      }

      const promptTokens = usage?.prompt_tokens ?? ((timings?.prompt_n ?? 0) + (timings?.cache_n ?? 0))
      const cached = Math.min(promptTokens, usage?.prompt_tokens_details?.cached_tokens ?? timings?.cache_n ?? 0)
      const outputTokens = usage?.completion_tokens ?? timings?.predicted_n ?? 0
      // The engine also stops with "length" when the context window fills while it writes. That
      // is not the caller's cap: the answer cannot be continued, only redone with a shorter
      // conversation, so it is reported as the window being exceeded.
      const windowFilled = guarded && finishReason === 'length' && (options.maxTokens === undefined || outputTokens < options.maxTokens)
      if (windowFilled) {
        this.logger.info(`aistra: ${model.id} filled its ${contextWindow}-token context window after ${outputTokens} answer tokens; asking DSH to condense the conversation`)
        yield failure('error', 'CONTEXT_WINDOW_EXCEEDED', overflowText(promptTokens + outputTokens, contextWindow))
        return
      }
      yield {
        type: 'usage',
        usage: {
          inputTokens: promptTokens - cached,
          outputTokens,
          totalTokens: promptTokens + outputTokens,
          ...cached > 0 ? { cacheReadTokens: cached } : {},
        },
      }

      if (finishReason === undefined) {
        yield failure('error', 'STREAM_CLOSED', 'The engine closed the stream before finishing the answer.')
      } else if (finishReason === 'length') {
        yield { type: 'finish', reason: { kind: 'max-tokens' } }
      } else if (invalidArguments !== undefined) {
        yield failure('error', 'INVALID_TOOL_ARGUMENTS', invalidArguments)
      } else if (nextIndex === 0) {
        yield failure('error', 'EMPTY_RESPONSE', `${model.name} returned an empty answer.`)
      } else {
        yield { type: 'finish', reason: { kind: toolBlocks.size > 0 ? 'tool-calls' : 'stop' } }
      }
    } finally {
      signal?.removeEventListener('abort', release)
      release()
    }
  }
}

function describeModel(model) {
  const gib = (model.bytes / 1024 ** 3).toFixed(1)
  const parts = [`${gib} GB on disk`]
  if (model.summary.expertCount > 0) parts.push('mixture of experts')
  if (model.drafter) parts.push('drafter available')
  return parts.join(', ')
}
