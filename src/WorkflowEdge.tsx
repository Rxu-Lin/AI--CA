import {
  BaseEdge, getBezierPath, useStore, type ConnectionLineComponentProps, type Edge, type EdgeProps, type Node,
} from '@xyflow/react'
import { useEffect, useId, useState, type AnimationEvent, type CSSProperties, type ReactNode } from 'react'

type WorkflowEdge = Edge<{ onDisconnect?: (id: string) => void }, 'disconnectible'>

function isSelectedGenerator(node: Pick<Node, 'data' | 'selected'> | null | undefined) {
  const kind = node?.data.kind
  return (node?.selected ?? node?.data.generationPanelOpen === true) && (kind === 'image' || kind === 'video' || kind === 'outpaint' || kind === 'repaint')
}

const fadeMs = 180
const sheenSpacing = 224
const sheenSteps = 10
const sheenOpacity = (step: number) => 0.82 * (1 - Math.cos(Math.PI * step / sheenSteps)) / 2
// Overlapping dashes form a soft highlight measured along the curve, including tight bends.
const sheenBands = Array.from({ length: sheenSteps }, (_, i) => {
  const gap = sheenSpacing * (i + 0.5) / sheenSteps
  const side = (sheenSpacing - gap) / 2
  const before = sheenOpacity(i)
  return {
    dashes: `${side} ${gap} ${side} 0`,
    opacity: (sheenOpacity(i + 1) - before) / (1 - before),
  }
})

function syncWireAnimation({ currentTarget, animationName }: AnimationEvent<SVGElement>) {
  const clock = currentTarget.getAnimations().find(
    animation => animation instanceof CSSAnimation && animation.animationName === animationName,
  )
  // Wires added to the selection later join the same phase on the document timeline.
  if (clock) clock.startTime = 0
}

function WorkflowWire({ path, active, reverse, edgeId, markerStart, markerEnd, children }: {
  path: string; active: boolean; reverse?: boolean
  edgeId?: string; markerStart?: string; markerEnd?: string; children?: ReactNode
}) {
  const pathId = useId()
  const [retainSheen, setRetainSheen] = useState(active)
  useEffect(() => {
    if (active) setRetainSheen(true)
    else if (retainSheen) {
      const timer = window.setTimeout(() => setRetainSheen(false), fadeMs)
      return () => window.clearTimeout(timer)
    }
  }, [active, retainSheen])

  return (
    <g className={`workflow-wire${active ? ' lit' : ''}`} style={{ '--wire-fade': `${fadeMs}ms` } as CSSProperties}>
      <path className="wire-glow" d={path} aria-hidden="true" onAnimationStart={syncWireAnimation} />
      {edgeId
        ? <BaseEdge id={edgeId} path={path} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={22} />
        : <path className="react-flow__connection-path" d={path} />}
      {(active || retainSheen) && (
        <g className="wire-surface" aria-hidden="true" onAnimationStart={syncWireAnimation}
          style={{ '--sheen-travel': `${reverse ? sheenSpacing : -sheenSpacing}px` } as CSSProperties}>
          <defs><path id={pathId} d={path} /></defs>
          {sheenBands.map((band, i) => (
            <use key={i} href={`#${pathId}`} strokeDasharray={band.dashes} strokeOpacity={band.opacity} />
          ))}
        </g>
      )}
      {children}
    </g>
  )
}

export function WorkflowConnectionLine({ fromX, fromY, fromPosition, fromHandle, fromNode, toX, toY, toPosition, toNode }: ConnectionLineComponentProps) {
  const [path] = getBezierPath({
    sourceX: fromX, sourceY: fromY, sourcePosition: fromPosition,
    targetX: toX, targetY: toY, targetPosition: toPosition,
  })
  return <WorkflowWire path={path} reverse={fromHandle.type === 'target'} active={isSelectedGenerator(fromNode) || isSelectedGenerator(toNode)} />
}

export function DisconnectibleEdge({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerStart, markerEnd, data }: EdgeProps<WorkflowEdge>) {
  const active = useStore(state => isSelectedGenerator(state.nodeLookup.get(source)) || isSelectedGenerator(state.nodeLookup.get(target)))
  const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  return (
    <WorkflowWire path={path} active={active} edgeId={id} markerStart={markerStart} markerEnd={markerEnd}>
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
