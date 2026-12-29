import assert from 'node:assert/strict'
import test from 'node:test'
import { CanvasUndo, sameGraph, sameWires, undoShortcut } from '../src/canvasUndo.ts'

const node = (id, x = 0, data = {}) => ({
  id, type: 'workflow', position: { x, y: 10 }, data: { kind: 'image', status: 'idle', ...data },
})
const graph = (nodes = [], edges = []) => ({ nodes, edges })
const wire = { id: 'e', source: 'a', sourceHandle: 'output', target: 'b', targetHandle: 'image-1' }

test('a removed reference is still an owner during undo or redo, unlike an obsolete version of a live node', () => {
  const log = new CanvasUndo()
  const ref = node('copy', 0, { kind: 'reference', imageUrl: '/old' })
  const live = node('result', 0, { imageUrl: '/old' })
  log.observe(graph([live]))
  log.observe(graph([live, ref]))
  const current = log.step('undo', graph([live, ref]))
  assert.deepEqual(log.detachedMedia(current.nodes), [ref.data])
  const restored = log.step('redo', current)
  assert.deepEqual(log.detachedMedia(restored.nodes), [])
  log.observe(graph([live]))
  assert.deepEqual(log.detachedMedia([live]), [ref.data])
  log.reset()
  assert.deepEqual(log.detachedMedia([]), [])
})

test('selection, measurements, transfer animation and asynchronous data do not make layout history', () => {
  const undo = new CanvasUndo()
  const a = node('a')
  const b = node('b')
  const start = graph([a, b], [wire])
  const selected = graph([{ ...a, selected: true, measured: { width: 320, height: 270 } }, b],
    [{ ...wire, selected: true, transferStartedAt: 123 }])
  const updated = graph([node('a', 0, { prompt: '新提示词', status: 'done', imageUrl: '/latest.png' }), b], [wire])
  assert.equal(sameGraph(start, selected, true), true)
  assert.equal(sameGraph(start, updated), true)
  assert.equal(sameGraph(start, updated, true), false)
  for (const snapshot of [start, selected, updated]) assert.equal(undo.observe(snapshot), false)
  assert.equal(undo.step('undo', updated), undefined)
  // Deleting and restoring a node must retain even the latest non-layout update.
  const removed = graph([b])
  undo.observe(removed)
  const restored = undo.step('undo', removed)
  assert.equal(restored.nodes[0].data.imageUrl, '/latest.png')
  assert.equal(sameWires(restored.edges, start.edges), true)
})

test('a multi-node drag produces one step and never rolls back a completed image or its settings', () => {
  const undo = new CanvasUndo()
  const start = graph([node('a', 0, { status: 'generating' }), node('b', 100)])
  undo.observe(start)
  for (const x of [20, 40, 80]) {
    const dragging = graph([{ ...node('a', x), dragging: true }, node('b', x + 100)])
    assert.equal(undo.observe(dragging), false)
  }
  const end = graph([node('a', 90), node('b', 190)])
  assert.equal(undo.observe(end), true)
  assert.equal(undo.step('undo', graph([{ ...end.nodes[0], dragging: true }, end.nodes[1]])), undefined)
  const result = node('a', 90, { status: 'done', imageUrl: '/v2.png', outputVersion: 2, prompt: '保留高光' })
  result.measured = { width: 330, height: 410 }
  const finished = graph([result, end.nodes[1]])
  assert.equal(undo.observe(finished), false)
  const back = undo.step('undo', finished)
  assert.equal(sameGraph(back, start), true)
  assert.deepEqual(back.nodes[0].data, result.data)
  assert.deepEqual(back.nodes[0].measured, result.measured)
  assert.equal(undo.observe(back), false)
  assert.equal(undo.step('undo', back), undefined)
  const forward = undo.step('redo', back)
  assert.equal(sameGraph(forward, end), true)
  assert.deepEqual(forward.nodes[0].data, result.data)
})

test('wire addition, socket changes and removal rewind separately without replaying the light transfer', () => {
  const undo = new CanvasUndo()
  const nodes = [node('a'), node('b')]
  const bare = graph(nodes)
  const added = graph(nodes, [{ ...wire, selected: true, transferStartedAt: 123 }])
  const moved = graph(nodes, [{ ...wire, targetHandle: 'image-2' }])
  for (const state of [bare, added, moved, bare]) undo.observe(state)
  const restored = undo.step('undo', bare)
  assert.equal(sameWires(restored.edges, moved.edges), true)
  const original = undo.step('undo', restored)
  assert.equal(sameWires(original.edges, added.edges), true)
  assert.equal(original.edges[0].restored, true)
  assert.equal(original.edges[0].selected, false)
  assert.equal(original.edges[0].transferStartedAt, undefined)
  assert.equal(added.edges[0].transferStartedAt, 123)
  assert.deepEqual(undo.step('undo', original).edges, [])
  const connected = undo.step('redo', bare)
  assert.equal(sameWires(connected.edges, added.edges), true)
  assert.equal(sameWires(added.edges, [{ ...wire, sourceHandle: 'output-2' }]), false)
  assert.equal(sameWires(added.edges, [{ ...wire, source: 'c' }]), false)
  assert.equal(sameWires(added.edges, [{ ...wire, target: 'c' }]), false)
})

