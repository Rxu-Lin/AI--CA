import {
  BaseEdge, useStore, type ConnectionLineComponentProps, type Edge, type EdgeProps,
  type InternalNode, type Position,
} from '@xyflow/react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useWireActivity } from './wireContext'
import { wirePath } from './wirePath'
import { dragTravelMs, loopTravelMs } from './wireTiming'

type WorkflowEdge = Edge<{ onDisconnect?: (id: string) => void; playOnConnect?: boolean; transferStartedAt?: number }, 'disconnectible'>
type FramePort = { x: number; y: number; side: Position }

function isFrameDragging(id: string, nodes: ReadonlyMap<string, InternalNode>) {
  let node = nodes.get(id)
  if (!node?.parentId || node.dragging) return Boolean(node?.dragging)
  const seen = new Set<string>([id])
  while (node?.parentId && !seen.has(node.parentId)) {
    seen.add(node.parentId)
    node = nodes.get(node.parentId)
    if (node?.dragging) return true
  }
  return false
}

// Concentric strokes feather the head and tail along the curve, including bends.
const pulseBands = Array.from({ length: 8 }, (_, i) => ({
  dash: `0 ${228 + 1.45 * i} ${18 - 2.25 * i} ${10 + .8 * i}`,
  opacity: .09 + .011 * i,
}))

function WireLight({ path, phase, startedAt }: { path: string; phase?: number; startedAt?: number }) {
  const pathId = useId()
  const curve = useRef<SVGPathElement>(null)
  const [delay] = useState(() => startedAt === undefined ? 0 : Math.min(0, startedAt - performance.now()))
  useLayoutEffect(() => {
    if (phase === undefined || !curve.current) return
    const duration = loopTravelMs(curve.current.getTotalLength())
    const group = curve.current.closest('g')!
    group.style.setProperty('--wire-cycle', duration + 'ms')
    group.style.setProperty('--wire-delay', -duration * phase + 'ms')
  }, [phase, path])
  return (
    <g className="wire-light" aria-hidden="true" style={{ '--wire-flight': dragTravelMs + 'ms', '--wire-start': delay + 'ms' } as CSSProperties}>
      <defs><path ref={curve} id={pathId} d={path} pathLength={100} /></defs>
      <g className="wire-pulse">
        {pulseBands.map(({ dash, opacity }, i) => (
          <use key={i} href={`#${pathId}`} strokeOpacity={opacity} strokeDasharray={dash} />
        ))}
      </g>
    </g>
  )
}

export function WirePreview({ source, target, startedAt, snapped = false }: {
  source: FramePort; target: FramePort; startedAt?: number; snapped?: boolean
}) {
  const [path] = wirePath({ sourceX: source.x, sourceY: source.y, sourcePosition: source.side,
    targetX: target.x, targetY: target.y, targetPosition: target.side }, snapped)
  return (
    <g className="workflow-wire hot">
      <path className="react-flow__connection-path" d={path} />
      <WireLight path={path} startedAt={startedAt} />
    </g>
  )
}

export function WorkflowConnectionLine({ fromX, fromY, fromPosition, fromHandle, toX, toY, toPosition, connectionStatus, startedAt }: ConnectionLineComponentProps & { startedAt?: number }) {
  const from = { x: fromX, y: fromY, side: fromPosition }
  const to = { x: toX, y: toY, side: toPosition }
  const [source, target] = fromHandle.type === 'target' ? [to, from] : [from, to]
  return <WirePreview source={source} target={target} startedAt={startedAt} snapped={connectionStatus === 'valid'} />
}

export function DisconnectibleEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<WorkflowEdge>) {
  const wires = useWireActivity()
  const mode = wires.modes.get(id) ?? 'idle'
  const dragging = useStore(state => isFrameDragging(source, state.nodeLookup) || isFrameDragging(target, state.nodeLookup))
  const [path, x, y] = wirePath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  const [once, setOnce] = useState(() => data?.transferStartedAt ?? (data?.playOnConnect && mode === 'idle' ? performance.now() : undefined))
  useLayoutEffect(() => {
    if (dragging) setOnce(performance.now())
  }, [dragging])
  useEffect(() => {
    if (once === undefined) return
    const timer = window.setTimeout(() => setOnce(undefined), Math.max(0, once + dragTravelMs - performance.now()))
    return () => window.clearTimeout(timer)
  }, [once])
  const state = once !== undefined && mode === 'idle' ? 'hot' : mode
  return (
    <g className={`workflow-wire ${state}`}
      onPointerEnter={event => {
        if (!event.buttons && event.pointerType !== 'touch') wires.trace({ edge: id })
      }}
      onPointerLeave={() => wires.trace()}>
      <BaseEdge id={id} path={path} interactionWidth={24} />
      {(state === 'on' || state === 'hot') && (
        <WireLight key={state} path={path} phase={state === 'on' ? wires.offsets.get(id) : undefined} startedAt={once} />
      )}
      <g transform={`translate(${x} ${y})`}>
        <g className="edge-disconnect-indicator nodrag nopan" role="button" tabIndex={0} aria-label="断开此连接"
          onClick={event => {
            event.stopPropagation()
            data?.onDisconnect?.(id)
          }}
          onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            data?.onDisconnect?.(id)
          }}>
          <title>断开此连接</title>
          <circle r="13" />
          <path d="M-4 -4L4 4M4 -4L-4 4" aria-hidden="true" />
        </g>
      </g>
    </g>
  )
}
