import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ViteDevServer } from 'vite'
import { openAIModelIds, openAIReferenceLimit, openAIResolutions, type OpenAIImageInput } from '../src/openAIImages.ts'
import { workSizeAllowed } from '../src/outpaint.ts'
import { imagePixelSize } from './imageDimensions.ts'

type Dependencies = {
  readBody(req: IncomingMessage): Promise<string>
  sendJson(res: ServerResponse, status: number, data: unknown): void
  consumeGenerationQuota(req: IncomingMessage): boolean
  fetchUpstream(url: string, init?: RequestInit): Promise<Response>
  prepareReferences(images: string[], limit: number): Promise<string[]>
  aspectRatioFromSize(size: string): string
}

class ImageRequestError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

function reference(value: unknown) {
  if (typeof value === 'string') {
    if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(value) || value.startsWith('/api/projects/assets/')) return value
    if (URL.canParse(value)) {
      const url = new URL(value)
      if (url.protocol === 'https:' && !url.username && !url.password && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return value
    }
  }
  throw new ImageRequestError('OpenAI 参考图请使用画布图片、PNG、JPG、WebP 或 HTTPS 地址。')
}

function openAISize(body: OpenAIImageInput, aspect: string) {
  if (body.workSize !== undefined) {
    if (!body.maskUrl || !body.workSize || !workSizeAllowed(body.workSize)) throw new ImageRequestError('扩图工作尺寸或蒙版无效。')
    return body.workSize.width + 'x' + body.workSize.height
  }
  if (aspect === 'auto') return 'auto'
  if (!/^\d+[:x]\d+$/.test(aspect)) throw new ImageRequestError('请选择有效的画面比例。')
  const [w, h] = aspect.split(/[:x]/).map(Number)
  if (!w || !h || !Number.isFinite(w / h)) throw new ImageRequestError('请选择有效的画面比例。')
  const pixels = imagePixelSize(w / h, body.imageSize, true)
  if (!workSizeAllowed(pixels)) throw new ImageRequestError('OpenAI 不支持这个尺寸。')
  return pixels.width + 'x' + pixels.height
}

function upstreamFailure(status: number, code: unknown) {
  // Never forward a provider error verbatim: authentication errors can include part of the key.
  if (status === 401) return 'OpenAI 密钥无效或已失效，请在顶部 API 设置中重新填写。'
  if (status === 403 || status === 404) return 'OpenAI 拒绝访问，请检查项目权限、组织验证和模型可用性。'
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached') return 'OpenAI 可用额度不足，请检查 API 账户余额和用量上限。'
  if (status === 429) return 'OpenAI 请求达到速率或额度上限，请稍后重试或检查用量。'
  if (code === 'moderation_blocked' || code === 'content_policy_violation') return 'OpenAI 未通过此次内容审核，请检查提示词和参考图。'
  if (status === 400 || status === 422) return 'OpenAI 未接受请求，请检查模型、提示词、图片尺寸和格式。'
  return 'OpenAI 生图请求失败（' + status + '），请先核对用量再重试。'
}

export async function generateOpenAIImage(deps: Dependencies, key: string, body: OpenAIImageInput, signal: AbortSignal) {
  if (!key) throw new ImageRequestError('请先在顶部 API 设置中填写 OpenAI API Key。', 401)
  if (!openAIModelIds.some(id => id === body?.model)) throw new ImageRequestError('请选择 OpenAI 支持的图像模型。')
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 32000) throw new ImageRequestError('请填写 1–32000 字的生图提示词。')
  if (!openAIResolutions.some(value => value === body.imageSize)) throw new ImageRequestError('请选择 OpenAI 支持的清晰度。')
  const inputs = body.referenceImageUrls
  if (!Array.isArray(inputs) || inputs.length > openAIReferenceLimit) throw new ImageRequestError('OpenAI 最多支持 16 张参考图。')
  if (body.background !== undefined && body.background !== 'transparent' && body.background !== 'opaque') throw new ImageRequestError('背景选项无效。')
  const size = openAISize(body, deps.aspectRatioFromSize(body.size))
  const urls = inputs.map(reference)
  if (body.maskUrl !== undefined) {
    if (!urls.length || typeof body.maskUrl !== 'string' || !body.maskUrl.startsWith('data:image/png;base64,')) {
      throw new ImageRequestError('蒙版编辑需要原图和带透明通道的 PNG 蒙版。')
    }
    urls.push(body.maskUrl)
  }
  let prepared: string[]
  try {
    prepared = await deps.prepareReferences(urls, openAIReferenceLimit + Number(Boolean(body.maskUrl)))
  } catch (error) {
    const known = error instanceof Error && 'statusCode' in error && error.statusCode === 400
    throw new ImageRequestError(known ? error.message : '无法读取 OpenAI 参考图，请检查文件并重新上传。')
  }
  const mask = body.maskUrl ? prepared.pop() : undefined
  const editing = prepared.length > 0
  const payload = {
    model: body.model, prompt: body.prompt.trim(), n: 1, size, output_format: 'png',
    ...(body.background && { background: body.background }),
    ...(editing && { images: prepared.map(image_url => ({ image_url })) }),
    ...(mask && { mask: { image_url: mask } }),
  }
  const endpoint = 'https://api.openai.com/v1/images/' + (editing ? 'edits' : 'generations')
  const response = await deps.fetchUpstream(endpoint, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(payload),
  })
  const result = await response.json().catch(() => null) as { data?: { b64_json?: string }[]; error?: { code?: string } } | null
  if (!response.ok) throw new ImageRequestError(upstreamFailure(response.status, result?.error?.code), response.status)
  const png = result?.data?.[0]?.b64_json
  if (typeof png !== 'string' || !png.startsWith('iVBORw0KGgo')) throw new ImageRequestError('OpenAI 未返回有效 PNG 图片，请先核对用量再重试。', 502)
  return { imageUrl: 'data:image/png;base64,' + png }
}

