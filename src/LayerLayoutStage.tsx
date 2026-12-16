import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { LayerDocument, RasterLayer } from './layerDocument'
import { contentFrame, hitLayer, identityTransform, layerFrame, moveLayerContent, readLayerAlpha, resizeLayerContent,
  type AlphaInfo, type Corner, type LayerTransform, type Point, type Rect } from './layerLayout'
import { layerHorizon, layerStackCamera, unprojectLayerPoint } from './layerPerspective'

type Props = {
  doc: LayerDocument
  selectedId: string
  onSelect: (id: string) => void
  onTransform: (id: string, transform: LayerTransform) => void
  stageSize: { width: number; height: number }
  exploded: boolean
  depth: number
  disabled: boolean
  hidden: boolean
}
type Gesture = {
  pointerId: number; id: string; initial: LayerTransform; bounds: Rect; sampledBounds: Rect; start: Point; screenStart: Point; tolerance: Point
  transform: LayerTransform; corner?: Corner; moved: boolean; guideX: boolean; guideY: boolean
}
const corners: Corner[] = ['nw', 'ne', 'se', 'sw']

function frameStyle(rect: Rect, doc: LayerDocument): CSSProperties {
  return { left: rect.x / doc.width * 100 + '%', top: rect.y / doc.height * 100 + '%',
    width: rect.width / doc.width * 100 + '%', height: rect.height / doc.height * 100 + '%' }
}