test('group creation and renaming restore parent relations, titles and relative positions', () => {
  const undo = new CanvasUndo()
  const loose = graph([node('a', 110), node('b', 320)], [wire])
  const group = title => graph([
    node('g', 100, { kind: 'group', title }),
    ...loose.nodes.map(n => ({ ...n, parentId: 'g', extent: 'parent', position: { x: n.position.x - 100, y: 0 } })),
  ], [wire])
  const grouped = group('主图')
  const renamed = group('备选')
  for (const state of [loose, grouped, renamed]) undo.observe(state)
  const previous = undo.step('undo', renamed)
  assert.equal(previous.nodes[0].data.title, '主图')
  const ungrouped = undo.step('undo', previous)
  assert.equal(sameGraph(ungrouped, loose), true)
  const regrouped = undo.step('redo', ungrouped)
  assert.equal(sameGraph(regrouped, grouped), true)
  assert.equal(undo.step('redo', regrouped).nodes[0].data.title, '备选')
})

test('a busy step does not consume undo or redo, and movement of a surviving task stays possible', () => {
  const undo = new CanvasUndo()
  const empty = graph()
  const waiting = graph([node('a', 0, { kind: 'video', status: 'error', seedancePending: { taskId: 'pending' } })])
  const running = graph([node('a', 0, { kind: 'video', status: 'generating' })])
  const done = graph([node('a', 0, { kind: 'video', status: 'done', videoUrl: '/result.mp4' })])
  undo.observe(empty)
  undo.observe(running)
  assert.equal(undo.step('undo', running), 'busy')
  assert.equal(undo.step('undo', waiting), 'busy')
  const shifted = graph([{ ...running.nodes[0], position: { x: 25, y: 10 } }])
  undo.observe(shifted)
  assert.equal(undo.step('undo', shifted).nodes[0].data.status, 'generating')
  undo.observe(done)
  assert.deepEqual(undo.step('undo', done).nodes, [])
  assert.equal(undo.step('redo', empty).nodes[0].data.videoUrl, '/result.mp4')
  undo.observe(empty)
  undo.step('undo', empty)
  assert.equal(undo.step('redo', waiting), 'busy')
  assert.equal(undo.step('redo', running), 'busy')
  assert.deepEqual(undo.step('redo', done).nodes, [])
})

test('restoring a removed in-flight snapshot never makes it look like the task is still running', () => {
  const undo = new CanvasUndo()
  const busy = graph([{ ...node('a', 0, { status: 'generating' }), selected: true }])
  undo.observe(busy)
  undo.observe(graph())
  const [restored] = undo.step('undo', graph()).nodes
  assert.equal(restored.data.status, 'error')
  assert.match(restored.data.error, /任务/)
  assert.equal(restored.selected, false)
  assert.equal(restored.dragging, false)
  assert.equal(busy.nodes[0].data.status, 'generating')
})

test('history is bounded, a new edit clears redo and project reset forgets both branches', () => {
  const undo = new CanvasUndo()
  const at = x => graph([node('a', x)])
  for (let x = 0; x <= 45; x++) undo.observe(at(x))
  assert.equal(undo.past.length, 40)
  const previous = undo.step('undo', at(45))
  assert.equal(previous.nodes[0].position.x, 44)
  assert.equal(undo.observe(at(99)), true)
  assert.equal(undo.step('redo', at(99)), undefined)
  undo.step('undo', at(99))
  undo.reset()
  assert.equal(undo.step('undo', graph()), undefined)
  assert.equal(undo.step('redo', graph()), undefined)
  assert.equal(undo.observe(graph([node('other')])), false)
})

test('undo shortcuts support Ctrl and Command while respecting composition and handled keys', () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const key = (key, flags) => undoShortcut({ key, [modifier]: true, ...flags })
    assert.equal(key('z'), 'undo')
    assert.equal(key('Z', { shiftKey: true }), 'redo')
    assert.equal(key('y'), 'redo')
    assert.equal(key('y', { shiftKey: true }), undefined)
    for (const flag of ['altKey', 'defaultPrevented', 'isComposing']) assert.equal(key('z', { [flag]: true }), undefined)
  }
  assert.equal(undoShortcut({ key: 'z' }), undefined)
  assert.equal(undoShortcut({ key: 's', ctrlKey: true }), undefined)
})
