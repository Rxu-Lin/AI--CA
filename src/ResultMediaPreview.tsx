import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Columns2, TextQuote, X } from 'lucide-react'
import VersionPrompt from './VersionPrompt'
import ResultComparison from './ResultComparison'
import { seedancePreviewUrl } from './seedance'
import type { NodeResultVersions, ResultVersion } from './resultVersions'

export type ResultMedia = {
  nodeId: string
  type: 'image' | 'video'
  url: string
  initialRatio: number
  compare?: boolean
  playback?: Pick<HTMLVideoElement, 'currentTime' | 'paused' | 'muted' | 'volume' | 'playbackRate'>
}

type Props = {
  media: ResultMedia
  versions?: NodeResultVersions
  modelLabel: (item: ResultVersion) => string
  onViewVersion: (index: number) => void
  onDismiss: () => void
}

export default function ResultMediaPreview({ media, versions, modelLabel, onViewVersion, onDismiss }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [measured, setMeasured] = useState<{ url: string; ratio: number }>()
  const [failedUrl, setFailedUrl] = useState<string>()
  const ratio = measured?.url === media.url ? measured.ratio : media.initialRatio
  const multiple = versions && versions.items.length > 1
  const [compare, setCompare] = useState(!!media.compare)
  const [showPrompt, setShowPrompt] = useState(false)
  const comparing = multiple && compare
  const current = versions?.items[versions.viewedIndex]
  const label = media.type === 'video' ? '视频' : '图片'

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function fallbackVideo(video: HTMLVideoElement) {
    const preview = seedancePreviewUrl(media.url)
    if (preview && video.getAttribute('src') !== preview) video.src = preview
    else setFailedUrl(media.url)
  }

  function fitMedia(width: number, height: number) {
    if (width > 0 && height > 0) setMeasured({ url: media.url, ratio: width / height })
  }

  function showComparison(active: boolean) {
    if (active) dialogRef.current?.querySelector('video')?.pause()
    dialogRef.current?.focus({ preventScroll: true })
    setCompare(active)
  }

  function changeVersion(index: number) {
    if (!versions?.items[index]) return
    // At either end the clicked arrow becomes disabled and would drop keyboard focus.
    if (index === 0 || index === versions.items.length - 1) dialogRef.current?.focus({ preventScroll: true })
    setFailedUrl(undefined)
    onViewVersion(index)
  }

  return (
    <dialog
      ref={dialogRef}
      className={`result-media-preview${comparing ? ' comparing' : ''}`}
      aria-label={comparing ? `${label}版本对比` : `${label}预览`}
      style={{ '--media-ratio': ratio } as CSSProperties}
      onCancel={(event) => { event.preventDefault(); onDismiss() }}
      onClick={(event) => { if (event.target === event.currentTarget) onDismiss() }}
      onKeyDown={event => {
        if (!multiple || comparing || event.target instanceof HTMLVideoElement || event.target instanceof HTMLTextAreaElement || event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          event.stopPropagation()
          changeVersion(versions.viewedIndex + (event.key === 'ArrowLeft' ? -1 : 1))
        }
      }}
    >
      {comparing ? (
        <ResultComparison versions={versions} modelLabel={modelLabel} onSingle={() => showComparison(false)} onDismiss={onDismiss} />
      ) : (<>
        <div className="result-preview-toolbar">
          {multiple && <button type="button" className="result-preview-compare" aria-label="对比生成版本"
            title="对比生成版本" onClick={() => showComparison(true)}>
            <Columns2 size={16} />对比
          </button>}
          <button className="result-preview-close" type="button" title="关闭预览（Esc）" aria-label="关闭预览" onClick={onDismiss}>
            <X size={18} />
          </button>
          {versions && current && (
            <nav className="result-preview-versions" aria-label={multiple ? '切换生成版本' : '生成版本'}>
              {multiple && <button type="button" aria-label="上一版本" title="上一版本（←）" disabled={versions.viewedIndex === 0}
                onClick={() => changeVersion(versions.viewedIndex - 1)}><ChevronLeft size={17} /></button>}
              <span className="result-preview-info" aria-live="polite" aria-atomic="true">
                {multiple && <span>版本 {versions.viewedIndex + 1}/{versions.items.length}</span>}
                <span className="version-model" title={modelLabel(current)}>{modelLabel(current)}</span>
              </span>
              {multiple && <button type="button" aria-label="下一版本" title="下一版本（→）" disabled={versions.viewedIndex === versions.items.length - 1}
                onClick={() => changeVersion(versions.viewedIndex + 1)}><ChevronRight size={17} /></button>}
              <button type="button" aria-label="查看版本提示词" title="查看版本提示词"
                aria-expanded={showPrompt} onClick={() => setShowPrompt(open => !open)}><TextQuote size={16} /></button>
            </nav>
          )}
          {showPrompt && versions && current && (
            <VersionPrompt key={versions.viewedIndex} version={current} number={versions.viewedIndex + 1} />
          )}
        </div>
        {failedUrl === media.url ? (
          <p className="result-preview-error" role="alert">{label}加载失败，请关闭后重试。</p>
        ) : media.type === 'video' ? (
          <video
            key={media.url}
            src={media.url}
            controls
            playsInline
            preload="metadata"
            aria-label="生成视频"
            autoPlay={media.playback?.paused === false}
            muted={media.playback?.muted}
            onLoadedMetadata={({ currentTarget: video }) => {
              if (!video.videoWidth) return fallbackVideo(video)
              fitMedia(video.videoWidth, video.videoHeight)
              if (media.playback) {
                video.volume = media.playback.volume
                video.playbackRate = media.playback.playbackRate
                if (media.playback.currentTime > 0) video.currentTime = media.playback.currentTime
              }
            }}
            onResize={({ currentTarget: video }) => fitMedia(video.videoWidth, video.videoHeight)}
            onError={({ currentTarget }) => fallbackVideo(currentTarget)}
          />
        ) : (
          <img
            key={media.url}
            src={media.url}
            alt="生成图片"
            draggable={false}
            onLoad={({ currentTarget: image }) => fitMedia(image.naturalWidth, image.naturalHeight)}
            onError={() => setFailedUrl(media.url)}
          />
        )}
      </>)}
    </dialog>
  )
}
