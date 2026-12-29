import type { GenerationRecipe } from './resultVersions.ts'

export type SeedanceEdit = {
  sourceUrl: string
  start: number
  end: number
  keepAudio: boolean
  keepOutside: boolean
}

export type SeedanceResolution = '480p' | '720p' | '1080p' | '4k'
export type SeedanceEditRequest = {
  edit: SeedanceEdit
  prompt: string
  referenceImageUrls: string[]
  draft: boolean
  resolution: SeedanceResolution
}

// Stored on the version itself. Never persist credentials or a request body.
export type SeedanceJob = {
  recipe?: GenerationRecipe
  clientRequestId: string
  taskId?: string
  draftTaskId?: string
  createdAt: string
  draft: boolean
  resolution: SeedanceResolution
  prompt: string
  size: string
  duration: number
  edit?: SeedanceEdit
  referenceImageUrls?: string[]
}

export type SeedanceInputs = { prompt: string; referenceImageUrls?: string[]; referenceVideoUrls?: string[] }
type Config = { apiKey: string; endpoint: string }
type Submission = { taskId: string; edit?: SeedanceEdit; createdAt?: string }
type Result = { status: 'processing' | 'completed' | 'failed'; videoUrl?: string; error?: string; duration?: number }

export function seedancePreviewUrl(url: string) {
  if (url.startsWith('/api/projects/assets/') && url.includes('/videos/')) {
    return '/api/seedance/preview?url=' + encodeURIComponent(url)
  }
}

export function draftNotice(createdAt: string, now = Date.now()) {
  const left = Date.parse(createdAt) + 72 * 3600000 - now
  if (!Number.isFinite(left) || left <= 0) return '样片可能已过期，能否转高清以 API Mart 返回为准。'
  return '建议在 ' + Math.ceil(left / 3600000) + ' 小时内转高清（按 3 天有效期估算）。'
}

export function seedanceLabel(job: SeedanceJob) {
  const resolution = job.resolution === '4k' ? '4K' : job.resolution
  return job.draft ? '样片 ' + resolution : job.draftTaskId ? '成片 ' + resolution : job.edit ? '修改 ' + resolution : resolution
}

export class SeedanceRejected extends Error {}

function pause(signal: AbortSignal, ms: number) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort() { clearTimeout(timer); reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
  })
}

async function post<T>(path: 'submit' | 'status', body: object, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/seedance/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(240000)]),
  })
  const data = await response.json().catch(() => null) as {error?: string} | null
  if (!response.ok || !data) {
    const message = data?.error || '视频服务暂时无法连接（' + response.status + '）'
    if (path === 'submit' && response.status >= 400 && response.status < 500 && response.status !== 408) {
      throw new SeedanceRejected(message)
    }
    throw new Error(message)
  }
  return data as T
}

// Only the original click submits a paid job. Even a lost submit response is
// recovered via a read-only lookup, never by replaying the generation request.
export async function runSeedance(
  config: Config, initial: SeedanceJob, inputs: SeedanceInputs | undefined, signal: AbortSignal,
  onAccepted: (job: SeedanceJob) => void, onProgress: (text: string) => void,
) {
  let job = initial
  if (!config.apiKey.trim()) throw new Error('请在顶部 API 设置中填写 API Mart 密钥。')
  const { clientRequestId, draftTaskId, draft, edit, resolution, size, duration } = job
  const access = { mode: 'apimart', endpoint: config.endpoint, apiKey: config.apiKey, videoModel: 'seedance-2.5', videoResolution: resolution }
  if (!job.taskId) {
    let accepted: Submission | undefined
    if (inputs) {
      onProgress(edit && !draftTaskId ? '正在准备视频片段…' : '正在提交任务…')
      try {
        accepted = await post<Submission>('submit', {
          clientRequestId, edit, config: { ...access, ...(!draftTaskId && !edit && { size, videoDuration: duration }) },
          ...(draftTaskId ? { draftTaskId } : { ...inputs, draft }),
        }, signal)
      } catch (error) {
        if (signal.aborted) throw error
        if (error instanceof SeedanceRejected) {
          if (draftTaskId && resolution === '4k' && /\b4k\b|2160p/i.test(error.message)) {
            throw new SeedanceRejected('4K 成片未提交成功。可从同一样片改选 1080p。' + error.message)
          }
          throw error
        }
        onProgress('连接中断，正在找回原任务…')
        await pause(signal, 1800)
      }
    }
    if (!accepted?.taskId) {
      accepted = await post<Submission>('status', { config: access, clientRequestId }, signal)
    }
    if (!accepted.taskId) throw new Error('暂未取得任务编号，请先到 API Mart 核对提交记录。')
    job = { ...job, taskId: accepted.taskId, edit: accepted.edit ?? edit, createdAt: accepted.createdAt || job.createdAt }
    onAccepted(job)
  }
  let failures = 0
  let lastProgress = ''
  for (;;) {
    signal.throwIfAborted()
    const progress = failures ? '正在重新连接…' : '正在生成' + (draft ? '样片' : draftTaskId ? '高清成片' : edit ? '修改片段' : '视频') + '…'
    if (lastProgress !== progress) onProgress(progress)
    lastProgress = progress
    let result: Result
    try {
      result = await post<Result>('status', { config: access, taskId: job.taskId, edit: job.edit, draft }, signal)
      failures = 0
    } catch (error) {
      if (signal.aborted || ++failures >= 4) throw error
      await pause(signal, 2000 * failures)
      continue
    }
    if (result.status === 'failed') throw new SeedanceRejected(result.error || '视频任务失败')
    if (result.status === 'completed' && result.videoUrl) return { job, url: result.videoUrl, duration: result.duration }
    if (result.status !== 'processing') throw new Error('未能获取视频结果，请继续查询。')
    await pause(signal, 5000)
  }
}
