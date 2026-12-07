import {
  BaseEdge, getBezierPath, useStore, useStoreApi, type ConnectionLineComponentProps, type Edge, type EdgeProps,
  type InternalNode, type Node, type Position,
} from '@xyflow/react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties, type ReactNode } from 'react'
import { beatMs, dragTravelMs, loopTravelMs } from './wireTiming'

type WorkflowEdge = Edge<{ onDisconnect?: (id: string) => void; playOnConnect?: boolean; transferStartedAt?: number }, 'disconnectible'>
type FlowPhase = 'solo' | 'incoming' | 'outgoing'
type Motion = FlowPhase | 'once' | 'preview'
type FramePort = { x: number; y: number; side: Position; node?: InternalNode | null }

function isSelectedGenerator(node: Pick<Node, 'data' | 'selected'> | null | undefined) {
  const kind = node?.data.kind
  return (node?.selected || node?.data.generationPanelOpen === true)
    && (kind === 'image' || kind === 'video' || kind === 'outpaint' || kind === 'repaint')
}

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

const contactFadeMs = 720

const pulseBands = Array.from({ length: 10 }, (_, i) => ({
  back: 0.12 + 0.88 * Math.pow(1 - i / 9, 1.65),
  front: i / 120,
  opacity: 0.07 + 0.043 * i,
}))

function contactAtFrame({ x, y, side, node }: FramePort) {
  if (!node?.measured.width || !node.measured.height) return
  const { x: left, y: top } = node.internals.positionAbsolute
  const { width, height } = node.measured
  const vertical = side === 'left' || side === 'right'
  const length = vertical ? height : width
  const along = vertical ? y - top : x - left
  const maxReach = Math.min(78, length / 4)
  let before = Math.min(maxReach, along)
  let after = Math.min(maxReach, length - along)
  const bounds = node.internals.handleBounds
  for (const handle of [...(bounds?.source ?? []), ...(bounds?.target ?? [])]) {
    if (handle.position !== side) continue
    const start = vertical ? handle.y : handle.x
    const end = start + (vertical ? handle.height : handle.width)
    if (end < along) before = Math.min(before, along - end - 4)
    if (start > along) after = Math.min(after, start - along - 4)
  }
  // Edges are painted behind cards. Center the light on the visible outer lip.
  const lip = 0.65
  if (vertical) x = side === 'left' ? left - lip : left + width + lip
  else y = side === 'top' ? top - lip : top + height + lip
  return { before: Math.max(0, before), after: Math.max(0, after), transform: `translate(${x} ${y}) rotate(${vertical ? 0 : -90})` }
}

function ContactLight({ port, end, halfId }: { port: FramePort; end: 'launch' | 'arrival'; halfId: string }) {
  const contact = contactAtFrame(port)
  const before = contact?.before ?? 0
  const after = contact?.after ?? 0
  // A reverse drag can discover its source late. Keep the animation clock running while hidden.
  return <g className={`wire-contact ${end}`} visibility={contact ? undefined : 'hidden'}
    transform={contact?.transform}>
    <use href={`#${halfId}`} x={-9} y={-before} width={18} height={before} />
    <use href={`#${halfId}`} x={-9} y={-after} width={18} height={after} transform="scale(1 -1)" />
  </g>
}

function syncWireBreath({ currentTarget }: AnimationEvent<SVGPathElement>) {
  // A newly committed line picks up the preview's breath on the same document clock.
  const breath = currentTarget.getAnimations().find(a => 'animationName' in a && a.animationName === 'wire-breathe')
  if (breath) breath.startTime = 0
}

type LightGeometry = { path: string; span: number; sourcePort: FramePort; targetPort: FramePort }

function WireLight({ path, span, sourcePort, targetPort, motion, startedAt }: LightGeometry & { motion: Motion; startedAt?: number }) {
  const pathId = useId()
  const glowId = pathId + '-contact'
  const halfId = pathId + '-contact-half'
  const [offset] = useState(() => startedAt === undefined ? 0 : Math.min(0, startedAt - performance.now()))
  const gesture = motion === 'once' || motion === 'preview'
  const travelMs = gesture ? dragTravelMs : loopTravelMs(span)
  const tail = Math.min(42, 9200 / Math.max(1, span))
  // While drawing, the front waits at the pointer. A committed line lets its tail clear the rim.
  const distance = motion === 'preview' ? 100 : 100 + tail
  const cycleMs = motion === 'incoming' || motion === 'outgoing' ? beatMs * 2 : beatMs
  const percent = (ms: number) => `${100 * ms / cycleMs}%`
  const timing = {
    '--wire-cycle': `${cycleMs}ms`,
    '--wire-delay': `${offset + (motion === 'outgoing' ? beatMs : 0)}ms`,
    '--wire-repeat': gesture ? 1 : 'infinite',
    '--wire-arrival': percent(travelMs * distance / 100),
    '--wire-travel': `${-distance}px`,
    '--wire-touch': `${travelMs - 65}ms`,
    '--glint-peak': percent(65),
    '--glint-half': percent(300),
    '--glint-gone': percent(contactFadeMs),
  } as CSSProperties

  return (
    <g className={`wire-light ${motion}`} style={timing} aria-hidden="true">
      <defs>
        <path id={pathId} d={path} pathLength={100} />
        <radialGradient id={glowId}>
          <stop offset="0" stopColor="white" />
          <stop offset=".23" stopColor="white" stopOpacity=".9" />
          <stop offset=".52" stopColor="white" stopOpacity=".5" />
          <stop offset=".8" stopColor="white" stopOpacity=".12" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <symbol id={halfId} viewBox="-9 -1 18 1" preserveAspectRatio="none" overflow="hidden" fill={`url(#${glowId})`}>
          <ellipse rx="9" ry="1" opacity="0.68" />
          <ellipse rx="2.8" ry="0.9" />
        </symbol>
      </defs>
      <ContactLight port={sourcePort} end="launch" halfId={halfId} />
      <g className={`wire-pulse ${motion}`}>
        {pulseBands.map(({ back, front, opacity }, i) => (
          <use key={i} href={`#${pathId}`} strokeOpacity={opacity}
            strokeDasharray={`0 ${256 - back * tail} ${(back - front) * tail} ${front * tail}`} />
        ))}
      </g>
      {motion !== 'preview' && <ContactLight port={targetPort} end="arrival" halfId={halfId} />}
    </g>
  )
}

