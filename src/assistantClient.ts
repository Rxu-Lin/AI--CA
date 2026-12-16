import { openAISessionChanged } from './openAIClient.ts'

export type AssistantProvider = 'openai' | 'apimart'

export type AssistantRequest = {
  provider: AssistantProvider
  apiKey?: string
  message: string
  history: { role: 'user' | 'assistant'; content: string }[]
  context: string
  images: { label: string; dataUrl: string }[]
  skill?: string
}

function assistantError(error: unknown, key?: string) {
  const text = error instanceof Error && error.message.trim() ? error.message.trim() : '助手请求失败。'
  return new Error((key ? text.replaceAll(key, '***') : text)
    .replace(/\b(?:Bearer\s+|sk-)[\w.-]+/gi, '***').slice(0, 500))
}

export async function streamAssistant(input: AssistantRequest, signal: AbortSignal, onDelta: (delta: string) => void) {
  signal.throwIfAborted()
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(300_000)])
  const apiKey = input.provider === 'apimart' ? input.apiKey?.trim() : undefined
  try {
    const response = await fetch('/api/assistant/chat', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: requestSignal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson', 'X-Canvas-Request': 'assistant' },
      body: JSON.stringify({ ...input, apiKey }),
    })
    if (!response.ok) {
      if (response.status === 401 && input.provider === 'openai' && typeof window !== 'undefined') {
        window.dispatchEvent(new Event(openAISessionChanged))
      }
      const result = await response.json().catch(() => null)
      throw new Error(typeof result?.error === 'string' && result.error.trim() ? result.error : '助手请求失败（HTTP ' + response.status + '）。')
    }
    if (!response.body) throw new Error('助手没有返回内容。')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let pending = '', hasText = false
    const cancel = () => { void reader.cancel().catch(() => {}) }
    requestSignal.addEventListener('abort', cancel, { once: true })
    try {
      // A UTF-8 character or one NDJSON event can span several network chunks.
      while (true) {
        requestSignal.throwIfAborted()
        const { value, done } = await reader.read()
        requestSignal.throwIfAborted()
        pending += decoder.decode(value, { stream: !done })
        const lines = pending.split('\n')
        pending = done ? '' : lines.pop()!
        if (pending.length > 1_000_000) throw new Error('助手返回的数据过大。')
        for (const line of lines) {
          if (!line.trim()) continue
          let event: { error?: string; delta?: string; done?: boolean }
          try { event = JSON.parse(line) } catch { throw new Error('助手返回的数据格式有误。') }
          if (event?.error) throw new Error(typeof event.error === 'string' ? event.error : '助手回复失败。')
          if (typeof event?.delta === 'string') {
            if (event.delta.trim()) hasText = true
            onDelta(event.delta)
            requestSignal.throwIfAborted()
          } else if (event?.done !== true) throw new Error('助手返回的数据格式有误。')
          if (event.done === true) {
            if (!hasText) throw new Error('助手没有返回内容。')
            return
          }
        }
        if (done) throw new Error('助手连接中断，回复可能不完整。')
      }
    } finally {
      requestSignal.removeEventListener('abort', cancel)
      cancel()
      reader.releaseLock()
    }
  } catch (error) {
    signal.throwIfAborted()
    if (requestSignal.aborted) throw new Error('等待助手回复超时，请检查网络或减少参考图。')
    if (error instanceof TypeError) throw new Error('与 AI 助手的连接中断，请检查网络。')
    throw assistantError(error, apiKey)
  }
}

const maxImageBytes = 4 * 1024 * 1024
const maxEdge = 1600
const acceptedImage = /^data:image\/(?:png|jpeg|webp);base64,/

function imageBytes(url: string) {
  return (url.length - url.indexOf(',') - 1) * 0.75 - (url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0)
}

export async function prepareAssistantImage(dataUrl: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  if (!/^data:image\/(?:png|jpe?g|webp|avif|gif|bmp);base64,/i.test(dataUrl)) {
    throw new Error('参考图格式不支持，请使用 PNG、JPEG 或 WebP 图片。')
  }
  const bytes = imageBytes(dataUrl)
  if (bytes > 64 * 1024 * 1024) throw new Error('参考图文件过大，请先缩小图片。')
  const image = new Image()
  const cancel = () => { image.src = '' }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    image.src = dataUrl
    await image.decode()
  } catch {
    signal.throwIfAborted()
    throw new Error('参考图无法读取，请检查图片是否完整或缩小后重试。')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
  signal.throwIfAborted()
  const width = image.naturalWidth, height = image.naturalHeight
  if (!width || !height || width * height > 100_000_000) throw new Error('参考图尺寸无效或过大，请先缩小图片。')
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  if (scale === 1 && bytes <= maxImageBytes && acceptedImage.test(dataUrl)) return dataUrl

  // Resize a separate copy. WebP retains alpha, and browsers without an encoder fall back to PNG.
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器无法处理参考图。')
  for (let factor = scale; factor >= scale * 0.4; factor *= 0.7) {
    canvas.width = Math.max(1, Math.round(width * factor))
    canvas.height = Math.max(1, Math.round(height * factor))
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const resized = canvas.toDataURL('image/webp', 0.94)
    if (acceptedImage.test(resized) && imageBytes(resized) <= maxImageBytes) return resized
  }
  throw new Error('参考图压缩后仍过大，请先缩小图片再试。')
}

export function parseAssistantReply(text: string): { note: string; prompt: string } {
  // Keep a partly streamed delimiter out of both the explanation and the editable prompt.
  const last = text.lastIndexOf('<')
  if (last >= 0) {
    const tail = text.slice(last).toLowerCase()
    if (['<prompt>', '</prompt>'].some(tag => tag.startsWith(tail) && tag !== tail)) text = text.slice(0, last)
  }
  const start = text.search(/<prompt>/i)
  if (start < 0) return { note: text.trim(), prompt: '' }
  const before = text.slice(0, start).trim().replace(/(^|\n)`{3}\w*$/, '').trim()
  const rest = text.slice(start + '<prompt>'.length)
  const end = rest.search(/<\/prompt>/i)
  const after = end < 0 ? '' : rest.slice(end + '</prompt>'.length).trim().replace(/^`{3}/, '').trim()
  const prompt = (end < 0 ? rest : rest.slice(0, end)).trim()
    .replace(/^`{3}[\w-]*[ \t]*\r?\n/, '').replace(/\r?\n`{3}$/, '').trim()
  return { note: [before, after].filter(Boolean).join('\n'), prompt }
}
