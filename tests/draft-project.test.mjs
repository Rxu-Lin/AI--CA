import test from 'node:test'
import assert from 'node:assert/strict'
import { isolateSceneIds, mergePendingVideos } from '../src/draftProject.ts'

test('pending video lookup preserves the local graph, version history and viewport', () => {
  const scene = { id: 'ref', data: { imageUrl: 'source' } }
  const video = { id: 'video', parentId: 'group', position: { x: 20, y: 40 }, data: { prompt: 'edited', videoUrl: 'prev' } }
  const draft = {
    nodes: [scene, video], edges: [{ source: 'ref', target: 'video' }],
    history: [{ id: 'video', model: 'previous' }], viewport: { x: 16, y: 20, zoom: 1.1 }, unsavedPackage: false,
  }
  const job = { clientRequestId: 'paid', taskId: 'submitted' }
  const recovery = {
    nodes: [{ id: 'video', data: { prompt: 'stale', seedancePending: job } }],
    history: [{ id: 'video', model: 'stale' }],
  }
  const merged = mergePendingVideos(draft, recovery)
  assert.deepEqual(merged, {
    ...draft, unsavedPackage: true,
    nodes: [scene, { ...video, data: { ...video.data, seedancePending: job } }],
  })
  assert.equal(video.data.seedancePending, undefined)
})

test('compact pending snapshot adds missing jobs without reviving unrelated nodes', () => {
  const pending = { id: 'task', data: { seedancePending: { taskId: 'submitted' } } }
  const recovery = { nodes: [pending, { id: 'other', data: {} }], history: [{ id: 'task' }, { id: 'other' }] }
  const result = mergePendingVideos({ nodes: [], history: [] }, recovery)
  assert.deepEqual(result.nodes, [pending])
  assert.deepEqual(result.history, [{ id: 'task' }])
})

test('ZIP import gives shared 3D references and sketch layers a new isolated scene ID', () => {
  const original = {
    model3DScenes: { a: { mesh: 'box' }, b: { mesh: 'sphere' } },
    nodes: [{ data: { model3DSceneId: 'a' } },
      { data: { sketch: { layers: [{ sceneId: 'a' }, { sceneId: 'b' }, { sceneId: 'external' }, {}] } } }],
  }
  const before = structuredClone(original)
  let index = 0
  const imported = isolateSceneIds(original, () => 'copy' + ++index)
  assert.deepEqual(imported.model3DScenes, { copy1: { mesh: 'box' }, copy2: { mesh: 'sphere' } })
  assert.equal(imported.nodes[0].data.model3DSceneId, 'copy1')
  assert.deepEqual(imported.nodes[1].data.sketch.layers, [{ sceneId: 'copy1' }, { sceneId: 'copy2' }, { sceneId: 'external' }, {}])
  assert.deepEqual(original, before)
  assert.equal(isolateSceneIds(imported, () => 'new-' + ++index).nodes[0].data.model3DSceneId, 'new-3')
})