export default function LayerLayoutStage({ doc, stageSize, selectedId, onSelect, onTransform, exploded, depth, disabled, hidden }: Props) {
  const scene = useRef<HTMLDivElement>(null)
  const planes = useRef(new Map<string, HTMLDivElement>())
  const [alphaByLayer, setAlphaByLayer] = useState(new Map<string, { url: string; info: AlphaInfo | null }>())
  const gesture = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<Gesture | null>(null)
  const width = Math.max(1, Math.min(stageSize.width, stageSize.height * doc.width / doc.height))
  const height = width * doc.height / doc.width
  const layerCount = doc.layers.length
  const planeStyles = useMemo(() => {
    const camera = layerStackCamera({ width, height }, stageSize, layerCount, depth, exploded)
    return Array.from({ length: layerCount }, (_, index) => {
      const z = (index - layerCount + 1) * camera.spacing
      return {
        transformOrigin: `50% ${layerHorizon * 100}%`,
        transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale}) perspective(${camera.distance}px) rotateY(${camera.yaw}deg) translateZ(${z}px)`,
      }
    })
  }, [width, height, stageSize, layerCount, depth, exploded])

  function recordAlpha(layer: RasterLayer, image: HTMLImageElement | null) {
    let info: AlphaInfo | null = null
    if (image) {
      try { info = readLayerAlpha(image) } catch { /* Keep the image visible and report unavailable pixels. */ }
    }
    setAlphaByLayer(current => new Map(current).set(layer.id, { url: layer.imageUrl, info }))
  }
  function alphaOf(layer: RasterLayer) {
    const entry = alphaByLayer.get(layer.id)
    return entry?.url === layer.imageUrl ? entry.info : undefined
  }
  function pointerMapping(id: string) {
    const plane = planes.current.get(id), rect = scene.current?.getBoundingClientRect()
    if (!plane || !rect?.width || !rect.height) return
    // Use the displayed matrix, including any in-flight transition between views.
    const css = getComputedStyle(plane).transform
    const matrix = new DOMMatrixReadOnly(css === 'none' ? undefined : css)
    const originX = rect.width / 2, originY = rect.height * layerHorizon
    return (client: Point) => {
      const point = unprojectLayerPoint(matrix, { x: client.x - rect.left - originX, y: client.y - rect.top - originY })
      if (point) return { x: (point.x + originX) * doc.width / rect.width, y: (point.y + originY) * doc.height / rect.height }
    }
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (gesture.current || disabled || hidden || event.button !== 0 || !event.isPrimary) return
    event.currentTarget.focus({ preventScroll: true })
    const client = { x: event.clientX, y: event.clientY }
    const corner = (event.target as HTMLElement).closest<HTMLElement>('[data-corner]')?.dataset.corner as Corner | undefined
    for (const layer of [...doc.layers].reverse()) {
      if (!layer.visible || !layer.opacity || (corner && layer.id !== selectedId)) continue
      const alpha = alphaOf(layer)
      if (alpha === undefined) return
      const toPaper = pointerMapping(layer.id)
      if (!toPaper || !alpha) continue
      const point = toPaper(client)
      if (!point) continue
      const frame = layerFrame(layer), bounds = contentFrame(frame, alpha)
      if (!bounds) continue
      if (!corner && (point.x < 0 || point.x >= doc.width || point.y < 0 || point.y >= doc.height || !hitLayer(point, frame, alpha))) continue
      event.preventDefault()
      onSelect(layer.id)
      if (layer.locked) return
      const initial = layer.transform ?? identityTransform
      const nearbyX = toPaper({ x: client.x + 5, y: client.y }) ?? point
      const nearbyY = toPaper({ x: client.x, y: client.y + 5 }) ?? point
      gesture.current = { pointerId: event.pointerId, id: layer.id, initial, transform: initial, bounds, sampledBounds: contentFrame(frame, alpha, 1)!, start: point, screenStart: client, corner,
        tolerance: { x: Math.abs(nearbyX.x - point.x), y: Math.abs(nearbyY.y - point.y) }, moved: false, guideX: false, guideY: false }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    onSelect('')
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current
    if (!active || event.pointerId !== active.pointerId) return
    const client = { x: event.clientX, y: event.clientY }
    if (!active.moved && Math.hypot(client.x - active.screenStart.x, client.y - active.screenStart.y) < 2) return
    const point = pointerMapping(active.id)?.(client)
    if (!point) return
    const delta = { x: point.x - active.start.x, y: point.y - active.start.y }
    const layout = active.corner
      ? { transform: resizeLayerContent(active.initial, active.bounds, active.corner, delta, active.sampledBounds), guideX: false, guideY: false }
      : moveLayerContent(active.initial, active.bounds, delta, doc, active.tolerance)
    const next = { ...active, ...layout, moved: true }
    gesture.current = next
    setPreview(next)
  }
  function finish(pointerId: number, commit: boolean) {
    const active = gesture.current
    if (!active || active.pointerId !== pointerId) return
    gesture.current = null
    setPreview(null)
    if (commit && !disabled && active.moved) onTransform(active.id, active.transform)
  }

  const unreadable = doc.layers.some(layer => alphaOf(layer) === null)
  const selected = doc.layers.find(layer => layer.id === selectedId)
  const selectedAlpha = selected?.visible && selected.opacity > 0 && alphaOf(selected)
  const selection = selected && selectedAlpha && contentFrame(layerFrame(selected, preview?.id === selectedId ? preview.transform : undefined), selectedAlpha)
  return <div className="layer-layout-stage" hidden={hidden} role="region" aria-label={exploded ? '图层展开视图' : '2D 图层编辑区'} tabIndex={hidden ? -1 : 0}
    onPointerDown={start} onPointerMove={drag} onPointerUp={event => { drag(event); finish(event.pointerId, true) }}
    onPointerCancel={event => finish(event.pointerId, false)} onLostPointerCapture={event => finish(event.pointerId, false)}
    onKeyDown={event => {
      const active = gesture.current
      if (active) {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation(); finish(active.pointerId, false)
          if (event.currentTarget.hasPointerCapture(active.pointerId)) event.currentTarget.releasePointerCapture(active.pointerId)
        } else if (event.ctrlKey || event.metaKey) { event.preventDefault(); event.stopPropagation() }
        return
      }
      const layer = doc.layers.find(item => item.id === selectedId)
      if (!layer || disabled || layer.locked || !layer.visible || !layer.opacity || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault(); event.stopPropagation()
      const step = event.shiftKey ? 10 : 1, start = layer.transform ?? identityTransform
      const x = start.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0)
      const y = start.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0)
      onTransform(layer.id, { ...start, x, y })
    }}>
    <div className="layer-layout-scene" ref={scene} style={{ width, height }}>
      {doc.layers.map((layer, index) => {
        const active = preview?.id === layer.id ? preview : null
        const frame = layerFrame(layer, active?.transform)
        return <div className="layer-layout-plane" key={layer.id} data-layer-id={layer.id}
          ref={el => { if (el) planes.current.set(layer.id, el); else planes.current.delete(layer.id) }} style={planeStyles[index]}>
          {index === 0 && <div className="layer-layout-paper" />}
          <div className="layer-layout-clip">
            <img src={layer.imageUrl} alt={layer.name} draggable={false} crossOrigin="anonymous"
              onLoad={event => recordAlpha(layer, event.currentTarget)} onError={() => recordAlpha(layer, null)}
              style={{ ...frameStyle(frame, doc), opacity: layer.visible ? layer.opacity : 0 }} />
          </div>
        </div>
      })}
      {/* Keep the overlay planes mounted so a new selection follows the image even mid-transition. */}
      {doc.layers.map((layer, index) => <div className="layer-layout-plane" key={'selection-' + layer.id} style={planeStyles[index]}>
        {layer.id === selectedId && selection && <>
          <div className="layer-layout-selection" data-locked={layer.locked} style={frameStyle(selection, doc)}>
            <span className="layer-layout-measure">{Math.round(selection.width)} × {Math.round(selection.height)}</span>
            {!layer.locked && !disabled && corners.map(corner => <i key={corner} data-corner={corner} />)}
          </div>
          {preview?.guideX && <div className="layer-layout-guide vertical" />}
          {preview?.guideY && <div className="layer-layout-guide horizontal" />}
        </>}
      </div>)}
    </div>
    {unreadable && <span className="layer-layout-warning" role="status">部分图层的像素读取失败，请检查项目素材。</span>}
  </div>
}
