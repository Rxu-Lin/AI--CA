import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ViteDevServer } from 'vite'
import { falImageEndpoint, falImageReferenceLimit, nanoBanana3Model, nearestFalAspectRatio } from '../src/falImageModels.ts'
import { FalQueueError, falKey, falQueueRequest, falTaskId } from './falQueue.ts'
import { workSizeAllowed, type PixelSize } from '../src/outpaint.ts'

type Json = Record<string, unknown>
type Dependencies = {
  readBody(req: IncomingMessage): Promise<string>
  sendJson(res: ServerResponse, status: number, data: unknown): void
  consumeGenerationQuota(req: IncomingMessage): boolean
  fetchUpstream(url: string, init?: RequestInit): Promise<Response>
  prepareReferences(images: string[], limit: number): Promise<string[]>
  aspectRatioFromSize(size: string): string
  models: Record<string, { resolutions: readonly string[]; defaultResolution: string }>
}

const canvasRatios = ['1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4']
export function falSize(model: string, size: string, resolution: string, editing: boolean) {
  const nanoBanana = model.startsWith('gemini-') || model === nanoBanana3Model.id
  if (size === 'auto' && (editing || model === nanoBanana3Model.id)) {
    if (nanoBanana) return { aspect_ratio: 'auto', resolution }
    return { image_size: model.startsWith('gpt-') ? 'auto' : `auto_${resolution}` }
  }
  if (size === 'auto') size = '1:1'
  const [ratioWidth, ratioHeight] = size.split(/[:x]/).map(Number)
  const ratio = ratioWidth / ratioHeight
  if (!Number.isFinite(ratio) || ratioWidth <= 0 || ratioHeight <= 0) throw new FalQueueError('请选择有效的画面比例。')
  if (nanoBanana) {
    const supportedRatios = model === nanoBanana3Model.id ? nanoBanana3Model.ratios : canvasRatios
    const aspect_ratio = nearestFalAspectRatio(ratioWidth, ratioHeight, supportedRatios)
    return { aspect_ratio, resolution }
  }
  const gpt = model.startsWith('gpt-')
  const limit = gpt ? 3 : 16
  const aspect = Math.min(limit, Math.max(1 / limit, ratio))
  // Tier is a pixel budget. GPT additionally caps the long side and requires multiples of 16.
  const pixels = Math.min((parseFloat(resolution) * 1024) ** 2, gpt ? 8_294_400 : Infinity)
  const height = Math.sqrt(pixels / aspect)
  const width = height * aspect
  const scale = gpt ? Math.min(1, 3840 / Math.max(width, height)) : 1
  const dimension = (n: number) => Math.max(16, Math.floor(n * scale / 16 + 1e-8) * 16)
  const w = dimension(width), h = dimension(height)
  return { image_size: { width: Math.min(w, limit * h), height: Math.min(h, limit * w) } }
}

