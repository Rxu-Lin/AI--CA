import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowRight, ImagePlus, Loader2, Pause, Play, Repeat, RotateCcw, Scissors, SkipBack, Volume2, VolumeX, X } from 'lucide-react'
import { cacheLayerImage } from './layerSplitClient'
import { seedancePreviewUrl, type SeedanceEditRequest } from './seedance'
import { adjustSelection, selectionAt, timelineClock } from './videoTimeline'
import './VideoEditStudio.css'

type Props = {
  sourceUrl: string
  resultUrl?: string
  initial?: SeedanceEditRequest
  onRun: (input: SeedanceEditRequest) => void
  onClose: () => void
}

type Range = ReturnType<typeof selectionAt>
type Grip = 'start' | 'end' | 'move'
type Drag = { part: Grip | 'seek'; range: Range; offset: number }

// Draw into a display-only canvas. This also works with media that disallows reading pixel data.
function Filmstrip({ url }: { url: string }) {
  const strip = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = strip.current!
    const context = canvas.getContext('2d')
    if (!context) return
    const video = document.createElement('video')
    const count = Math.max(5, Math.min(20, Math.round(canvas.clientWidth / 90)))
    canvas.width = count * 160
    canvas.height = 100
    video.playsInline = video.muted = true
    let index = 0, frame = 0, timeout = 0
    const release = () => {
      if (frame) video.cancelVideoFrameCallback(frame)
      window.clearTimeout(timeout)
      video.onloadeddata = video.onseeked = video.onerror = null
      video.removeAttribute('src')
      video.load()
    }
    function sample() { video.currentTime = (index + 0.5) * video.duration / count }
    video.onloadeddata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) sample()
      else release()
    }
    // Chromium can fire seeked before the decoder presents a frame.
    video.onseeked = () => {
      if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(draw)
      timeout = window.setTimeout(draw, frame ? 180 : 35)
    }
    const draw = () => {
      if (frame) video.cancelVideoFrameCallback(frame)
      window.clearTimeout(timeout)
      const w = video.videoWidth, h = video.videoHeight
      if (!w || !h) { release(); return }
      const sw = Math.min(w, h * 1.6), sh = Math.min(h, w / 1.6)
      context.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh, 160 * index, 0, 160, 100)
      if (++index < count) sample()
      else release()
    }
    video.onerror = release
    video.src = url
    return release
  }, [url])
  return <canvas ref={strip} aria-hidden="true" />
}

function TimeInput({ name, time, onCommit }: { name: string; time: number; onCommit: (value: number) => void }) {
  const [text, setText] = useState<string>()
  return <label>
    <span>{name}</span>
    <input type="number" aria-label={name + '（秒）'} inputMode="decimal" min={0} step={0.1}
      value={text ?? time.toFixed(1)} onFocus={event => event.target.select()}
      onChange={event => setText(event.target.value)}
      onBlur={() => {
        if (text) onCommit(Number(text))
        setText(undefined)
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') { event.stopPropagation(); setText(undefined) }
      }} />
    <span>秒</span>
  </label>
}

async function cacheReference(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw new Error('请选择不超过 20 MB 的 JPG、PNG 或 WebP 图片。')
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('无法读取参考图，请重新选择。'))
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = data
  await image.decode().catch(() => { throw new Error('无法解析参考图，请重新选择。') })
  const { naturalWidth: w, naturalHeight: h } = image
  if (Math.min(w, h) < 300 || Math.max(w, h) > 6000 || w / h < 0.4 || w / h > 2.5) {
    throw new Error('参考图边长应在 300–6000 像素之间，宽高比为 0.4–2.5。')
  }
  return cacheLayerImage(data).catch(() => { throw new Error('参考图缓存失败，请检查网络后重试。') })
}

