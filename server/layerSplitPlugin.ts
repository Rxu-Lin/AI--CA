import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { FalQueueError, falKey as providerKey, falQueueRequest, falTaskId as requestId } from './falQueue.ts'

import { apiMartNanoBanana3Model, falImageEndpoint, nanoBanana3Model, nanoDecompositionModel, supportsTransparentPng } from '../src/falImageModels.ts'
import { fillInstruction, splitLayerLimits, usesNativeFillMask, type ApiMartAccess, type FillProvider, type SplitProvider } from '../src/layerFill.ts'
import { falSize } from './falImagePlugin.ts'

// fal's queue endpoint is deliberately fixed: the browser never forwards its key to arbitrary URLs.
const legacySplitEndpoint = 'fal-ai/qwen-image-layered'
const samEndpoint = 'fal-ai/sam-3/image'
const cutoutEndpoint = 'google/nano-banana-3/segment'
type MartLayerConfig = ApiMartAccess & { mode: 'apimart'; model: string; size: string; layerDecomposition?: true; background?: 'transparent' }
const maxImageBytes = 25 * 1024 * 1024
const assetSession = '00000000-0000-4000-8000-000000000000'
type Dependencies = {
  readBody: (req: IncomingMessage) => Promise<string>
  sendJson: (res: ServerResponse, status: number, body: unknown) => void
  fetchUpstream: (url: string, init?: RequestInit) => Promise<Response>
  loadImageBuffer: (url: string) => Promise<{ buffer: Buffer; mediaType: string }>
  consumeGenerationQuota: (req: IncomingMessage) => boolean
  imageModels: Record<string, { defaultResolution: string }>
  submitMart: (config: MartLayerConfig, prompt: string, refs: string[], maskUrl?: string) => Promise<{ requestId?: string; imageUrl?: string }>
  readMart: (config: MartLayerConfig, id: string) => Promise<{ status: string; imageUrl?: string; layerUrls?: string[]; error?: string }>
  cacheDir?: string
}
type Json = Record<string, unknown>

export class LayerSplitError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 400) { super(message); this.statusCode = statusCode }
}
function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LayerSplitError('分层接口返回了无效数据。', 502)
  return value as Json
}
async function boundedBytes(response: Response) {
  if (!response.ok) throw new LayerSplitError(`下载分层图像失败（${response.status}），可继续获取结果。`, 502)
  if (Number(response.headers.get('content-length')) > maxImageBytes) throw new LayerSplitError('单个图层超过 25 MB。', 502)
  const reader = response.body?.getReader()
  if (!reader) throw new LayerSplitError('图层文件为空。', 502)
  const parts: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > maxImageBytes) throw new LayerSplitError('单个图层超过 25 MB。', 502)
      parts.push(value)
    }
  } catch (error) { await reader.cancel(); throw error }
  return Buffer.concat(parts, length)
}
export function pngDimensions(buffer: Buffer) {
  if (buffer.length < 33 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || buffer.subarray(12, 16).toString() !== 'IHDR') {
    throw new LayerSplitError('分层接口未返回 PNG 图层。', 502)
  }
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20)
  if (!width || !height || width * height > 16_777_216) throw new LayerSplitError('图层像素尺寸无效或超过 1600 万像素。', 502)
  return { width, height }
}

