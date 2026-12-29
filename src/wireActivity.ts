import type { CanvasEdge, WorkflowNode } from './App'

export type Trace = { edge: string } | { source: string }
export type WireMode = 'idle' | 'on' | 'hot' | 'quiet'

type NodeInfo = Pick<WorkflowNode, 'id' | 'selected' | 'data'>
type Link = Pick<CanvasEdge, 'id' | 'source' | 'target' | 'targetHandle' | 'selected' | 'transferStartedAt'>

export function portName(handle?: string | null) {
  const match = /^(image|video)-(\d+)$/.exec(handle || '')
  if (!match) return handle === 'image' ? 'Image' : '输入'
  return (match[1] === 'image' ? 'Image ' : 'Video ') + match[2]
}

export function wireActivity(nodes: NodeInfo[], edges: Link[], primary: string | null, hover?: Trace) {
  const generators = new Set<string>()
  const sources = new Set<string>()
  const selected = new Set<string>()
  const active = new Set<string>()
  const outputs = new Set<string>()
  const inputs = new Map<string, Map<string, Link>>()
  const modes = new Map<string, WireMode>()
  const offsets = new Map<string, number>()
  const counts = new Map<string, number>()

  for (const node of nodes) {
    if (!node.selected && node.id !== primary) continue
    if (node.data.kind === 'reference' || node.data.kind === 'video-reference') sources.add(node.id)
    else if (['image', 'video', 'repaint', 'outpaint'].includes(node.data.kind)) generators.add(node.id)
  }
  for (const edge of edges) {
    const slots = inputs.get(edge.target) ?? new Map<string, Link>()
    slots.set(edge.targetHandle || 'image-1', edge)
    inputs.set(edge.target, slots)
    if (edge.selected) selected.add(edge.id)
  }
  // A hovered port temporarily takes priority over the user's selection.
  const trace = hover && edges.some(edge => 'edge' in hover ? edge.id === hover.edge : edge.source === hover.source)
    ? hover : undefined
  const single = !!trace || (generators.size === 0 && (sources.size > 0 || selected.size > 0))
  const muted = new Set<string>()
  for (const edge of edges) {
    const endpoint = generators.has(edge.target) ? edge.target : generators.has(edge.source) ? edge.source : undefined
    const hot = trace ? ('edge' in trace ? trace.edge === edge.id : trace.source === edge.source)
      : selected.has(edge.id) || (!generators.size && sources.has(edge.source))
    const mode = hot ? 'hot' : single ? 'quiet' : endpoint ? 'on' : 'idle'
    modes.set(edge.id, mode)
    if (mode === 'quiet') muted.add(edge.source)
    if (mode !== 'hot' && mode !== 'on') continue
    active.add(edge.source)
    active.add(edge.target)
    outputs.add(edge.source)
    if (endpoint && mode === 'on') {
      const n = counts.get(endpoint) ?? 0
      offsets.set(edge.id, (n * .45) % 1)
      counts.set(endpoint, n + 1)
    }
  }
  for (const id of active) muted.delete(id)
  return { active, outputs, inputs, modes, offsets, muted }
}

export function disconnectNotice(removed: Link[], before: Link[], after: Link[], nodes: Map<string, NodeInfo>) {
  if (removed.length !== 1) return `已断开 ${removed.length} 条连线。可撤销。`
  const cut = removed[0]
  const oldHandles = new Map(before.filter(e => e.target === cut.target).map(e => [e.id, e.targetHandle]))
  const moved = after.filter(e => e.target === cut.target && e.targetHandle !== oldHandles.get(e.id))
  const first = moved[0]
  const title = (id: string) => {
    const data = nodes.get(id)?.data
    return (data?.sourceName || data?.title || '素材').slice(0, 32)
  }
  const message = `已断开 ${title(cut.source)} → ${portName(cut.targetHandle)}。`
  if (!first) return message + '可撤销。'
  const extra = moved.length > 1 ? '，后续编号已顺移' : ''
  return message + `${title(first.source)} 现为 ${portName(first.targetHandle)}${extra}。可撤销。`
}
