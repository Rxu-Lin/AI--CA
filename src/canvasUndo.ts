import type { CanvasEdge, WorkflowNode } from './App'

export type CanvasGraph = { nodes: WorkflowNode[]; edges: CanvasEdge[] }

function sameLayout(node: WorkflowNode, other: WorkflowNode) {
  return node.id === other.id && node.position.x === other.position.x && node.position.y === other.position.y &&
    node.parentId === other.parentId && node.extent === other.extent &&
    (node.data.kind !== 'group' || node.data.title === other.data.title)
}

export function sameWires(edges: CanvasEdge[], other: CanvasEdge[]) {
  return edges === other || (edges.length === other.length && edges.every((e, i) => {
    const b = other[i]
    return e.id === b.id && e.source === b.source && e.target === b.target &&
      e.sourceHandle === b.sourceHandle && e.targetHandle === b.targetHandle
  }))
}

export function sameGraph(a: CanvasGraph, b: CanvasGraph, includeData = false) {
  return sameWires(a.edges, b.edges) && (a.nodes === b.nodes ||
    (a.nodes.length === b.nodes.length && a.nodes.every((n, i) => n === b.nodes[i] ||
      (sameLayout(n, b.nodes[i]) && (!includeData || n.data === b.nodes[i].data)))))
}

// Rewind the layout, not the data of surviving nodes. A task may have finished since the drag.
function applyLayout(target: CanvasGraph, current: CanvasGraph): CanvasGraph {
  const live = new Map(current.nodes.map(node => [node.id, node]))
  return {
    nodes: target.nodes.map(snapshot => {
      const latest = live.get(snapshot.id)
      let data = latest?.data ?? snapshot.data
      if (latest && data.kind === 'group') data = { ...data, title: snapshot.data.title }
      if (!latest && data.status === 'generating') {
        data = { ...data, status: 'error', error: '任务已中断，请先确认原任务状态。' }
      }
      return { ...snapshot, data, dragging: false, selected: false, measured: latest?.measured }
    }),
    edges: target.edges.map(e => ({ ...e, selected: false, transferStartedAt: undefined, restored: true })),
  }
}

export class CanvasUndo {
  past: CanvasGraph[] = []
  future: CanvasGraph[] = []
  private last?: CanvasGraph

  // Only absent nodes can recover their old data. Surviving nodes keep current versions.
  detachedMedia(nodes: WorkflowNode[]) {
    const live = new Set(nodes.map(node => node.id))
    const data = new Set<WorkflowNode['data']>()
    for (const graph of [...this.past, ...this.future]) {
      for (const node of graph.nodes) if (!live.has(node.id)) data.add(node.data)
    }
    return [...data]
  }

  reset() {
    this.past = []
    this.future = []
    this.last = undefined
  }

  observe(graph: CanvasGraph) {
    if (graph.nodes.some(node => node.dragging)) return false
    const changed = this.last && !sameGraph(this.last, graph)
    if (this.last && changed) {
      this.past.push(this.last)
      if (this.past.length > 40) this.past.shift()
      this.future = []
    }
    this.last = graph
    return Boolean(changed)
  }

  step(direction: 'undo' | 'redo', current: CanvasGraph) {
    const [from, to] = direction === 'undo' ? [this.past, this.future] : [this.future, this.past]
    const target = from.at(-1)
    if (!target || current.nodes.some(n => n.dragging)) return
    const keep = new Set(target.nodes.map(node => node.id))
    if (current.nodes.some(n => !keep.has(n.id) && (n.data.status === 'generating' || n.data.seedancePending || n.data.imagePending || n.data.videoPending))) {
      return 'busy'
    }
    from.pop()
    to.push(current)
    this.last = applyLayout(target, current)
    return this.last
  }
}

export function undoShortcut(event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'key' | 'isComposing' | 'defaultPrevented'>) {
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return
  const key = event.key.toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (key === 'y' && !event.shiftKey) return 'redo'
}
