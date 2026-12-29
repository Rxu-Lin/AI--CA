import type { ProjectFile } from './App'
import type { CanvasDraft } from './useCanvasDraft'

// sessionStorage may contain just the paid jobs. Keep the complete local graph as the base.
export function mergePendingVideos(draft: CanvasDraft, recovery: ProjectFile): CanvasDraft {
  const pending = recovery.nodes.filter(item => item.data.seedancePending)
  const byId = new Map(pending.map(item => [item.id, item]))
  const nodes = draft.nodes.map(item => {
    const job = byId.get(item.id)?.data.seedancePending
    if (!job) return item
    byId.delete(item.id)
    return { ...item, data: { ...item.data, seedancePending: job } }
  })
  const history = [...recovery.history.filter(entry => byId.has(entry.id)), ...draft.history]
  return { ...draft, nodes: [...nodes, ...byId.values()], history, unsavedPackage: true }
}

// Importing a second copy of a ZIP must not replace scenes referenced by other drafts.
export function isolateSceneIds(project: ProjectFile, makeId: () => string): ProjectFile {
  const entries = Object.entries(project.model3DScenes ?? {})
  if (!entries.length) return project
  const idMap = new Map(entries.map(([id]) => [id, makeId()]))
  const remap = (id?: string) => id && (idMap.get(id) ?? id)
  return {
    ...project,
    model3DScenes: Object.fromEntries(entries.map(([id, scene]) => [idMap.get(id)!, scene])),
    nodes: project.nodes.map(node => {
      const data = { ...node.data }
      if (data.model3DSceneId) data.model3DSceneId = remap(data.model3DSceneId)
      if (data.sketch) data.sketch = { ...data.sketch, layers: data.sketch.layers.map(layer =>
        layer.sceneId ? { ...layer, sceneId: remap(layer.sceneId) } : layer) }
      return { ...node, data }
    }),
  }
}