function referenceUrl(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new FalQueueError('参考图地址无效。')
  if (value.startsWith('data:image/')) return value
  const url = URL.canParse(value, 'http://localhost') && new URL(value, 'http://localhost')
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new FalQueueError('参考图地址无效。')
  if (/^\/api\/projects\/assets\/[\da-f-]{20,}\//i.test(url.pathname)) return url.pathname
  if (!/^https?:\/\//i.test(value) || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new FalQueueError('请重新上传本地参考图，或使用可访问的图片地址。')
  }
  return url.href
}

export function createFalImageService(deps: Dependencies) {
  return async (operation: 'submit' | 'status' | 'result', body: Json) => {
    const model = typeof body.model === 'string' ? body.model : ''
    const endpoint = falImageEndpoint(model)
    const config = deps.models[model]
    if (!endpoint || !config) throw new FalQueueError('fal 未提供这个生图模型，请重新选择。')
    const key = falKey(body.apiKey)
    if (operation === 'submit') {
      if (typeof body.prompt !== 'string' || !body.prompt.trim()) throw new FalQueueError('请填写图像生成提示词。')
      const inputs = body.referenceImageUrls ?? []
      if (!Array.isArray(inputs)) throw new FalQueueError('参考图列表无效。')
      const limit = falImageReferenceLimit(model)
      if (inputs.length > limit) throw new FalQueueError(`此 fal 模型最多支持 ${limit} 张参考图，当前已连接 ${inputs.length} 张。`)
      const resolution = body.imageSize ?? config.defaultResolution
      if (typeof resolution !== 'string' || !config.resolutions.includes(resolution)) throw new FalQueueError('此 fal 模型不支持所选清晰度。')
      const size = deps.aspectRatioFromSize(String(body.size || '1024x1024'))
      const withMask = Boolean(body.maskUrl && inputs.length && (model.startsWith('gpt-') || model === nanoBanana3Model.id))
      if (model === nanoBanana3Model.id && body.maskUrl && !inputs.length) throw new FalQueueError('蒙版编辑需要一张原图。')
      if (body.background !== undefined && (body.background !== 'transparent' || model !== nanoBanana3Model.id)) {
        throw new FalQueueError('当前模型不支持所选背景模式。')
      }
      const work = body.workSize as PixelSize | undefined
      if (work !== undefined && (!work || !withMask || !model.startsWith('gpt-image-2.6-') || !workSizeAllowed(work))) {
        throw new FalQueueError('扩图工作尺寸或蒙版无效。')
      }
      const imageSize = work ? { image_size: { width: work.width, height: work.height } } : falSize(model, size, resolution, inputs.length > 0)
      const urls = inputs.map(referenceUrl)
      if (withMask) urls.push(referenceUrl(body.maskUrl))
      const prepared = await deps.prepareReferences(urls, limit + Number(withMask))
      const mask = withMask ? prepared.pop() : undefined
      const data = await falQueueRequest(deps.fetchUpstream, falImageEndpoint(model, inputs.length > 0)!, key, '', {
        prompt: body.prompt.trim(), ...imageSize, num_images: 1, output_format: 'png',
        ...(body.background ? { background: body.background } : {}),
        ...(prepared.length ? { image_urls: prepared } : {}), ...(mask ? { mask_url: mask } : {}),
      })
      return { requestId: falTaskId(data.request_id) }
    }

    const taskId = falTaskId(body.requestId)
    const data = await falQueueRequest(deps.fetchUpstream, falImageEndpoint(model, body.edit === true)!, key, `/requests/${taskId}${operation === 'status' ? '/status' : ''}`)
    if (operation === 'status') {
      if (!['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'].includes(String(data.status))) throw new FalQueueError('fal 返回了未知任务状态。', 502)
      return { status: data.status }
    }
    if (Array.isArray(data.has_nsfw_concepts) && data.has_nsfw_concepts.some(Boolean)) throw new FalQueueError('fal 未返回可展示的图片。', 422)
    const link = Array.isArray(data.images) && data.images[0]?.url
    const url = typeof link === 'string' && URL.canParse(link) && new URL(link)
    const hostedByFal = url && (/(^|\.)fal\.media$/i.test(url.hostname)
      || (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/falserverless/')))
    if (!hostedByFal || url.protocol !== 'https:' || url.username || url.password || url.port) {
      throw new FalQueueError('fal 未返回有效的结果图片。', 502)
    }
    return { imageUrl: url.href }
  }
}

export function falImagePlugin(deps: Dependencies): Plugin {
  const run = createFalImageService(deps)
  function configure(server: Pick<ViteDevServer, 'middlewares'>) {
    server.middlewares.use('/api/fal/images', async (req, res, next) => {
      const operation = req.url?.split('?')[0].slice(1)
      if (operation !== 'submit' && operation !== 'status' && operation !== 'result') { next(); return }
      res.setHeader('Cache-Control', 'no-store')
      if (req.method !== 'POST') { deps.sendJson(res, 405, { error: '仅支持 POST 请求。' }); return }
      try {
        if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new FalQueueError('请从本站发起生图请求。', 403)
        if (operation === 'submit' && !deps.consumeGenerationQuota(req)) throw new FalQueueError('生图请求过于频繁，请稍后再试。', 429)
        const body = JSON.parse(await deps.readBody(req))
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new FalQueueError('fal 生图请求无效。')
        deps.sendJson(res, 200, await run(operation, body))
      } catch (error) {
        const known = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
        deps.sendJson(res, known ? Number(error.statusCode) : error instanceof SyntaxError ? 400 : 502, {
          error: known ? error.message : 'fal 生图服务连接失败，请检查网络和任务记录。',
        })
      }
    })
  }
  return { name: 'fal-image-generation', configureServer: configure, configurePreviewServer: configure }
}
