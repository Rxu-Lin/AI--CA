import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SeedanceEdit } from '../src/seedance.ts'
import { createSeedancePreview, finishSeedanceClip, inspectSeedanceVideo, prepareSeedanceClip, seedanceWindow } from './seedanceMedia.ts'

type Config = {
  mode: string
  endpoint: string
  apiKey: string
  size?: string
  videoModel?: string
  videoResolution?: string
  videoDuration?: number
}
type RequestBody = {
  config: Config
  prompt?: string
  referenceImageUrls?: string[]
  referenceVideoUrls?: string[]
  draft?: boolean
  edit?: SeedanceEdit
  draftTaskId?: string
  taskId?: string
  clientRequestId?: string
}
type Receipt = { taskId: string; createdAt: string; edit?: SeedanceEdit }
type Dependencies = {
  videoDir: string
  videoBaseUrl: string
  receiptDir: string
  localPath: (url: string) => string | null
  fetchUpstream: (url: string, init?: RequestInit) => Promise<Response>
  aspectRatioFromSize: (size: string) => string
  uploadImages: (config: Config, images: string[]) => Promise<string[]>
  uploadVideos: (config: Config, videos: string[]) => Promise<string[]>
  submit: (config: Config, payload: Record<string, unknown>) => Promise<string | undefined>
  query: (config: Config, taskId: string) => Promise<{ status?: string; videoUrl?: string; error?: string }>
}

function reject(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode })
}
function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[\w-]{1,180}$/.test(id)
}
function hash(...data: unknown[]) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex')
}
async function exists(file: string) {
  try { return (await stat(file)).isFile() }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return false
  }
}

function validateEdit(edit?: SeedanceEdit) {
  if (edit === undefined) return
  if (!edit || typeof edit.sourceUrl !== 'string' || !edit.sourceUrl ||
    !Number.isFinite(edit.start) || !Number.isFinite(edit.end) || edit.start < 0 ||
    edit.end <= edit.start || edit.end - edit.start > 30.001 ||
    typeof edit.keepAudio !== 'boolean' || typeof edit.keepOutside !== 'boolean') {
    reject('片段修改要求有效的原视频、起止时间和保留选项，选区最长 30 秒。')
  }
  const { sourceUrl, start, end, keepAudio, keepOutside } = edit
  return { sourceUrl, start, end, keepAudio, keepOutside }
}

function references(urls: string[] = [], count: number) {
  if (!Array.isArray(urls) || urls.length > count || urls.some(url =>
    typeof url !== 'string' || !/^(https?:\/\/|asset:\/\/|data:(?:image|video)\/|\/api\/projects\/assets\/)/i.test(url))) {
    reject('参考素材地址或数量无效。')
  }
  return urls
}

function editPrompt(prompt: string, images: number, clip: { start: number; end: number; clipStart: number }) {
  const from = Number((clip.start - clip.clipStart).toFixed(3))
  const to = Number((clip.end - clip.clipStart).toFixed(3))
  const refs = Array.from({ length: images }, (_, index) => '@图片' + (index + 1))
  return [
    '编辑 @视频1，仅修改第 ' + from + ' 秒至第 ' + to + ' 秒内的内容。',
    refs.length ? '参考素材按以下顺序编号：' + refs.join('、') + '。' : '',
    prompt,
    '保留其他时间段和未指定修改的内容，确保修改起止处画面、运动、光线和声音自然衔接。',
  ].filter(Boolean).join('\n')
}

// Byte ranges let the timeline scrub through a cached movie without loading it into server memory.
export async function serveVideoFile(req: IncomingMessage, res: ServerResponse, file: string) {
  const { size } = await stat(file)
  res.setHeader('Content-Type', file.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4')
  res.setHeader('Cache-Control', 'private, max-age=3600')
  res.setHeader('Accept-Ranges', 'bytes')
  let start = 0, end = size - 1
  const range = req.headers.range
  if (range) {
    const parts = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (parts) {
      start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]))
      if (parts[1] && parts[2]) end = Math.min(end, Number(parts[2]))
    }
    if (!parts || start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
      return
    }
    res.statusCode = 206
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.setHeader('Content-Length', end - start + 1)
  if (!size || req.method === 'HEAD') { res.end(); return }
  await pipeline(createReadStream(file, { start, end }), res).catch(error => {
    if (!res.destroyed) throw error
  })
}

