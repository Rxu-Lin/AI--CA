import { createLayerDocument, loadLayerImage, type LayerSplitJob, type LayerImage } from './layerDocument.ts'
import { falRequest } from './falClient.ts'
import { requestOpenAIImage } from './openAIClient.ts'
import { fillFrame, fillInstruction, type ApiMartAccess, type FillProvider, type FillSelection, type SplitProvider } from './layerFill.ts'
import { apiMartNanoBanana3Model, nanoBanana3Model, nanoDecompositionModel, nearestFalAspectRatio } from './falImageModels.ts'
import { layerCanvas } from './fineLayerDocument.ts'
import { alignDecomposedLayers } from './decompositionOrder.ts'

export async function layerRequest<T>(operation: string, values: object, signal?: AbortSignal): Promise<T> {
  return falRequest<T>(`/api/layers/${operation}`, values, 180_000, '分层请求失败，已有任务可继续获取结果', signal)
}
export async function prepareNanoLayerInput(imageUrl: string, width: number, height: number) {
  const aspectRatio = nearestFalAspectRatio(width, height, nanoBanana3Model.ratios)
  const frame = fillFrame(width, height, aspectRatio)
  if (frame.contentWidth === frame.width && frame.contentHeight === frame.height) return { imageUrl, aspectRatio }
  const canvas = layerCanvas(frame.width, frame.height)
  canvas.getContext('2d')!.drawImage(await loadLayerImage(imageUrl), frame.x, frame.y, frame.contentWidth, frame.contentHeight)
  return { imageUrl: canvas.toDataURL('image/png'), aspectRatio, frame }
}

export type LayerSplitInput = Pick<LayerSplitJob, 'width' | 'height' | 'numLayers' | 'caption' | 'layerDescriptions'> & {
  provider: SplitProvider
  imageUrl: string
}

export async function submitNanoLayerSplit(input: LayerSplitInput, access?: ApiMartAccess): Promise<LayerSplitJob> {
  const { width, height, numLayers, caption, layerDescriptions } = input
  const { imageUrl, aspectRatio, frame } = await prepareNanoLayerInput(input.imageUrl, width, height)
  const mart = input.provider === 'apimart'
  const model = mart ? apiMartNanoBanana3Model.id : nanoDecompositionModel
  const values = { model, imageUrl, aspectRatio, numLayers, caption, layerDescriptions }
  const receipt = mart
    ? await martLayerRequest<{ requestId: string }>('submit', access, { ...values, task: 'decomposition' })
    : await layerRequest<{ requestId: string }>('submit', values)
  if (!receipt.requestId) throw new Error('未收到分层任务编号，请先在服务商的任务记录中核对。')
  return { requestId: receipt.requestId, model, width, height, numLayers, caption, layerDescriptions, frame }
}

async function restoreDecomposedLayers(job: LayerSplitJob, images: LayerImage[], sourceImageUrl: string, signal?: AbortSignal) {
  const mart = job.model === apiMartNanoBanana3Model.id
  if (!mart && job.layerDescriptions && job.layerDescriptions.length !== images.length) throw new Error('模型返回的图层数量与所填描述不一致。')
  const frame = job.frame
  const ratio = frame ? frame.width / frame.height : job.width / job.height
  if (images.some(image => Math.abs((image.width / image.height) / ratio - 1) > 0.03)) {
    throw new Error('返回的图层比例与原图不符，无法准确还原图层位置。')
  }
  const restored: LayerImage[] = []
  for (const image of images) {
    signal?.throwIfAborted()
    if (!frame) { restored.push(image); continue }
    const scaleX = image.width / frame.width, scaleY = image.height / frame.height
    const width = Math.max(1, Math.round(frame.contentWidth * scaleX))
    const height = Math.max(1, Math.round(frame.contentHeight * scaleY))
    const canvas = layerCanvas(width, height)
    canvas.getContext('2d')!.drawImage(await loadLayerImage(image.imageUrl), frame.x * scaleX, frame.y * scaleY,
      frame.contentWidth * scaleX, frame.contentHeight * scaleY, 0, 0, width, height)
    restored.push({ imageUrl: await cacheLayerImage(canvas.toDataURL('image/png')), width, height })
  }
  // API Mart returns the opaque plate first and all foregrounds in stacking order.
  return mart ? restored : alignDecomposedLayers(sourceImageUrl, restored, signal)
}

