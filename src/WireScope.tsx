import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { WireContext } from './wireContext'
import type { CanvasEdge, WorkflowNode } from './App'
import { wireActivity, type Trace } from './wireActivity'

type Props = {
  nodes: WorkflowNode[]
  edges: CanvasEdge[]
  primary: string | null
  onPick: (id: string) => void
  children: ReactNode
}

// Keep transient pointer state out of project data and the canvas undo history.
export function WireScope({ nodes, edges, primary, children, onPick }: Props) {
  const [hover, setHover] = useState<Trace>()
  const pending = useRef<number | undefined>(undefined)
  const trace = useCallback((next?: Trace) => {
    window.clearTimeout(pending.current)
    if (!next) {
      // Allow the pointer to cross the gap between a cable, its port and the ×.
      pending.current = window.setTimeout(() => setHover(undefined), 155)
    } else {
      setHover(next)
    }
  }, [])
  useEffect(() => () => window.clearTimeout(pending.current), [])
  const activity = useMemo(() => ({
    ...wireActivity(nodes, edges, primary, hover), trace, pick: onPick,
  }), [nodes, edges, primary, hover, trace, onPick])
  return <WireContext.Provider value={activity}>{children}</WireContext.Provider>
}
