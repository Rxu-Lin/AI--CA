import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import type { SeedanceEdit } from '../src/seedance.ts'

const run = promisify(execFile)
const load = createRequire(import.meta.url)

// Resolve lazily so an unsupported platform can still use the rest of the canvas.
export function executable(name: 'ffmpeg' | 'ffprobe') {
  const override = process.env[name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH']
  if (override && isAbsolute(override)) return override
  const binary = load(name === 'ffmpeg' ? '@seankit/ffmpeg' : '@seankit/ffprobe').path as string | null
  if (!binary) throw new Error(`未安装适用于本机的 ${name}，请重新安装项目依赖或配置 ${name.toUpperCase()}_PATH。`)
  return binary
}

// Accept only local MP4/MOV inputs prepared by the video service. Do not let
// uploaded files select a playlist demuxer, network protocol or external tracks.
function input(file: string) {
  if (!isAbsolute(file)) throw new Error('视频未缓存到本地。')
  return ['-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0', '-max_pixels', '9000000', '-threads', '1', '-i', file]
}

type Stream = {
  codec_type: string
  codec_name: string
  width: number
  height: number
  duration?: string
  avg_frame_rate: string
  tags?: { rotate?: string }
  side_data_list?: { rotation?: number }[]
}

export async function inspectSeedanceVideo(filePath: string) {
  const { stdout } = await run(executable('ffprobe'), [
    '-v', 'error', ...input(filePath),
    '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,duration:stream_tags=rotate:stream_side_data=rotation:format=duration',
    '-of', 'json',
  ], { windowsHide: true, timeout: 20_000, maxBuffer: 256 * 1024 })
    .catch(() => { throw new Error('无法读取视频，请确认文件完整且为 MP4 或 MOV。') })
  const info = JSON.parse(stdout) as { streams: Stream[]; format: { duration?: string } }
  const video = info.streams?.find(stream => stream.codec_type === 'video')
  if (!video) throw new Error('没有可编辑的视频画面。')
  const rotation = video.side_data_list?.find(item => item.rotation != null)?.rotation ?? Number(video.tags?.rotate ?? 0)
  const rotated = Math.abs(rotation % 180) === 90
  const width = rotated ? video.height : video.width
  const height = rotated ? video.width : video.height
  const duration = Number(video.duration) || Number(info.format?.duration)
  if (!Number.isFinite(duration) || duration <= 0 || !width || !height || width * height > 9_000_000 || Math.max(width, height) > 6000) {
    throw new Error('视频时长无效或分辨率过大，请使用不超过 4K 的视频。')
  }
  const [numerator, denominator] = video.avg_frame_rate.split('/').map(Number)
  const fps = Math.min(60, Math.max(1, numerator / denominator || 24))
  const audio = info.streams.find(stream => stream.codec_type === 'audio')
  return { width, height, duration, fps, codec: video.codec_name, audio: audio?.codec_name }
}

type Media = Awaited<ReturnType<typeof inspectSeedanceVideo>>

export function seedanceWindow(duration: number, edit: SeedanceEdit) {
  const { start, end, keepOutside } = edit
  if (duration < 4 || duration > (keepOutside ? 120 : 30)) {
    throw new Error(keepOutside ? '原视频长度需在 4～120 秒之间。' : '整片修改仅支持 4～30 秒原视频。')
  }
  // Browser metadata can include a partial frame of trailing audio.
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > duration + 0.05 ||
      end - start < 0.999999 || end - start > 30.000001) throw new Error('请在原片内选择 1～30 秒的修改范围。')
  const length = keepOutside ? Math.min(duration, 30, Math.max(4, end - start + 2)) : duration
  const clipStart = Math.min(duration - length, Math.max(0, (start + end - length) / 2))
  return { start, end: Math.min(duration, end), clipStart, clipEnd: clipStart + length, duration }
}

function dimensions(source: Media, pixels: number) {
  const scale = Math.sqrt(pixels / (source.width * source.height))
  const even = (v: number) => Math.max(2, Math.round(v * scale / 2) * 2)
  return { width: even(source.width), height: even(source.height) }
}

// Serialize encodes to avoid multiple simultaneous 4K jobs exhausting a small server.
let encoder = Promise.resolve()
function encode(args: string[], duration: number, outputPath: string, clip = false) {
  if (!isAbsolute(outputPath)) throw new Error('缺少视频输出目录。')
  const result = encoder.then(async () => {
    const ffmpeg = executable('ffmpeg')
    try {
      await run(ffmpeg, [
        '-nostdin', '-v', 'error', '-n', '-filter_threads', '1', '-filter_complex_threads', '1', ...args,
        '-t', String(duration), '-map_metadata', '-1', '-map_chapters', '-1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-threads', '2',
        // Bound lookahead and keep uploads under the canvas's 100 MB input / 200 MB project limits.
        '-crf', '18', '-tune', 'zerolatency', '-maxrate', `${clip ? 24000 : Math.min(40000, Math.floor(1450000 / duration))}k`, '-bufsize', '12M',
        '-movflags', '+faststart', '-f', 'mp4', outputPath,
      ], { windowsHide: true, timeout: 300_000, maxBuffer: 256 * 1024 })
    } catch (error) {
      if ((error as { killed?: boolean }).killed) throw new Error('视频处理超时，请缩短视频或降低分辨率。')
      throw new Error('视频处理失败，请检查文件是否可播放及服务器磁盘空间。', { cause: error })
    }
  })
  encoder = result.catch(() => {})
  return result
}

