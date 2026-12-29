import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowRight, Columns2, FilePlus2, Trash2, Video } from 'lucide-react'
import { seedanceLabel, seedancePreviewUrl } from './seedance'
import GenerationSelect from './GenerationSelect'
import type { NodeResultVersions, ResultVersion } from './resultVersions'
import { positionVersionMenu } from './versionMenuPlacement'

function VideoThumbnail({ url, duration }: { url: string; duration?: number }) {
  const frame = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [seconds, setSeconds] = useState(duration)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: element.closest('.node-model-menu'),
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const rounded = seconds && Number.isFinite(seconds) ? Math.round(seconds) : 0
  return (
    <span className="version-thumbnail video" ref={frame}>
      <Video size={15} aria-hidden="true" />
      {visible && <video
        src={url} onError={({ currentTarget }) => {
          const fallback = seedancePreviewUrl(url)
          if (fallback && currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback
        }} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1}
        onLoadedMetadata={({ currentTarget: video }) => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            setSeconds(video.duration)
            video.currentTime = Math.min(0.05, video.duration / 2)
          }
        }}
      />}
      {rounded > 0 && <small>{Math.floor(rounded / 60)}:{String(rounded % 60).padStart(2, '0')}</small>}
    </span>
  )
}

type Props = {
  versions: NodeResultVersions
  modelLabel: (item: ResultVersion) => string
  disabled: boolean
  onView: (index: number) => void
  onCopy: (index: number) => void
  onReuse?: (index: number) => void
  onCompare?: (event: MouseEvent<HTMLButtonElement>) => void
  onDelete?: (index: number) => void
  onUse: () => void
}

export default function ResultVersionPicker({ versions, modelLabel, disabled, onView, onCopy, onReuse, onCompare, onDelete, onUse }: Props) {
  const { items, outputIndex, viewedIndex } = versions
  const options = useMemo(() => items.map((item, index) => ({
    value: String(index),
    label: `版本 ${index + 1}/${items.length}`,
    content: <>
      {item.type === 'video'
        ? <VideoThumbnail key={item.url} url={item.url} duration={item.videoDurationSeconds} />
        : <img className="version-thumbnail" src={item.url} alt="" loading="lazy" draggable={false} />}
      <span className="version-details">
        <strong>版本 {index + 1}{item.seedance && ' · ' + seedanceLabel(item.seedance)}</strong>
        {index === outputIndex && <span className="version-output-label">当前输出</span>}
        <span className="version-model" title={modelLabel(item)}>{modelLabel(item)}</span>
        {item.createdAt && <small>{item.createdAt}</small>}
      </span>
    </>,
  })).reverse(), [items, outputIndex, modelLabel])

  return (
    <div className="node-version-controls nodrag nopan nowheel" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
      <GenerationSelect label="查看生成版本" menuLabel="生成版本" value={String(viewedIndex)}
        options={options} disabled={disabled} onChange={value => onView(Number(value))} menuRef={positionVersionMenu}
        optionActions={[...(onReuse ? [{
          key: 'reuse',
          icon: <FilePlus2 size={15} aria-hidden="true" />,
          label: (value: string) => `按此版参数新建（版本 ${Number(value) + 1}）`,
          onActivate: (value: string) => onReuse(Number(value)),
        }] : []), {
          key: 'delete',
          disabled: !onDelete,
          icon: <Trash2 size={14} aria-hidden="true" />,
          label: value => `删除版本 ${Number(value) + 1}`,
          onActivate: value => onDelete?.(Number(value)),
        }, {
          key: 'copy',
          icon: <ArrowRight size={15} aria-hidden="true" />,
          label: value => `复制版本 ${Number(value) + 1} 到画布右侧`,
          onActivate: value => onCopy(Number(value)),
        }]} />
      {items.length > 1 && onCompare && (
        <button type="button" aria-label="对比生成版本" title="对比生成版本" aria-haspopup="dialog" disabled={disabled} onClick={onCompare}>
          <Columns2 size={15} aria-hidden="true" />
        </button>
      )}
      {viewedIndex !== outputIndex && (
        <button type="button" className="version-use" disabled={disabled} onClick={onUse} title="将这个版本用于下游节点">设为输出</button>
      )}
    </div>
  )
}

export function DeleteVersionDialog({ number, message, busy, cleanup, onConfirm, onClose }: {
  number: number; message: string; busy: boolean; cleanup: boolean
  onConfirm: () => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="delete-version-dialog" aria-labelledby="delete-version-title" aria-describedby="delete-version-message"
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <h3 id="delete-version-title">{cleanup ? '清理版本文件' : `删除版本 ${number}？`}</h3>
    <p id="delete-version-message" role="status">{message}</p>
    <div className="group-name-actions">
      <button type="button" autoFocus disabled={busy} onClick={onClose}>{cleanup ? '关闭' : '取消'}</button>
      <button type="button" className="primary" disabled={busy} onClick={onConfirm}>{busy ? '正在清理…' : cleanup ? '重试清理' : '删除版本'}</button>
    </div>
  </dialog>
}
