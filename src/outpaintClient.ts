import { FalHttpError, falRequest } from './falClient.ts'
import type { OutpaintJob, PixelSize } from './outpaint.ts'

type Config = { mode: string; model: string; size: string; apiKey: string; endpoint: string; imageSize?: string }
type Receipt = { requestId?: string; imageUrl?: string }
type Status = { status: string; imageUrl?: string; error?: string }
export class FinishedOutpaintError extends Error {}

async function apiMart<T>(op: 'submit' | 'status', config: Config, data: object, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/outpaint/apimart/' + op, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config, ...data }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(op === 'submit' ? 150_000 : 65_000)]),
  })
  const result = await response.json().catch(() => null)
  if (op === 'status' && [404, 410].includes(response.status)) throw new FinishedOutpaintError(result?.error || '服务商已清理此任务。')
  if (!response.ok || !result) throw new Error(result?.error || 'API Mart 扩图服务暂时无法连接（' + response.status + '）。')
  return result
}

export async function submitOutpaint(config: Config, prompt: string, workSize: PixelSize,
  inputs: { referenceImageUrl: string; maskUrl: string }, signal: AbortSignal): Promise<Receipt> {
  const size = { width: workSize.width, height: workSize.height }
  const receipt: Receipt = config.mode === 'fal'
    ? await falRequest('/api/fal/images/submit', { prompt, model: config.model, size: config.size, imageSize: config.imageSize,
        workSize: size, referenceImageUrls: [inputs.referenceImageUrl], maskUrl: inputs.maskUrl }, 150_000, '提交 fal 扩图失败', signal)
    : await apiMart('submit', config, { prompt, workSize: size, ...inputs }, signal)
  if (!receipt.requestId && !receipt.imageUrl) throw new Error('服务未返回扩图任务编号，请先在服务商的请求记录中核对。')
  return receipt
}

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function collectOutpaint(job: OutpaintJob, config: Config, signal: AbortSignal) {
  const deadline = Date.now() + 20 * 60_000, task = { model: job.model, requestId: job.requestId }
  let failures = 0
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    try {
      if (job.provider === 'apimart') {
        const result = await apiMart<Status>('status', config, task, signal)
        if (result.status === 'failed') throw new FinishedOutpaintError(result.error || '扩图失败。')
        if (result.imageUrl) return result.imageUrl
      } else {
        const result = await falRequest<Status>('/api/fal/images/status', task, 70_000, '读取 fal 任务失败', signal)
        if (result.status === 'COMPLETED') {
          const output = await falRequest<{ imageUrl: string }>('/api/fal/images/result', task, 70_000, '读取 fal 结果失败', signal)
          return output.imageUrl
        }
      }
      failures = 0
    } catch (error) {
      if (error instanceof FinishedOutpaintError || signal.aborted) throw error
      if (error instanceof FalHttpError && [404, 410, 422].includes(error.status)) throw new FinishedOutpaintError(error.message)
      if (++failures >= 3) throw error
    }
    await pause(failures ? 2000 * failures : 2500, signal)
  }
  throw new Error('等待扩图超时。')
}