export function createSeedanceService(deps: Dependencies) {
  const { videoDir, videoBaseUrl, receiptDir } = deps
  const inFlight = new Map<string, Promise<unknown>>()

  function once<T>(key: string, action: () => Promise<T>) {
    const current = inFlight.get(key) as Promise<T> | undefined
    if (current) return current
    const promise = action().finally(() => inFlight.delete(key))
    inFlight.set(key, promise)
    return promise
  }

  async function localVideo(url: string) {
    const file = url.startsWith('/api/projects/assets/') && deps.localPath(url)
    if (!file || !/\.(?:mov|mp4|m4v)$/i.test(file)) reject('请使用项目中的 MP4 或 MOV 视频。')
    if (!await exists(file)) reject('原视频已失效，请重新导入视频或打开保存的项目包。', 404)
    if (path.relative(file, await realpath(file)) !== '') reject('视频文件路径无效。')
    return file
  }

  // Never pass a URL to FFmpeg. Validate every redirect through the same upstream policy.
  async function download(url: string, file: string) {
    const signal = AbortSignal.timeout(180_000)
    for (let hop = 0; hop <= 4; hop++) {
      if (!/^https?:\/\//i.test(url)) reject('视频下载链接无效，请重新上传原视频。')
      const response = await deps.fetchUpstream(url, { signal, redirect: 'manual' })
      const destination = response.headers.get('location')
      if (destination && response.status >= 300 && response.status < 400) {
        await response.body?.cancel()
        url = new URL(destination, url).href
        continue
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel()
        reject('下载视频失败（' + response.status + '），请检查素材链接或稍后重试。', 502)
      }
      let bytes = 0
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, next) {
          bytes += chunk.length
          next(bytes > 200 * 1024 * 1024 ? new Error('视频超过项目单个文件 200 MB 上限。') : null, chunk)
        },
      })
      await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(file, { flags: 'wx' }))
      return
    }
    reject('视频下载重定向次数过多。', 502)
  }

  async function temporary<T>(action: (file: string) => Promise<T>) {
    await mkdir(videoDir, { recursive: true })
    const file = path.join(videoDir, 'temp-' + randomUUID() + '.mp4')
    try { return await action(file) }
    finally { await unlink(file).catch(() => {}) }
  }

  async function ensureSource(edit: SeedanceEdit) {
    if (edit.sourceUrl.startsWith('/api/projects/assets/')) return localVideo(edit.sourceUrl)
    const name = 'source-' + randomUUID() + '.mp4'
    const file = path.join(videoDir, name)
    await temporary(async temp => {
      // Older JSON projects can still embed their videos as data URLs.
      const embedded = /^data:video\/(?:mp4|quicktime);base64,/i.exec(edit.sourceUrl)
      if (embedded) {
        await writeFile(temp, Buffer.from(edit.sourceUrl.slice(embedded[0].length), 'base64'), { flag: 'wx' })
      } else {
        await download(edit.sourceUrl, temp)
      }
      await inspectSeedanceVideo(temp)
      await rename(temp, file)
    })
    edit.sourceUrl = videoBaseUrl + name
    return file
  }

  async function buildPayload(body: RequestBody, edit?: SeedanceEdit): Promise<Record<string, unknown>> {
    const { config, draft, draftTaskId } = body
    if (draftTaskId !== undefined) {
      if (!validId(draftTaskId) || draft) reject('请提供有效的样片任务编号，不能同时创建样片。')
      const resolution = config.videoResolution ?? '1080p'
      if (!['1080p', '4k'].includes(resolution)) reject('正式片请选择 1080p 或 4K。')
      if (edit) {
        const source = await ensureSource(edit)
        seedanceWindow((await inspectSeedanceVideo(source)).duration, edit)
      }
      // Sending even an unchanged inherited field causes API Mart to reject the final.
      return { model: 'seedance-2.5', draft_task_id: draftTaskId, resolution }
    }
    if (typeof body.prompt !== 'string' || !body.prompt.trim()) reject('请填写视频提示词。')
    const resolution = draft ? '480p' : config.videoResolution ?? '720p'
    if (!['480p', '720p', '1080p', '4k'].includes(resolution)) reject('Seedance 2.5 清晰度无效。')
    const prompt = body.prompt.trim()
    const images = references(body.referenceImageUrls, 30)
    const payload: Record<string, unknown> = {
      model: 'seedance-2.5', prompt, resolution, generate_audio: true,
      ...(draft ? { draft: true } : {}),
    }
    if (edit) {
      const source = await ensureSource(edit)
      await temporary(async file => {
        const clip = await prepareSeedanceClip(source, file, edit)
        payload.prompt = editPrompt(prompt, images.length, clip)
        payload.video_urls = await deps.uploadVideos(config, [videoBaseUrl + path.basename(file)])
      })
      payload.omni_reference_task_type = 'edit'
      payload.duration = -1
      payload.size = 'adaptive'
    } else {
      const videos = references(body.referenceVideoUrls, 10)
      const size = deps.aspectRatioFromSize(config.size ?? '1:1')
      const duration = config.videoDuration ?? 5
      if (!['16:9', '4:3', '1:1', '3:4', '9:16'].includes(size)) reject('当前视频比例不可用。')
      if (!Number.isInteger(duration) || duration < 4 || duration > 30) reject('Seedance 2.5 时长应为 4–30 秒。')
      payload.duration = duration
      payload.size = size
      if (videos.length) payload.video_urls = await deps.uploadVideos(config, videos)
    }
    if (images.length) payload.image_urls = await deps.uploadImages(config, images)
    return payload
  }

  async function submit(body: RequestBody, owner: string, recovery: boolean) {
    if (body.clientRequestId !== undefined && !validId(body.clientRequestId)) reject('请求标识无效。')
    if (recovery && !body.clientRequestId) reject('缺少任务编号。')
    const key = hash(owner, body.clientRequestId ?? randomUUID())
    return once('submit:' + key, async (): Promise<Receipt> => {
      const file = path.join(receiptDir, key + '.json')
      if (await exists(file)) {
        const receipt: Receipt = JSON.parse(await readFile(file, 'utf8'))
        if (receipt.taskId) return receipt
        reject('提交状态不确定，请先在 API Mart 确认任务，避免重复扣费。', 409)
      }
      if (recovery) reject('没有找到本次请求的提交记录，请先在 API Mart 确认任务。', 404)
      const edit = validateEdit(body.edit)
      const payload = await buildPayload(body, edit).catch(async error => {
        // Preparation failed before any billable submission, so no recovery lookup is needed.
        if (edit && edit.sourceUrl !== body.edit?.sourceUrl) {
          await unlink(path.join(videoDir, path.basename(edit.sourceUrl))).catch(() => {})
        }
        if (error?.statusCode >= 400 && error.statusCode < 500) throw error
        reject('提交前准备失败，尚未生成视频。' + (error?.message ?? ''), 422)
      })
      // Reserve before the only billable request. A dropped connection must never trigger another POST.
      await mkdir(receiptDir, { recursive: true })
      const createdAt = new Date().toISOString()
      await writeFile(file, JSON.stringify({ createdAt }), { flag: 'wx', mode: 0o600 })
      const taskId = await deps.submit(body.config, payload)
      if (!validId(taskId)) reject('API Mart 没有返回任务编号，请先核对已提交的任务。', 502)
      const receipt = { taskId, createdAt, edit }
      const temp = file + '.' + randomUUID()
      try {
        await writeFile(temp, JSON.stringify(receipt), { mode: 0o600 })
        await rename(temp, file)
      } catch {
        // Even on a full disk, return the ID already allocated upstream to the browser.
        await unlink(temp).catch(() => {})
      }
      return receipt
    })
  }

  async function status(body: RequestBody, owner: string, taskId: string) {
    const edit = validateEdit(body.edit)
    const key = hash(owner, taskId, edit)
    return once('status:' + key, async () => {
      const name = 'seedance-' + key + '.mp4'
      const file = path.join(videoDir, name)
      const videoUrl = videoBaseUrl + name
      if (await exists(file)) {
        return { status: 'completed', videoUrl, duration: (await inspectSeedanceVideo(file)).duration }
      }
      const result = await deps.query(body.config, taskId)
      if (['failed', 'failure', 'cancelled', 'canceled', 'expired'].includes(result.status ?? '')) {
        return { status: 'failed', error: result.error || '视频任务失败或已取消。' }
      }
      if (!result.status && !result.videoUrl) reject(result.error || 'API Mart 暂未返回任务状态。', 502)
      if (result.status && !['completed', 'success', 'succeeded'].includes(result.status)) return { status: 'processing' }
      const generatedUrl = result.videoUrl
      if (!generatedUrl) return { status: 'failed', error: '任务完成但没有返回视频地址。' }
      const source = edit && await localVideo(edit.sourceUrl)
      const duration = await temporary(async generated => {
        await download(generatedUrl, generated)
        if (source && edit) {
          return temporary(async output => {
            const info = await finishSeedanceClip(source, generated, output, edit)
            await rename(output, file)
            return info.duration
          })
        }
        const info = await inspectSeedanceVideo(generated)
        await rename(generated, file)
        return info.duration
      })
      return { status: 'completed', videoUrl, duration }
    })
  }

  async function request(op: 'submit' | 'status', body: RequestBody) {
    const config = body?.config
    if (config?.mode !== 'apimart' || typeof config.apiKey !== 'string' || !config.apiKey.trim()
      || typeof config.endpoint !== 'string' || !config.endpoint.trim()) reject('请在顶部 API 设置中配置 API Mart。')
    if (config.videoModel && config.videoModel !== 'seedance-2.5') reject('该操作仅支持 Seedance 2.5。')
    const owner = hash(config.apiKey.trim(), config.endpoint.trim())
    if (op === 'submit' || !body.taskId) return submit(body, owner, op === 'status')
    if (!validId(body.taskId)) reject('任务编号无效。')
    return status(body, owner, body.taskId)
  }

  async function previewKey(source: string) {
    const { size, mtimeMs } = await stat(source)
    return hash(source, size, mtimeMs)
  }

  async function removePreview(url: string) {
    const key = await previewKey(await localVideo(url))
    await inFlight.get('preview:' + key)
    await unlink(path.join(receiptDir, key + '.mp4')).catch(() => {})
  }

  async function preview(url: string) {
    const source = await localVideo(url)
    const key = await previewKey(source)
    return once('preview:' + key, async () => {
      const output = path.join(receiptDir, key + '.mp4')
      if (!await exists(output)) {
        await mkdir(receiptDir, { recursive: true })
        await temporary(async temp => {
          await createSeedancePreview(source, temp)
          await rename(temp, output)
        })
      }
      return output
    })
  }

  return { request, preview, removePreview }
}
