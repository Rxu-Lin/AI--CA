import { createLayerDocument, loadLayerImage, type LayerSplitJob, type LayerImage } from './layerDocument.ts'
import { falRequest } from './falClient.ts'
import { fillFrame, type ApiMartAccess, type FillProvider, type FillSelection } from './layerFill.ts'
import { nanoBanana3Model, nanoDecompositionModel, nearestFalAspectRatio } from './falImageModels.ts'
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

async function restoreDecomposedLayers(job: LayerSplitJob, images: LayerImage[], sourceImageUrl: string, signal?: AbortSignal) {
  if (job.layerDescriptions && job.layerDescriptions.length !== images.length) throw new Error('模型返回的图层数量与所填描述不一致。')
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
  return alignDecomposedLayers(sourceImageUrl, restored, signal)
}

export async function collectLayerSplit(job: LayerSplitJob, onProgress: (text: string) => void, signal?: AbortSignal, sourceImageUrl?: string) {
  const task = { requestId: job.requestId, model: job.model }
  const deadline = Date.now() + 20 * 60_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    const status = await layerRequest<{ status: string; queuePosition?: number }>('status', task, signal)
    if (status.status === 'COMPLETED') {
      onProgress('正在保存透明图层…')
      const result = await layerRequest<{ images: LayerImage[] }>('result', task, signal)
      if (job.model !== nanoDecompositionModel) return createLayerDocument(job, result.images)
      if (!sourceImageUrl) throw new Error('未找到用于对齐的原图，请重新打开分层结果。')
      onProgress('正在对齐图层并还原原图尺寸…')
      return createLayerDocument(job, await restoreDecomposedLayers(job, result.images, sourceImageUrl, signal))
    }
    onProgress(status.status === 'IN_QUEUE' ? `排队中${typeof status.queuePosition === 'number' ? ` · 前方 ${status.queuePosition} 个任务` : ''}` : '正在拆分图层…')
    await new Promise(resolve => window.setTimeout(resolve, 2500))
  }
  throw new Error('等待时间较长，任务编号已保留。点击“继续获取结果”即可查询，无需重新付费提交。')
}

type FineReceipt = { requestId?: string; imageUrl?: string }
type FillInput = { imageUrl: string; maskUrl: string; size: string; task: 'background' | 'layer'; prompt: string; background?: 'opaque' }
async function martFillRequest<T>(op: 'submit' | 'status', access: ApiMartAccess, values: object, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(op === 'submit' ? 180_000 : 70_000)
  const response = await fetch('/api/layers/apimart/' + op, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...values, config: access }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.error || `API Mart 补全请求失败（${response.status}）。`)
  return data
}
export async function submitFineFill(choice: FillSelection, access: ApiMartAccess, input: FillInput, signal?: AbortSignal) {
  const values = { ...input, model: choice.model }
  const receipt = choice.provider === 'apimart'
    ? await martFillRequest<FineReceipt>('submit', access, values, signal)
    : await layerRequest<FineReceipt>('edit-submit', values, signal)
  if (!receipt.imageUrl && !receipt.requestId) throw new Error('服务未返回补全结果或任务编号，请在服务商的请求记录中核对。')
  return receipt
}
export async function collectFineTask(job: { requestId: string; model: string; provider?: FillProvider }, onProgress: (text: string) => void, signal?: AbortSignal, access?: ApiMartAccess) {
  const deadline = Date.now() + 20 * 60_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    if (job.provider === 'apimart') {
      if (!access?.apiKey) throw new Error('请在顶部 API 设置中填写 API Mart Key 后继续获取。')
      const result = await martFillRequest<{ status: string; imageUrl?: string; error?: string }>('status', access, { model: job.model, requestId: job.requestId }, signal)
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