export function createLayerSplitService(deps: Dependencies) {
  function modelName(value: unknown): string | undefined {
    if (value === undefined || value === 'qwen') return undefined
    if (value === cutoutEndpoint || value === nanoDecompositionModel) return value
    if (typeof value !== 'string' || (value !== 'sam3' && !falImageEndpoint(value, true))) throw new LayerSplitError('不支持的分层模型。')
    return value
  }
  async function queue(operation: string, key: string, body: unknown, model: string | undefined) {
    const path = model === nanoDecompositionModel || model === cutoutEndpoint ? model
      : model === 'sam3' ? samEndpoint : model ? falImageEndpoint(model, true)
      : body === undefined ? legacySplitEndpoint : undefined
    if (!path) throw new LayerSplitError('不支持的分层模型。')
    return falQueueRequest(deps.fetchUpstream, path, key, operation, body)
  }
  async function inputPng(value: unknown, label: string) {
    if (typeof value !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value)) throw new LayerSplitError(`${label}必须为 PNG 图片。`)
    if (value.length > Math.ceil(maxImageBytes * 4 / 3) + 50) throw new LayerSplitError(`${label}不能超过 25 MB。`, 413)
    const image = await deps.loadImageBuffer(value)
    return { url: value, ...pngDimensions(image.buffer) }
  }
  async function segmentSubmit(body: Json) {
    const key = providerKey(body.apiKey)
    const image = await inputPng(body.imageUrl, '原图')
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : ''
    const points = body.points === undefined ? [] : body.points
    if (!Array.isArray(points) || points.length > 32) throw new LayerSplitError('最多添加 32 个标记。')
    const pointPrompts = points.map(item => {
      const p = record(item)
      if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || Number(p.x) < 0 || Number(p.x) >= image.width || Number(p.y) < 0 || Number(p.y) >= image.height || ![0, 1].includes(Number(p.label)) || typeof p.label !== 'number') throw new LayerSplitError('标记坐标无效。')
      return { x: p.x, y: p.y, label: p.label, object_id: 0 }
    })
    let boxPrompts: Json[] = []
    if (body.box) {
      const box = record(body.box)
      if (!['x', 'y', 'width', 'height'].every(field => Number.isInteger(box[field])) || Number(box.x) < 0 || Number(box.y) < 0 || Number(box.width) < 2 || Number(box.height) < 2 || Number(box.x) + Number(box.width) > image.width || Number(box.y) + Number(box.height) > image.height) throw new LayerSplitError('框选范围无效。')
      boxPrompts = [{ x_min: box.x, y_min: box.y, x_max: Number(box.x) + Number(box.width), y_max: Number(box.y) + Number(box.height), object_id: 0 }]
    }
    if (!prompt && !pointPrompts.some(p => p.label === 1) && !boxPrompts.length) throw new LayerSplitError('请描述元素，或添加包含标记 / 框选。')
    const result = await queue('', key, {
      image_url: image.url, prompt, point_prompts: pointPrompts, box_prompts: boxPrompts,
      apply_mask: false, return_multiple_masks: false, max_masks: 1, output_format: 'png',
    }, 'sam3')
    return { requestId: requestId(result.request_id), model: 'sam3' }
  }
  async function cutoutSubmit(body: Json) {
    const key = providerKey(body.apiKey)
    const source = await inputPng(body.imageUrl, '原图')
    const target = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : ''
    const marked = body.markedImageUrl ? await inputPng(body.markedImageUrl, '标记图') : undefined
    if (!target && !marked) throw new LayerSplitError('请描述要提取的主体，或在图上标记其位置。')
    if (marked && (marked.width !== source.width || marked.height !== source.height)) throw new LayerSplitError('标记图与原图的尺寸必须一致。')
    if (body.placement !== 'original' && body.placement !== 'centered') throw new LayerSplitError('请选择主体的摆放位置。')
    const ratio = body.aspectRatio ?? 'auto'
    if (ratio !== 'auto' && !nanoBanana3Model.ratios.some(value => value === ratio)) throw new LayerSplitError('不支持该提取比例。')
    const model = cutoutEndpoint
    const result = await queue('', key, {
      image_url: source.url, placement: body.placement, resolution: '2K', aspect_ratio: ratio,
      ...(target && { objects: [target] }),
      ...(marked && { marked_image_url: marked.url, prompt: 'Extract the selected subject as one transparent cutout. Red marks indicate the target. Blue crosses mark excluded objects. Omit all markup.' }),
    }, model)
    return { requestId: requestId(result.request_id), model }
  }

  async function fillInputs(body: Json, provider: FillProvider, model: string) {
    if (body.task !== 'background' && body.task !== 'layer') throw new LayerSplitError('补全任务类型无效。')
    const image = await inputPng(body.imageUrl, '编辑图像'), mask = await inputPng(body.maskUrl, '选区')
    if (image.width !== mask.width || image.height !== mask.height) throw new LayerSplitError('选区与原图尺寸必须一致。')
    const native = usesNativeFillMask(provider, model)
    const instruction = typeof body.prompt === 'string' ? body.prompt : ''
    return { refs: native ? [image.url] : [image.url, mask.url], maskUrl: native ? mask.url : undefined,
      prompt: fillInstruction(body.task, instruction, !native) }
  }

  async function editSubmit(body: Json) {
    const key = providerKey(body.apiKey), model = modelName(body.model)
    if (!model || !falImageEndpoint(model, true)) throw new LayerSplitError('请选择 fal 支持的补全模型。')
    const input = await fillInputs(body, 'fal', model)
    const nano = model === nanoBanana3Model.id
    const background = body.task === 'background' || body.background === 'opaque' ? 'opaque' : 'transparent'
    const imageSize = input.maskUrl && !nano ? { image_size: 'auto' }
      : falSize(model, String(body.size || 'auto'), nano ? nanoBanana3Model.defaultResolution : deps.imageModels[model].defaultResolution, true)
    const result = await queue('', key, {
      image_urls: input.refs, prompt: input.prompt, ...imageSize,
      ...(input.maskUrl && { mask_url: input.maskUrl, background }),
      ...(!nano && { enable_safety_checker: true, ...(input.maskUrl && { quality: 'high' }) }),
      output_format: 'png', num_images: 1,
    }, model)
    return { requestId: requestId(result.request_id), model }
  }

  function martConfig(body: Json): MartLayerConfig {
    const cfg = body.config as Partial<ApiMartAccess> | undefined
    if (typeof cfg?.endpoint !== 'string' || !cfg.endpoint.trim() || typeof cfg.apiKey !== 'string' || !cfg.apiKey.trim()) {
      throw new LayerSplitError('请在顶部 API 设置中配置 API Mart。', 400)
    }
    if (typeof body.model !== 'string' || !Object.hasOwn(deps.imageModels, body.model)) throw new LayerSplitError('请选择 API Mart 支持的图像模型。')
    const split = body.task === 'decomposition'
    if (split && body.model !== apiMartNanoBanana3Model.id) throw new LayerSplitError('请使用 Nano Banana 3 自动分层。')
    return { mode: 'apimart', endpoint: cfg.endpoint.trim(), apiKey: cfg.apiKey.trim(), model: body.model, size: String(body.size || '1:1'),
      ...(split && { layerDecomposition: true }) }
  }
  async function martSubmit(body: Json) {
    const config = martConfig(body)
    if (config.layerDecomposition) {
      const input = await splitInput(body, 'apimart')
      // API Mart expresses the target count and order through a required prompt.
      const prompt = [
        `将原图拆为共 ${input.numLayers} 个对齐的 PNG 图层。第一层为补全遮挡区域的不透明背景，其余为透明前景。保留原图构图、元素位置、比例和细节。`,
        input.descriptions && '从背景到前景依次为：\n' + input.descriptions.map((name, index) => `${index + 1}. ${name}`).join('\n'),
        input.caption,
      ].filter(Boolean).join('\n')
      return deps.submitMart({ ...config, size: input.ratio }, prompt, [input.imageUrl])
    }
    const input = await fillInputs(body, 'apimart', config.model)
    if (body.task === 'layer' && body.background !== 'opaque' && input.maskUrl && supportsTransparentPng('apimart', config.model)) {
      config.background = 'transparent'
    }
    return deps.submitMart(config, input.prompt, input.refs, input.maskUrl)
  }
  async function martStatus(body: Json) {
    const config = martConfig(body)
    if (typeof body.requestId !== 'string' || !/^[\w-][\w./:-]{0,199}$/.test(body.requestId)) throw new LayerSplitError('图层任务编号无效。')
    const task = await deps.readMart(config, body.requestId)
    if (!config.layerDecomposition || task.status !== 'completed') return task
    const { min, max } = splitLayerLimits.apimart
    if (!task.layerUrls || task.layerUrls.length < min || task.layerUrls.length > max) throw new LayerSplitError('API Mart 未返回完整图层。', 502)
    const layers = await cacheLayers(task.layerUrls, body.requestId, config.model)
    return { status: 'completed', ...layers }
  }
  async function splitInput(body: Json, provider: SplitProvider) {
    const { min, max } = splitLayerLimits[provider]
    if (typeof body.numLayers !== 'number' || !Number.isInteger(body.numLayers) || body.numLayers < min || body.numLayers > max) {
      throw new LayerSplitError(`请选择 ${min}–${max} 个图层。`)
    }
    // The client supplies a normalized PNG. No arbitrary local/remote URLs are fetched at submission.
    if (typeof body.imageUrl !== 'string' || !body.imageUrl.startsWith('data:image/png;base64,')) throw new LayerSplitError('请重新打开原图后再拆分。')
    const image = await inputPng(body.imageUrl, '原图')
    const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 2000) : ''
    const descriptions = body.layerDescriptions
    if (descriptions !== undefined && (!Array.isArray(descriptions) || descriptions.length !== body.numLayers ||
      descriptions.some(name => typeof name !== 'string' || !name.trim() || name.length > 200))) {
      throw new LayerSplitError(`请按背景到前景的顺序填写 ${min}–${max} 个图层描述，每层最多 200 字。`)
    }
    const ratio = body.aspectRatio ?? 'auto'
    if (ratio !== 'auto' && (typeof ratio !== 'string' || !nanoBanana3Model.ratios.some(value => value === ratio))) throw new LayerSplitError('不支持该分层比例。')
    return { imageUrl: image.url, numLayers: body.numLayers, caption, descriptions, ratio }
  }
  async function submit(body: Json) {
    const key = providerKey(body.apiKey)
    if (body.model !== nanoDecompositionModel) throw new LayerSplitError('请使用 Nano Banana 3 自动分层。')
    const { imageUrl, numLayers, caption, descriptions, ratio } = await splitInput(body, 'fal')
    const result = await queue('', key, {
      image_url: imageUrl, num_layers: numLayers, resolution: '2K', aspect_ratio: ratio,
      ...(caption && { prompt: caption }), ...(descriptions && { layers: descriptions }),
    }, nanoDecompositionModel)
    return { requestId: requestId(result.request_id) }
  }
  async function status(body: Json) {
    const result = await queue(`/requests/${requestId(body.requestId)}/status`, providerKey(body.apiKey), undefined, modelName(body.model))
    if (!['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'].includes(String(result.status))) throw new LayerSplitError('无法识别分层任务状态，请继续获取结果。', 502)
    return { status: result.status, queuePosition: result.queue_position }
  }
  async function result(body: Json) {
    const taskId = requestId(body.requestId)
    const model = modelName(body.model)
    const data = await queue(`/requests/${taskId}`, providerKey(body.apiKey), undefined, model)
    if (Array.isArray(data.has_nsfw_concepts) && data.has_nsfw_concepts.some(Boolean)) throw new LayerSplitError('分层结果未通过内容检查，请更换图片。', 422)
    const isDecomposition = model === nanoDecompositionModel
    const outputs = isDecomposition ? data.layers : model === 'sam3' ? data.masks : data.images
    if (isDecomposition && (!Array.isArray(outputs) || outputs.length < 3 || outputs.length > 6)) throw new LayerSplitError('Nano Banana 3 未返回有效的 3–6 个 PNG 图层。', 502)
    if (!Array.isArray(outputs) || (!isDecomposition && (outputs.length < (model ? 1 : 2) || outputs.length > (model ? 1 : 16)))) throw new LayerSplitError(model === 'sam3' ? '没有识别到该元素，请调整描述或标记。' : model ? '补全接口没有返回有效图片。' : '分层接口没有返回至少两个有效图层。', 502)
    return cacheLayers(outputs.map(item => record(item).url), taskId, model)
  }
  async function cacheLayers(urls: unknown[], taskId: string, model?: string) {
    const images: Array<{ imageUrl: string; width: number; height: number }> = []
    const directory = deps.cacheDir || path.resolve(process.cwd(), '.project-cache', assetSession, 'images')
    const digest = createHash('sha256').update(model ? `${model}:${taskId}` : taskId).digest('hex').slice(0, 24)
    const sources = urls.map(url => {
      if (typeof url !== 'string' || !URL.canParse(url)) throw new LayerSplitError('图层缺少下载地址。', 502)
      const parsed = new URL(url)
      const allowedHost = model === apiMartNanoBanana3Model.id || parsed.hostname === 'fal.media' || parsed.hostname.endsWith('.fal.media')
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !allowedHost) {
        throw new LayerSplitError('分层接口返回了不受支持的图层地址。', 502)
      }
      return url
    })
    await mkdir(directory, { recursive: true })
    for (const [index, url] of sources.entries()) {
      const response = await deps.fetchUpstream(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) })
      const buffer = await boundedBytes(response)
      const dimensions = pngDimensions(buffer)
      if (images[0] && (images[0].width !== dimensions.width || images[0].height !== dimensions.height)) throw new LayerSplitError('返回的图层尺寸不一致，无法对齐。', 502)
      const filename = `layer-${digest}-${index}.png`
      await writeFile(path.join(directory, filename), buffer)
      images.push({ imageUrl: `/api/projects/assets/${assetSession}/images/${filename}`, ...dimensions })
    }
    return { images }
  }
  return { submit, status, result, segmentSubmit, cutoutSubmit, editSubmit, martSubmit, martStatus }
}

