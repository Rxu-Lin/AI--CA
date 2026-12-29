import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Columns2, Minus, Pause, Play, Plus, RotateCcw, X } from 'lucide-react'
import { seedancePreviewUrl } from './seedance'
import UnifiedRange from './UnifiedRange'
import type { NodeResultVersions, ResultVersion } from './resultVersions'
import { fitView, initialComparison, linkComparisonPlayers, maxZoom, panView, selectComparison, zoomView, type ComparisonView } from './versionComparison'
import './ResultComparison.css'

type Props = {
  versions: NodeResultVersions
  modelLabel: (item: ResultVersion) => string
  onSingle: () => void
  onDismiss: () => void
}

type Drag = { id: number; start: ComparisonView; x: number; y: number; width: number; height: number }

export default function ResultComparison({ versions, modelLabel, onSingle, onDismiss }: Props) {
  const [pair, setPair] = useState(() => initialComparison(versions))
  const [view, setView] = useState(fitView)
  const drag = useRef<Drag | null>(null)
  const players = useRef<(HTMLVideoElement | null)[]>([])
  const video = versions.items[0].type === 'video'
  const zoom = (factor: number) => setView(current => zoomView(current, factor))
  const reset = () => setView(fitView)
  const options = versions.items.map((item, index) => (
    <option key={index} value={index}>版本 {index + 1}{index === versions.outputIndex ? ' · 当前输出' : ''} · {modelLabel(item)}</option>
  )).reverse()

  return <section className="result-comparison" onKeyDown={event => {
    if (event.altKey || event.metaKey || event.ctrlKey || !(event.target instanceof Element) || event.target.closest('select, input')) return
    switch (event.key) {
      case '+': case '=': zoom(1.25); break
      case '-': zoom(0.8); break
      case '0': reset(); break
      case 'ArrowLeft': setView(v => panView(v, 0.1 / v.scale, 0)); break
      case 'ArrowRight': setView(v => panView(v, -0.1 / v.scale, 0)); break
      case 'ArrowUp': setView(v => panView(v, 0, 0.1 / v.scale)); break
      case 'ArrowDown': setView(v => panView(v, 0, -0.1 / v.scale)); break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
  }}>
    <header>
      <h2><Columns2 size={17} />版本对比</h2>
      <div className="comparison-zoom" role="group" aria-label="同步缩放">
        <button type="button" aria-label="同步缩小" title="同步缩小（−）" disabled={view.scale <= 1} onClick={() => zoom(.8)}><Minus size={16} /></button>
        <span>{Math.round(100 * view.scale)}%</span>
        <button type="button" aria-label="同步放大" title="同步放大（+）" disabled={view.scale >= maxZoom} onClick={() => zoom(1.25)}><Plus size={16} /></button>
        <button type="button" aria-label="重置对比视图" title="重置视图（0）" onClick={reset}><RotateCcw size={15} /></button>
      </div>
      <div className="comparison-exit">
        <button type="button" onClick={onSingle} title={`单独预览版本 ${versions.viewedIndex + 1}`}>返回预览</button>
        <button type="button" onClick={onDismiss} aria-label="关闭预览" title="关闭预览（Esc）"><X size={18} /></button>
      </div>
    </header>
    <div className="comparison-pair">
      {pair.map((index, side) => {
        const name = side === 0 ? 'A' : 'B'
        const version = versions.items[index]
        return <div key={name} className="comparison-panel">
          <label><b>{name}</b>
            <select aria-label={name + ' 侧版本'} value={index}
              onChange={event => setPair(selectComparison(pair, side, Number(event.target.value)))}>
              {options}
            </select>
          </label>
          <div className={`comparison-stage${view.scale > 1 ? ' zoomed' : ''}`}
            onWheel={event => {
              if (event.ctrlKey || event.metaKey || !event.deltaY) return
              const rect = event.currentTarget.querySelector('img, video')?.getBoundingClientRect()
              if (!rect?.width || !rect.height) return
              const x = (event.clientX - rect.left) / rect.width
              const y = (event.clientY - rect.top) / rect.height
              const point = x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : undefined
              const amount = event.deltaMode ? 50 * Math.sign(event.deltaY) : event.deltaY
              setView(v => zoomView(v, Math.exp(-Math.max(-150, Math.min(150, amount)) * .0025), point))
            }}
            onDoubleClick={() => view.scale > 1 ? reset() : zoom(2)}
            onPointerDown={event => {
              if (view.scale === 1 || event.button !== 0 || !event.isPrimary) return
              const rect = event.currentTarget.querySelector('img, video')?.getBoundingClientRect()
              if (!rect?.width || !rect.height) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { id: event.pointerId, start: view, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height }
            }}
            onPointerMove={event => {
              const d = drag.current
              if (!d || d.id !== event.pointerId || !event.currentTarget.hasPointerCapture(d.id)) return
              setView(panView(d.start, (event.clientX - d.x) / d.width, (event.clientY - d.y) / d.height))
            }}
            onLostPointerCapture={() => { drag.current = null }}>
            <ComparisonMedia key={index} version={version} name={name + ' · 版本 ' + (index + 1)} view={view}
              player={element => { players.current[side] = element }} />
          </div>
        </div>
      })}
    </div>
    {video ? <LinkedPlayers key={pair.join('-')} players={players} /> :
      <p>滚轮同步缩放，拖动查看细节，双击放大或复位</p>}
  </section>
}

function ComparisonMedia({ version, name, view, player }: {
  version: ResultVersion; name: string; view: ComparisonView; player: (element: HTMLVideoElement | null) => void
}) {
  const [size, measure] = useState<{ width: number; height: number }>()
  const [failed, setFailed] = useState(false)
  if (failed) return <span role="alert">{name} 加载失败，请切换版本或重新打开。</span>
  const { x, y, scale } = view
  const style: CSSProperties = {
    width: size ? `min(100cqw, ${100 * size.width / size.height}cqh)` : '100%',
    transform: `translate(${(0.5 - x) * scale * 100}%, ${(0.5 - y) * scale * 100}%) scale(${scale})`,
  }
  return <>
    {!size && <span role="status">加载中…</span>}
    {version.type === 'image'
      ? <img style={style} src={version.url} alt={name} draggable={false} onError={() => setFailed(true)}
          onLoad={({ currentTarget: img }) => measure({ width: img.naturalWidth, height: img.naturalHeight })} />
      : <video style={style} src={version.url} ref={player} muted playsInline preload="metadata" aria-label={name}
          onLoadedMetadata={({ currentTarget: v }) => {
            if (v.videoWidth && v.videoHeight) measure({ width: v.videoWidth, height: v.videoHeight })
            else setFailed(true)
          }}
          onError={({ currentTarget: v }) => {
            const fallback = seedancePreviewUrl(version.url)
            if (fallback && v.getAttribute('src') !== fallback) v.src = fallback
            else setFailed(true)
          }} />}
    {size && <small>{size.width} × {size.height}</small>}
  </>
}

/** Use a single muted timeline and stop at the end of the shorter clip. */
function LinkedPlayers({ players }: { players: RefObject<(HTMLVideoElement | null)[]> }) {
  const [playing, setPlaying] = useState(false)
  const [duration, setDuration] = useState(0)
  const [time, setTime] = useState(0)
  const [error, setError] = useState(false)
  const attempt = useRef(0)

  useEffect(() => {
    const [a, b] = players.current
    if (!a || !b) return
    const cancelPending = () => { attempt.current++ }
    const unlink = linkComparisonPlayers(a, b, {
      duration: setDuration,
      time: setTime,
      stopped: () => { cancelPending(); setPlaying(false) },
    })
    return () => {
      cancelPending()
      unlink()
    }
  }, [players])

  function seek(seconds: number) {
    for (const video of players.current) if (video) video.currentTime = seconds
    setTime(seconds)
  }

  function toggle() {
    const request = ++attempt.current
    if (playing) {
      players.current.forEach(video => video?.pause())
      setPlaying(false)
      return
    }
    if (time >= duration - 0.05 || players.current.some(video => video?.ended)) seek(0)
    setError(false)
    setPlaying(true)
    const both = players.current.slice()
    void Promise.all(both.map(video => video?.play())).catch(() => {
      if (attempt.current !== request) return
      both.forEach(video => video?.pause())
      setPlaying(false)
      setError(true)
    })
  }

  return <div className="comparison-transport">
    <button type="button" disabled={!duration} onClick={toggle} aria-label={playing ? '同步暂停' : '同步播放'}>
      {playing ? <Pause size={16} /> : <Play size={16} />}
    </button>
    <UnifiedRange aria-label="同步定位两段视频" min={0} max={duration} value={Math.min(duration, time)} step={.01} disabled={!duration} onValueChange={seek} />
    <span>{time.toFixed(1)} / {duration.toFixed(1)} 秒</span>
    <small>{error ? '播放失败，请重试' : '静音同步至较短片段结束'}</small>
  </div>
}
