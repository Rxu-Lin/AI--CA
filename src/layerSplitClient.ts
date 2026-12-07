import { createLayerDocument, type LayerSplitJob, type LayerImage } from './layerDocument.ts'
import { falRequest } from './falClient.ts'
import type { ApiMartAccess, FillProvider, FillSelection } from './layerFill.ts'

export async function layerRequest<T>(operation: string, values: object, signal?: AbortSignal): Promise<T> {
  return falRequest<T>(`/api/layers/${operation}`, values, 180_000, '分层请求失败，已有任务可继续获取结果', signal)
}
export async function collectLayerSplit(job: LayerSplitJob, onProgress: (text: string) => void, signal?: AbortSignal) {
  const deadline = Date.now() + 20 * 60_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    const status = await layerRequest<{ status: string; queuePosition?: number }>('status', { requestId: job.requestId }, signal)
    if (status.status === 'COMPLETED') {
      onProgress('正在保存透明图层…')
      const result = await layerRequest<{ images: LayerImage[] }>('result', { requestId: job.requestId }, signal)
      return createLayerDocument(job, result.images)
    }
    onProgress(status.status === 'IN_QUEUE' ? `排队中${typeof status.queuePosition === 'number' ? ` · 前方 ${status.queuePosition} 个任务` : ''}` : '正在拆分图层…')
    await new Promise(resolve => window.setTimeout(resolve, 2500))
  }
  throw new Error('等待时间较长，任务编号已保留。点击“继续获取结果”即可查询，无需重新付费提交。')
}

type FineReceipt = { requestId?: string; imageUrl?: string }
type FillInput = { imageUrl: string; maskUrl: string; size: string; task: 'background' | 'layer'; prompt: string }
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
      onProgress(status.status === 'IN_QUEUE' ? `排队中${typeof status.queuePosition === 'number' ? ` · 前方 ${status.queuePosition} 个任务` : ''}` : job.model === 'sam3' ? '正在识别元素…' : '正在补全图像…')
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