export async function collectLayerSplit(job: LayerSplitJob, onProgress: (text: string) => void, signal?: AbortSignal, sourceImageUrl?: string, access?: ApiMartAccess) {
  const task = { requestId: job.requestId, model: job.model }
  const mart = job.model === apiMartNanoBanana3Model.id
  const deadline = Date.now() + 20 * 60_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    let images: LayerImage[] | undefined
    if (mart) {
      const result = await martLayerRequest<{ status: string; images?: LayerImage[]; error?: string }>(
        'status', access, { ...task, task: 'decomposition' }, signal)
      if (result.status === 'failed') throw new Error(result.error || 'API Mart 自动分层失败。')
      if (result.status === 'completed') {
        if (!result.images?.length) throw new Error('API Mart 未返回图层。')
        images = result.images
      } else {
        onProgress('API Mart 正在拆分图层…')
      }
    } else {
      const status = await layerRequest<{ status: string; queuePosition?: number }>('status', task, signal)
      if (status.status === 'COMPLETED') {
        onProgress('正在保存透明图层…')
        const result = await layerRequest<{ images: LayerImage[] }>('result', task, signal)
        if (job.model !== nanoDecompositionModel) return createLayerDocument(job, result.images)
        images = result.images
      } else {
        onProgress(status.status === 'IN_QUEUE' ? `排队中${typeof status.queuePosition === 'number' ? ` · 前方 ${status.queuePosition} 个任务` : ''}` : '正在拆分图层…')
      }
    }
    if (images) {
      if (!sourceImageUrl) throw new Error('未找到用于对齐的原图，请重新打开分层结果。')
      onProgress('正在对齐图层并还原原图尺寸…')
      const restored = await restoreDecomposedLayers(job, images, sourceImageUrl, signal)
      // API Mart treats layer names and count as a prompt. Do not mislabel a different grouping.
      const layerDescriptions = mart && job.layerDescriptions?.length !== restored.length ? ['背景'] : job.layerDescriptions
      return createLayerDocument({ ...job, layerDescriptions }, restored)
    }
    await new Promise(resolve => window.setTimeout(resolve, mart ? 3000 : 2500))
  }
  throw new Error('等待时间较长，任务编号已保留。点击“继续获取结果”即可查询，无需重新付费提交。')
}

type FineReceipt = { requestId?: string; imageUrl?: string }
type FillInput = { imageUrl: string; maskUrl: string; size: string; task: 'background' | 'layer'; prompt: string; background?: 'opaque' }
async function martLayerRequest<T>(op: 'submit' | 'status', access: ApiMartAccess | undefined, values: object, signal?: AbortSignal): Promise<T> {
  if (!access?.apiKey.trim() || !access.endpoint.trim()) throw new Error('请先在顶部 API 设置中配置 API Mart。')
  const timeout = AbortSignal.timeout(180_000)
  const response = await fetch('/api/layers/apimart/' + op, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...values, config: access }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || `API Mart 图层请求失败（${response.status}）。`)
  return data
}
export async function submitFineFill(choice: FillSelection, access: ApiMartAccess, input: FillInput, signal?: AbortSignal) {
  if (choice.provider === 'openai') {
    const imageUrl = await requestOpenAIImage({
      model: choice.model, prompt: fillInstruction(input.task, input.prompt, false), size: input.size, imageSize: '2K',
      referenceImageUrls: [input.imageUrl], maskUrl: input.maskUrl,
      background: input.task === 'layer' && !input.background ? 'transparent' : 'opaque',
    }, signal)
    return { imageUrl } satisfies FineReceipt
  }
  const values = { ...input, model: choice.model }
  const receipt = choice.provider === 'apimart'
    ? await martLayerRequest<FineReceipt>('submit', access, values, signal)
    : await layerRequest<FineReceipt>('edit-submit', values, signal)
  if (!receipt.imageUrl && !receipt.requestId) throw new Error('服务未返回补全结果或任务编号，请在服务商的请求记录中核对。')
  return receipt
}
export async function collectFineTask(job: { requestId: string; model: string; provider?: FillProvider }, onProgress: (text: string) => void, signal?: AbortSignal, access?: ApiMartAccess) {
  const deadline = Date.now() + 20 * 60_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    if (job.provider === 'openai') throw new Error('OpenAI 补全结果未保存，无法通过任务编号续查。')
    if (job.provider === 'apimart') {
      if (!access?.apiKey) throw new Error('请在顶部 API 设置中填写 API Mart Key 后继续获取。')
      const result = await martLayerRequest<{ status: string; imageUrl?: string; error?: string }>('status', access, { model: job.model, requestId: job.requestId }, signal)
      if (result.status === 'failed') throw new Error(result.error || 'API Mart 补全失败。')
      if (result.imageUrl) return { imageUrl: result.imageUrl }
      onProgress('正在补全图像…')
    } else {
      // Saved fal jobs from earlier projects have no provider field.
      const task = { requestId: job.requestId, model: job.model }
      const status = await layerRequest<{ status: string; queuePosition?: number }>('status', task, signal)
      if (status.status === 'COMPLETED') {
        onProgress('正在获取结果…')
        const result = await layerRequest<{ images: LayerImage[] }>('result', task, signal)
        if (result.images.length !== 1) throw new Error('没有收到有效的选区或补全图片。')
        return result.images[0]
      }
      const runningLabel = job.model === 'sam3' ? '正在识别元素…' : job.model === 'google/nano-banana-3/segment' ? '正在提取透明主体…' : '正在补全图像…'
      onProgress(status.status === 'IN_QUEUE' ? `排队中${typeof status.queuePosition === 'number' ? ` · 前方 ${status.queuePosition} 个任务` : ''}` : runningLabel)
    }
    await new Promise<void>((resolve, reject) => {
      const abort = () => { window.clearTimeout(timer); reject(signal?.reason) }
      const timer = window.setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, 2500)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }
  throw new Error('等待时间较长，任务编号已保存。可继续获取原任务结果，不会重复提交。')
}
export async function cacheLayerImage(imageUrl: string) {
  if (!imageUrl.startsWith('data:')) return imageUrl
  const response = await fetch('/api/images/cache', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl }) })
  const data = await response.json()
  if (!response.ok || !data.imageUrl) throw new Error(data.error || '图层素材保存失败。')
  return data.imageUrl as string
}
