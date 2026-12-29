import { falRequest } from './falClient.ts'

type Provider = 'apimart' | 'fal' | 'openai'
type Credentials = { apiKey: string; endpoint: string }
export type TaskReceipt = { mode: Provider; model: string; requestId?: string; edit?: boolean; mediaType?: 'video' }
export type TaskTracking = {
  signal: AbortSignal
  accepted: (id: string) => void
  resume?: TaskReceipt
}

class FinishedTaskError extends Error {}

function httpStatus(error: unknown) {
  return error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0
}

// A timeout during submission gives no assurance that the service rejected the job.
// Once a receipt exists even a credentials failure must keep the original task available.
export function taskMayBePending(error: unknown, receipt: TaskReceipt) {
  if (error instanceof FinishedTaskError) return false
  const status = httpStatus(error)
  if (receipt.requestId) return !(receipt.mode === 'fal' && status === 422)
  return ![400, 401, 402, 403, 404, 405, 413, 415, 422, 429].includes(status)
}

export function pendingTaskMessage(receipt: TaskReceipt) {
  const service = receipt.mode === 'apimart' ? 'API Mart' : receipt.mode === 'openai' ? 'OpenAI' : 'fal'
  return receipt.requestId
    ? service + ' 任务 ' + receipt.requestId + ' 尚未取回，继续查询不会重新提交。'
    : '提交状态待确认。请先在 ' + service + ' 核对任务或用量，避免重复扣费。'
}

async function pollGenerationTask(receipt: TaskReceipt, credentials?: Credentials, signal?: AbortSignal) {
  const { mode, requestId, model, edit } = receipt
  if (typeof requestId !== 'string' || !/^[\w-]{1,160}$/.test(requestId)) throw new Error('没有有效的任务编号。')
  if (mode === 'fal') {
    const task = { requestId, model, edit }
    const status = await falRequest<{ status: string }>('/api/fal/images/status', task, 70_000, '读取 fal 任务失败', signal)
    if (status.status === 'IN_QUEUE' || status.status === 'IN_PROGRESS') return
    if (status.status !== 'COMPLETED') throw new Error('fal 任务状态未知。')
    const result = await falRequest<{ imageUrl: string }>('/api/fal/images/result', task, 70_000, '取回 fal 结果失败', signal)
    if (!result.imageUrl) throw new Error('fal 未返回图片地址。')
    return result.imageUrl
  }
  if (mode !== 'apimart') throw new Error('当前服务不支持按任务编号查询。')
  if (!credentials?.apiKey?.trim() || !credentials.endpoint?.trim()) throw new Error('请在顶部设置 API Mart 密钥。')
  const video = receipt.mediaType === 'video'
  const config = { mode, ...(video ? { videoModel: model } : { model }), apiKey: credentials.apiKey, endpoint: credentials.endpoint }
  const timeout = AbortSignal.timeout(70_000)
  const response = await fetch(video ? '/api/videos/status' : '/api/images/status', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config, requestId }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(result?.error || '读取 API Mart 任务失败。'), { status: response.status })
  if (result?.status === 'pending') return
  if (result?.status === 'failed') throw new FinishedTaskError(result.error || 'API Mart 任务失败。')
  const url = video ? result?.videoUrl : result?.imageUrl
  if (result?.status !== 'completed' || typeof url !== 'string' || !url) throw new Error('API Mart 返回的任务信息不完整。')
  return url
}

// This function only reads existing jobs. Transient errors retry the query with a short backoff.
export async function waitForGenerationTask(receipt: TaskReceipt, credentials?: Credentials, signal?: AbortSignal, immediate = false) {
  const video = receipt.mediaType === 'video'
  const deadline = Date.now() + (video ? 15 : 20) * 60_000
  const interval = video ? (receipt.model === 'happywan-prime' ? 15_000 : 5000) : receipt.mode === 'fal' ? 2000 : 3000
  let delay = immediate ? 0 : video && interval === 5000 && receipt.model !== 'muse-video-ext' ? 3000 : interval
  let failures = 0
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    signal?.throwIfAborted()
    try {
      const url = await pollGenerationTask(receipt, credentials, signal)
      if (url) return url
      failures = 0
      delay = interval
    } catch (error) {
      const transient = error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError') ||
        [408, 429, 500, 502, 503, 504].includes(httpStatus(error))
      if (!transient || ++failures > 2) throw error
      delay = video ? interval : 1500 * failures
    }
  }
  throw new Error(video ? '等待视频生成超时。' : '等待图像生成超时。')
}