export function layerSplitPlugin(deps: Dependencies): Plugin {
  const service = createLayerSplitService(deps)
  function configure(server: Pick<ViteDevServer, 'middlewares'>) {
    server.middlewares.use('/api/layers', async (req, res, next) => {
      const route = (req.url || '').split('?')[0]
      if (route === '/config' && req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store')
        deps.sendJson(res, 200, { configured: Boolean(process.env.FAL_KEY?.trim()) }); return
      }
      const operations = { '/submit': 'submit', '/status': 'status', '/result': 'result', '/segment-submit': 'segmentSubmit', '/cutout-submit': 'cutoutSubmit', '/edit-submit': 'editSubmit', '/apimart/submit': 'martSubmit', '/apimart/status': 'martStatus' } as const
      if (!Object.hasOwn(operations, route)) { next(); return }
      res.setHeader('Cache-Control', 'no-store')
      if (req.method !== 'POST') { deps.sendJson(res, 405, { error: '仅支持 POST 请求。' }); return }
      // Prevent cross-origin pages from spending a locally configured server key.
      try {
        const origin = req.headers.origin
        if (origin && new URL(origin).host !== req.headers.host) throw new LayerSplitError('请从本站打开图层拆分。', 403)
        if (route.endsWith('submit') && !deps.consumeGenerationQuota(req)) throw new LayerSplitError('请求过于频繁，请稍后重试。', 429)
        const body = record(JSON.parse(await deps.readBody(req)))
        const operation = operations[route as keyof typeof operations]
        deps.sendJson(res, 200, await service[operation](body))
      } catch (error) {
        const known = error instanceof LayerSplitError || error instanceof FalQueueError
        deps.sendJson(res, known ? error.statusCode : 500, {
          error: known ? error.message : '分层服务连接失败，请检查网络后继续获取结果。',
        })
      }
    })
  }
  return { name: 'layer-split', configureServer: configure, configurePreviewServer: configure }
}