// A shared deployment must never lend one visitor's account to another browser.
// Only our image and assistant routes receive the opaque cookie. Keys stay in process memory.
export function createOpenAISessions() {
  const sessions = new Map<string, { key: string; timer: NodeJS.Timeout }>()
  const idFor = (req: IncomingMessage) => req.headers.cookie?.match(/(?:^|;\s*)canvas_openai=([a-f0-9]{64})(?:;|$)/)?.[1] ?? ''
  function forget(id: string) {
    clearTimeout(sessions.get(id)?.timer)
    sessions.delete(id)
  }
  return {
    keyFor: (req: IncomingMessage) => sessions.get(idFor(req))?.key,
    revoke: (req: IncomingMessage) => forget(idFor(req)),
    update(req: IncomingMessage, res: ServerResponse, key?: string) {
      const id = idFor(req)
      if (key && !sessions.has(id) && sessions.size >= 1024) return false
      const next = key ? randomBytes(32).toString('hex') : ''
      if (key) {
        const timer = setTimeout(() => forget(next), 12 * 60 * 60_000).unref()
        sessions.set(next, { key, timer })
      }
      forget(id)
      const secure = req.headers.origin?.startsWith('https:') || req.headers['x-forwarded-proto'] === 'https'
      res.setHeader('Set-Cookie', ['/api/openai', '/api/assistant/chat'].map(path =>
        'canvas_openai=' + next + '; HttpOnly; SameSite=Strict; Path=' + path +
        (secure ? '; Secure' : '') + (next ? '' : '; Max-Age=0')))
      return true
    },
  }
}

export function openAIImagePlugin(deps: Dependencies, sessions = createOpenAISessions()): Plugin {
  function configure(server: Pick<ViteDevServer, 'middlewares'>) {
    server.middlewares.use('/api/openai', async (req, res) => {
      const path = req.url?.split('?')[0]
      const sessionKey = sessions.keyFor(req)
      const reply = (status: number, data: unknown) => { if (!res.destroyed) deps.sendJson(res, status, data) }
      res.setHeader('Cache-Control', 'no-store')
      const origin = req.headers.origin
      if ((origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        return reply(403, { error: '请在当前画布中使用 OpenAI 服务。' })
      }
      if (path === '/session' && req.method === 'GET') return reply(200, { configured: Boolean(sessionKey) })
      if (req.headers['x-canvas-request'] !== 'openai') return reply(403, { error: 'OpenAI 请求来源无效。' })
      if (path === '/session' && (req.method === 'POST' || req.method === 'DELETE')) {
        const key = req.method === 'POST' ? req.headers.authorization?.match(/^Bearer (sk-[A-Za-z0-9_-]{8,508})$/)?.[1] : undefined
        if (req.method === 'POST' && !key) return reply(400, { error: '请填写完整的 OpenAI API Key（sk- 开头）。' })
        if (!sessions.update(req, res, key)) return reply(503, { error: 'OpenAI 会话已满，请稍后重试。' })
        return reply(200, { configured: Boolean(key) })
      }
      if (path !== '/images' || req.method !== 'POST') return reply(404, { error: 'OpenAI 路径无效。' })
      if (!sessionKey) return reply(401, { error: '请在顶部 API 设置中填写 OpenAI API Key。' })
      if (!deps.consumeGenerationQuota(req)) return reply(429, { error: '请求过于频繁，请稍后重试。' })
      const client = new AbortController()
      const disconnect = () => client.abort()
      res.once('close', disconnect)
      const signal = AbortSignal.any([client.signal, AbortSignal.timeout(300_000)])
      try {
        const body = JSON.parse(await deps.readBody(req))
        const image = await generateOpenAIImage(deps, sessionKey, body, signal)
        reply(200, image)
      } catch (error) {
        if (error instanceof ImageRequestError) {
          if (error.status === 401) sessions.revoke(req)
          reply(error.status, { error: error.message })
        } else if (error instanceof SyntaxError) reply(400, { error: 'OpenAI 请求格式无效。' })
        else reply(signal.aborted ? 504 : 502, { error: '连接 OpenAI 超时或中断，请检查网络并核对用量后再试。' })
      } finally {
        res.off('close', disconnect)
      }
    })
  }
  return { name: 'openai-images', configureServer: configure, configurePreviewServer: configure }
}