export default function VideoEditStudio({ sourceUrl, resultUrl, initial, onRun, onClose }: Props) {
  const dialog = useRef<HTMLElement>(null)
  const source = useRef<HTMLVideoElement>(null)
  const result = useRef<HTMLVideoElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [sourcePreview, setSourcePreview] = useState(sourceUrl)
  const [resultPreview, setResultPreview] = useState(resultUrl)
  const [duration, setDuration] = useState(0)
  const [dimensions, setDimensions] = useState('')
  const [range, setRange] = useState<Range>({ start: 0, end: 0 })
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [muted, setMuted] = useState(false)
  const [compare, setCompare] = useState(false)
  const [hasResult, setHasResult] = useState(false)
  const [error, setError] = useState('')
  const [sourceError, setSourceError] = useState('')
  const [prompt, setPrompt] = useState(initial?.prompt || '')
  const [images, setImages] = useState(initial?.referenceImageUrls ?? [])
  const [uploading, setUploading] = useState(false)
  const [keepAudio, setKeepAudio] = useState(initial?.edit.keepAudio ?? true)
  const [keepOutside, setKeepOutside] = useState(initial?.edit.keepOutside ?? true)
  const [draft, setDraft] = useState(initial?.draft ?? false)
  const [resolution, setResolution] = useState<SeedanceEditRequest['resolution']>(
    initial && !initial.draft ? initial.resolution : '720p',
  )

  const player = compare ? result : source
  const rangeError = duration && (duration < 4 || duration > 120) ? '请使用 4 至 120 秒的原片。' : ''
  const issue = sourceError || rangeError || error
  const ready = duration > 0 && !issue && !uploading && prompt.trim().length > 0

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.focus({ preventScroll: true })
    return () => previous?.focus({ preventScroll: true })
  }, [])

  // timeupdate alone can lag the segment boundary by 250 ms during playback.
  useEffect(() => {
    const video = player.current
    if (!playing || !video) return
    let frame: number
    const tick = () => {
      if (loop && video.currentTime >= range.end && !video.seeking) video.currentTime = range.start
      setTime(Math.round(video.currentTime * 10) / 10)
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing, loop, range, player])

  function previewError(isResult: boolean) {
    const url = isResult ? resultPreview : sourcePreview
    const fallback = url && seedancePreviewUrl(url)
    if (fallback) {
      if (isResult) setResultPreview(fallback)
      else setSourcePreview(fallback)
    } else if (isResult) {
      setHasResult(false)
      setCompare(false)
      if (compare) setPlaying(false)
      setError('修改结果暂时无法预览。')
    } else {
      setSourceError('无法播放原片，请检查视频地址或转换为 H.264 编码的 MP4。')
    }
  }

  function readMetadata() {
    const video = source.current!
    if (!video.videoWidth || !video.videoHeight) { previewError(false); return }
    if (!Number.isFinite(video.duration) || !video.duration) { setSourceError('无法读取原片时长。'); return }
    const selection = selectionAt(video.duration, initial?.edit.start, initial?.edit.end)
    setSourceError('')
    setDuration(video.duration)
    setDimensions(video.videoWidth + ' × ' + video.videoHeight)
    setRange(selection)
    setTime(selection.start)
    video.currentTime = selection.start
    if (video.duration > 30) setKeepOutside(true)
  }

  // A cached movie can finish loading before the lazy editor is committed.
  // Read the current state too, since the metadata event will not fire again.
  const checkCachedVideo = useEffectEvent(() => {
    if (source.current?.error) previewError(false)
    else if (source.current && source.current.readyState >= 1) readMetadata()
    if (result.current?.error) previewError(true)
    else if (result.current && result.current.readyState >= 1) {
      if (result.current.videoWidth) setHasResult(true)
      else previewError(true)
    }
  })
  useEffect(() => { checkCachedVideo() }, [])

  function seek(value: number) {
    const video = player.current
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.min(video.duration, Math.max(0, value))
    setTime(video.currentTime)
  }

  function play(video: HTMLVideoElement) {
    video.play().catch(reason => {
      if (reason.name !== 'AbortError') setError('无法播放该视频，请尝试其他编码格式。')
    })
  }

  function togglePlay() {
    const video = player.current
    if (!video || !duration) return
    if (!video.paused) { video.pause(); return }
    if (loop && (video.currentTime < range.start || video.currentTime >= range.end)) seek(range.start)
    play(video)
  }

  function switchView(showResult: boolean) {
    const next = (showResult ? result : source).current
    if (showResult === compare || !next || !Number.isFinite(next.duration)) return
    player.current?.pause()
    next.currentTime = Math.min(time, next.duration)
    setCompare(showResult)
    if (playing) play(next)
  }

  function select(next: Range, edge: Grip = 'start') {
    player.current?.pause()
    setRange(next)
    seek(edge === 'end' ? next.end : next.start)
  }

  function commitTime(part: 'start' | 'end', value: number) {
    const length = range.end - range.start
    const nextLength = part === 'start' ? range.end - value : value - range.start
    // Numeric input can jump to an entirely different point in a long movie.
    select(nextLength < 1 || nextLength > 30
      ? adjustSelection(range, 'move', part === 'start' ? value : value - length, duration)
      : adjustSelection(range, part, value, duration), part)
  }

  function scrub(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !track.current || !duration) return
    const { left, width } = track.current.getBoundingClientRect()
    const position = (event.clientX - left) / width * duration
    const { part, range: atStart, offset } = drag.current
    if (part === 'seek') { seek(position); return }
    const value = position - offset
    const snap = event.shiftKey ? value : Math.round(value)
    select(adjustSelection(atStart, part, value >= duration - 0.1 ? duration : snap, duration), part)
  }

  function keydown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') onClose()
    if (event.key === 'Tab') {
      const items = [...dialog.current!.querySelectorAll<HTMLElement>('button:enabled,input:enabled,textarea,[tabindex="0"]')]
        .filter(item => item.getClientRects().length)
      if (event.shiftKey && (document.activeElement === items[0] || document.activeElement === dialog.current)) {
        event.preventDefault()
        items.at(-1)?.focus()
      } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
        event.preventDefault()
        items[0]?.focus()
      }
    }
    if ((event.target as HTMLElement).closest('input, textarea, button')) return
    if (event.key === ' ') { event.preventDefault(); togglePlay() }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const grip = (event.target as HTMLElement).dataset.grip as Grip | undefined
      const step = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : 0.1)
      if (grip) select(adjustSelection(range, grip, (grip === 'end' ? range.end : range.start) + step, duration), grip)
      else seek(time + step)
    }
  }

  async function addImages(files: File[]) {
    if (uploading || !files.length) return
    if (files.length + images.length > 30) { setError('最多支持 30 张参考图。'); return }
    setError('')
    setUploading(true)
    try {
      for (const file of files) {
        if (!dialog.current) return
        const url = await cacheReference(file)
        setImages(current => [...current, url])
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '参考图读取失败。')
    } finally { setUploading(false) }
  }

  function run() {
    if (!ready) return
    player.current?.pause()
    onRun({
      prompt: prompt.trim(), referenceImageUrls: images, draft, resolution: draft ? '480p' : resolution,
      edit: { sourceUrl, ...range, keepAudio, keepOutside },
    })
  }

  const pct = (value: number) => (duration ? Math.min(100, 100 * value / duration) : 0) + '%'
  const segment = (range.end - range.start).toFixed(1)
  const playbackProps = {
    muted, playsInline: true, preload: 'metadata',
    onPlay: () => setPlaying(true),
    onPause: (event: React.SyntheticEvent<HTMLVideoElement>) => {
      if (event.currentTarget === player.current) { setPlaying(false); setTime(event.currentTarget.currentTime) }
    },
    onEnded: () => { if (loop) { seek(range.start); play(player.current!) } },
    onClick: togglePlay,
  }

  return <div className="video-edit-backdrop" onPointerDown={event => event.stopPropagation()}
    onDrop={event => { event.preventDefault(); event.stopPropagation(); void addImages([...event.dataTransfer.files]) }}
    onDragOver={event => event.preventDefault()}
    onPaste={event => {
      event.stopPropagation()
      if (event.clipboardData.files.length) { event.preventDefault(); void addImages([...event.clipboardData.files]) }
    }}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-label="片段修改" tabIndex={-1} className="video-edit-studio" onKeyDown={keydown}>
      <header className="ve-head">
        <Scissors size={20} /><strong>片段修改</strong><span>Seedance 2.5</span>
        <button type="button" aria-label="关闭片段修改" onClick={onClose}><X size={19} /></button>
      </header>

      <div className="ve-body">
        <div className="ve-workspace">
          <div className="ve-stage">
            <video {...playbackProps} ref={source} src={sourcePreview} hidden={compare} aria-label="原片预览"
              onLoadedMetadata={readMetadata} onError={() => previewError(false)} />
            {resultUrl && <video {...playbackProps} ref={result} src={resultPreview} hidden={!compare} aria-label="修改结果预览"
              onLoadedMetadata={event => event.currentTarget.videoWidth ? setHasResult(true) : previewError(true)}
              onError={() => previewError(true)} />}
            {(!duration || sourceError) && <div className="ve-empty">{sourceError || (sourcePreview === sourceUrl ? '正在读取原片…' : '正在转换视频预览…')}</div>}
            {resultUrl && <div className="ve-choices ve-view" aria-label="修改前后对比">
              <button type="button" aria-pressed={!compare} onClick={() => switchView(false)}>原片</button>
              <button type="button" aria-pressed={compare} disabled={!hasResult} onClick={() => switchView(true)}>修改结果</button>
            </div>}
          </div>

          <div className="ve-editor">
            <div className="ve-controls">
              <div className="ve-counter">{timelineClock(time)} <span>/ {timelineClock(duration)}</span></div>
              <div className="ve-playback">
                <button type="button" aria-label="回到选区起点" title="回到选区起点" disabled={!duration}
                  onClick={() => seek(range.start)}><SkipBack size={16} /></button>
                <button type="button" className="ve-play" aria-label={playing ? '暂停' : '播放'} disabled={!duration}
                  onClick={togglePlay}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
                <button type="button" aria-label="循环播放选区" title="循环播放选区" disabled={!duration} aria-pressed={loop}
                  onClick={() => {
                    if (!loop) { seek(range.start); play(player.current!) }
                    setLoop(!loop)
                  }}><Repeat size={16} /></button>
              </div>
              <div className="ve-info">
                <span>{dimensions}</span>
                <button type="button" aria-label={muted ? '取消静音' : '静音'} onClick={() => setMuted(!muted)}>
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              </div>
            </div>
            <div className="ve-ticks" aria-hidden="true">
              {[0, 1, 2, 3, 4].map(n => <span key={n}>{timelineClock(duration * n / 4)}</span>)}
            </div>
            <div className="ve-track" ref={track}
              onPointerDown={event => {
                if (!duration || event.button !== 0 || drag.current) return
                event.preventDefault()
                const part = (event.target as HTMLElement).dataset.grip as Grip | undefined
                const bounds = event.currentTarget.getBoundingClientRect()
                const position = (event.clientX - bounds.left) * duration / bounds.width
                drag.current = { part: part ?? 'seek', range, offset: part ? position - (part === 'end' ? range.end : range.start) : 0 }
                player.current?.pause()
                event.currentTarget.setPointerCapture(event.pointerId)
                if (!part) scrub(event)
              }}
              onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) scrub(event) }}
              onLostPointerCapture={() => { drag.current = null }}>
              {duration > 0 && <Filmstrip url={sourcePreview} />}
              <div className="ve-dim" style={{ right: pct(duration - range.start) }} />
              <div className="ve-dim" style={{ left: pct(range.end) }} />
              <div className="ve-window" style={{ left: pct(range.start), right: pct(duration - range.end) }}>
                <div className="ve-move" data-grip="move" title="拖动选区" />
                {(['start', 'end'] as const).map(part => <div key={part} className="ve-handle" data-grip={part}
                  role="slider" aria-label={part === 'start' ? '调整选区起点' : '调整选区终点'} tabIndex={0}
                  aria-valuenow={range[part]} aria-valuemin={part === 'start' ? Math.max(0, range.end - 30) : range.start + 1}
                  aria-valuemax={part === 'start' ? range.end - 1 : Math.min(duration, range.start + 30)} />)}
              </div>
              <div className="ve-headline" style={{ left: pct(time) }} tabIndex={0} role="slider" aria-label="播放位置"
                aria-valuemin={0} aria-valuenow={Math.min(time, duration)} aria-valuemax={duration} />
            </div>
            <div className="ve-caption"><span>拖动两端选择片段 · 按住 Shift 微调</span>
              <button type="button" disabled={!duration} onClick={() => select(selectionAt(duration))}><RotateCcw size={13} />重置选区</button>
            </div>
          </div>
        </div>

        <aside className="ve-settings">
          <section>
            <div className="ve-label"><strong>修改时间段</strong><span>已选 {segment} 秒</span></div>
            <div className="ve-times">
              <TimeInput name="开始时间" time={range.start} onCommit={value => commitTime('start', value)} />
              <ArrowRight size={15} />
              <TimeInput name="结束时间" time={range.end} onCommit={value => commitTime('end', value)} />
            </div>
            <p>可选 1–30 秒。编辑时会一并参考前后画面。</p>
          </section>
          <section>
            <label className="ve-label" htmlFor="ve-prompt"><strong>修改提示词</strong></label>
            <textarea id="ve-prompt" value={prompt} rows={5} onChange={event => setPrompt(event.target.value)}
              placeholder="将产品替换为 @图片1 中的礼盒，保持原有运镜和光影。" />
            <div className="ve-label"><strong>参考图</strong><span>可选 · {images.length} / 30</span></div>
            <input ref={upload} type="file" hidden multiple accept="image/jpeg,image/png,image/webp"
              onChange={event => { void addImages([...(event.target.files ?? [])]); event.target.value = '' }} />
            <div className="ve-images">
              {images.map((url, index) => <div key={url + index} className="ve-image">
                <img src={url} alt={'参考图 ' + (index + 1)} />
                <span>@图片{index + 1}</span>
                <button type="button" aria-label={'移除参考图 ' + (index + 1)} onClick={() => setImages(images.filter((_, i) => i !== index))}><X size={12} /></button>
              </div>)}
              {images.length < 30 && <button type="button" className="ve-add" disabled={uploading}
                onClick={() => upload.current?.click()} aria-label="上传参考图">
                {uploading ? <Loader2 size={17} className="spin" /> : <ImagePlus size={17} />}
                {!images.length && <span>{uploading ? '正在缓存参考图…' : '上传或拖入图片'}</span>}
              </button>}
            </div>
          </section>
          <section>
            <div className="ve-switch"><span>保留原音频</span>
              <button type="button" role="switch" aria-label="保留原音频" aria-checked={keepAudio} onClick={() => setKeepAudio(!keepAudio)} /></div>
            <div className="ve-switch"><span>保留其他片段</span>
              <button type="button" role="switch" aria-label="保留其他片段" aria-checked={keepOutside} disabled={duration > 30} onClick={() => setKeepOutside(!keepOutside)} /></div>
            <p>{duration > 30 ? '原片超过 30 秒，仅替换选区。' : keepOutside ? '选区外沿用原片画面。' : '整条视频将交给模型编辑，选区外画面也可能变化。'}</p>
          </section>
          <section>
            <div className="ve-switch"><strong>样片模式</strong>
              <button type="button" role="switch" aria-label="样片模式" aria-checked={draft} onClick={() => setDraft(!draft)} /></div>
            <div className="ve-choices" aria-label="清晰度">
              {(['480p', '720p', '1080p', '4k'] as const).map(option => <button type="button" key={option}
                disabled={draft} aria-pressed={option === (draft ? '480p' : resolution)}
                onClick={() => setResolution(option)}>{option === '4k' ? '4K' : option}</button>)}
            </div>
            {draft && <p>先生成 480p 样片，再从画布转高清。两次任务分别计费。</p>}
          </section>
        </aside>
      </div>

      <footer className="ve-foot">
        <div aria-live="polite">
          {issue ? <span role="alert">{issue}
            {issue === error && <button type="button" className="ve-dismiss" aria-label="关闭错误提示" onClick={() => setError('')}><X size={14} /></button>}
          </span> : <span>{initial ? '生成新版本，保留原片' : '生成后自动连接到原片右侧'}</span>}
          <small>API Mart 按最多 30 秒输出及参考视频预扣，完成后按实际用量结算。</small>
        </div>
        <button type="button" className="ve-cancel" onClick={onClose}>取消</button>
        <button type="button" className="ve-run" onClick={run} aria-label="运行片段修改" disabled={!ready}>Run</button>
      </footer>
    </section>
  </div>
}