const aac = ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']

function transcode(source: Media, sourcePath: string, outputPath: string, pixels: number, start: number, duration: number) {
  const { width, height } = dimensions(source, pixels)
  const uploadFps = Math.max(24, Math.round(source.fps))
  return encode([
    '-ss', String(start), ...input(sourcePath),
    '-map', '0:v:0', '-map', '0:a:0?', ...aac,
    '-vf', `fps=${uploadFps},scale=${width}:${height},setsar=1,tpad=stop_mode=clone:stop=2`,
  ], duration, outputPath, true)
}

export async function createSeedancePreview(filePath: string, outputPath: string) {
  const source = await inspectSeedanceVideo(filePath)
  if (source.duration > 121) throw new Error('预览视频过长。')
  await transcode(source, filePath, outputPath, Math.min(1280 * 720, source.width * source.height), 0, source.duration)
}

export async function prepareSeedanceClip(sourcePath: string, clipPath: string, edit: SeedanceEdit) {
  const source = await inspectSeedanceVideo(sourcePath)
  const range = seedanceWindow(source.duration, edit)
  const ratio = source.width / source.height
  if (ratio < 0.4 || ratio > 2.5) throw new Error('视频宽高比需在 0.4～2.5 之间。')
  // Stay above APIMart's 409600-pixel minimum even after rounding to even sizes.
  const pixels = Math.min(1920 * 1080, Math.max(414000, source.width * source.height))
  await transcode(source, sourcePath, clipPath, pixels, range.clipStart, range.clipEnd - range.clipStart)
  return range
}

function audioMix(filters: string[], source: Media, generated: Media, edit: SeedanceEdit, ratio: number) {
  if (edit.keepAudio || !generated.audio) {
    if (!source.audio) return ['-an']
    return ['-map', '0:a:0', ...(source.audio === 'aac' ? ['-c:a', 'copy'] : aac)]
  }

  // Concatenate sample-accurate trims. Silence fills gaps in silent originals.
  const { start, end, duration, clipStart } = seedanceWindow(source.duration, edit)
  const parts: string[] = []
  const audio = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad'
  function section(track: string, from: number, to: number) {
    if (to <= from) return
    const label = `[a${parts.length}]`
    filters.push(`${track},atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS${label}`)
    parts.push(label)
  }
  const original = source.audio ? `[0:a:0]${audio}` : 'anullsrc=r=48000:cl=stereo'
  const replacement = `[1:a:0]${audio},atempo=${ratio}`
  if (edit.keepOutside) {
    section(original, 0, start)
    section(replacement, start - clipStart, end - clipStart)
    section(original, end, duration)
  } else {
    section(replacement, 0, duration)
  }
  filters.push(`${parts.join('')}concat=n=${parts.length}:v=0:a=1[aout]`)
  return ['-map', '[aout]', ...aac]
}

export async function finishSeedanceClip(sourcePath: string, generatedPath: string, outputPath: string, edit: SeedanceEdit) {
  const [source, generated] = await Promise.all([inspectSeedanceVideo(sourcePath), inspectSeedanceVideo(generatedPath)])
  const { start, end, clipStart, clipEnd, duration } = seedanceWindow(source.duration, edit)
  const length = clipEnd - clipStart
  if (Math.abs(generated.duration - length) > 1) throw new Error('生成片段与原片时间偏差超过 1 秒，无法准确拼接。')
  const ratio = generated.duration / length
  const { width, height } = dimensions(source, generated.width * generated.height)
  const format = `fps=${Math.max(23.976, source.fps)},scale=${width}:${height},setsar=1,format=yuv420p`
  const adjusted = `[1:v:0]settb=AVTB,setpts=(PTS-STARTPTS)/${ratio},${format},tpad=stop_mode=clone:stop=4`
  const filters: string[] = []
  if (edit.keepOutside) {
    // No branch of the model's output can affect a frame outside [start, end).
    filters.push(`[0:v:0]setpts=PTS-STARTPTS,${format}[base]`,
      `${adjusted},setpts=PTS+${clipStart}/TB[patch]`,
      `[base][patch]overlay=enable='gte(t,${start})*lt(t,${end})'[out]`)
  } else {
    filters.push(`${adjusted}[out]`)
  }
  const mapping = audioMix(filters, source, generated, edit, ratio)
  await encode([
    ...input(sourcePath), ...input(generatedPath), '-filter_complex', filters.join(';'),
    '-map', '[out]', ...mapping,
  ], duration, outputPath)
  return { duration, width, height }
}