function WorkflowWire({ path, span, sourcePort, targetPort, phase, draggingNode = false, preview = false, startedAt,
  playOnConnect = false, edgeId, markerStart, markerEnd, children }: LightGeometry & {
  phase?: FlowPhase; draggingNode?: boolean; preview?: boolean; startedAt?: number; playOnConnect?: boolean
  edgeId?: string; markerStart?: string; markerEnd?: string; children?: ReactNode
}) {
  const [once, setOnce] = useState(() => startedAt ?? (playOnConnect && !phase ? performance.now() : undefined))
  const wasDragging = useRef(false)
  useLayoutEffect(() => {
    if (draggingNode && !wasDragging.current) setOnce(performance.now())
    wasDragging.current = draggingNode
  }, [draggingNode])
  useEffect(() => {
    if (once === undefined || preview) return
    const timer = window.setTimeout(() => setOnce(undefined), Math.max(0, once + dragTravelMs + contactFadeMs - performance.now()))
    return () => window.clearTimeout(timer)
  }, [once, preview])

  const motion = preview ? 'preview' : once !== undefined ? 'once' : draggingNode ? undefined : phase
  return (
    <g className={`workflow-wire${phase || motion ? ' lit' : ''}`}>
      {edgeId
        ? <BaseEdge id={edgeId} path={path} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={22} onAnimationStart={syncWireBreath} />
        : <path className="react-flow__connection-path" d={path} onAnimationStart={syncWireBreath} />}
      {motion && <WireLight key={motion === 'once' ? once : motion} path={path} span={span}
        sourcePort={sourcePort} targetPort={targetPort} motion={motion} startedAt={preview ? startedAt : once} />}
      {children}
    </g>
  )
}

export function WirePreview({ source, target, startedAt }: { source: FramePort; target: FramePort; startedAt?: number }) {
  const [path] = getBezierPath({ sourceX: source.x, sourceY: source.y, sourcePosition: source.side,
    targetX: target.x, targetY: target.y, targetPosition: target.side })
  return <WorkflowWire path={path} span={Math.hypot(target.x - source.x, target.y - source.y)} preview
    startedAt={startedAt} sourcePort={source} targetPort={target} />
}

export function WorkflowConnectionLine({ fromX, fromY, fromPosition, fromHandle, fromNode, toX, toY, toPosition, toNode, connectionStatus, startedAt }: ConnectionLineComponentProps & { startedAt?: number }) {
  const from = { x: fromX, y: fromY, side: fromPosition, node: fromNode }
  const to = { x: toX, y: toY, side: toPosition, node: connectionStatus === 'valid' ? toNode : null }
  const [source, target] = fromHandle.type === 'target' ? [to, from] : [from, to]
  return <WirePreview source={source} target={target} startedAt={startedAt} />
}

export function DisconnectibleEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerStart, markerEnd, data }: EdgeProps<WorkflowEdge>) {
  const store = useStoreApi()
  const phase = useStore(state => {
    if (isSelectedGenerator(state.nodeLookup.get(target))) {
      return state.connectionLookup.has(`${target}-source`) ? 'incoming' : 'solo'
    }
    if (isSelectedGenerator(state.nodeLookup.get(source))) {
      return state.connectionLookup.has(`${source}-target`) ? 'outgoing' : 'solo'
    }
  })
  const dragging = useStore(state => isFrameDragging(source, state.nodeLookup) || isFrameDragging(target, state.nodeLookup))
  const { nodeLookup } = store.getState()
  const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  return (
    <WorkflowWire path={path} span={Math.hypot(targetX - sourceX, targetY - sourceY)} phase={phase}
      draggingNode={dragging} startedAt={data?.transferStartedAt} playOnConnect={data?.playOnConnect}
      sourcePort={{ x: sourceX, y: sourceY, side: sourcePosition, node: nodeLookup.get(source) }}
      targetPort={{ x: targetX, y: targetY, side: targetPosition, node: nodeLookup.get(target) }}
      edgeId={id} markerStart={markerStart} markerEnd={markerEnd}>
      <g className="edge-disconnect-indicator nodrag nopan" transform={`translate(${x} ${y})`}
        role="button" tabIndex={0} aria-label="取消连接"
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
        <circle r="11.5" />
        <path d="M-4 -4L4 4M4 -4L-4 4" aria-hidden="true" />
      </g>
    </WorkflowWire>
  )
}
