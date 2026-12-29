import test from 'node:test'
import assert from 'node:assert/strict'
import { wireActivity, disconnectNotice } from '../src/wireActivity.ts'
import { loopTravelMs } from '../src/wireTiming.ts'

const nodes = ['a', 'b', 'c', 'd'].map((id, i) => ({
  id, data: { kind: ['reference', 'reference', 'image', 'video'][i], title: id },
}))
const edges = [
  { id: 'first', source: 'a', target: 'c', targetHandle: 'image-1' },
  { id: 'second', source: 'b', target: 'c', targetHandle: 'image-2' },
  { id: 'out', source: 'c', target: 'd', targetHandle: 'image-1' },
]
const modes = activity => [...activity.modes.values()]

test('resting wires are static, selecting the generator staggers all directly attached wires', () => {
  assert.deepEqual(modes(wireActivity(nodes, edges, null)), ['idle', 'idle', 'idle'])
  const active = wireActivity(nodes, edges, 'c')
  assert.deepEqual(modes(active), ['on', 'on', 'on'])
  assert.deepEqual([...active.offsets.values()], [0, .45, .9])
  assert.equal(active.inputs.get('c').get('image-2').source, 'b')
  assert.deepEqual(modes(wireActivity(nodes, edges, 'd')), ['idle', 'idle', 'on'])
  assert.deepEqual([150, 600, 1200].map(loopTravelMs), [3000, 4000, 4400])
})

test('tracing a wire or its reference takes precedence, then restores generator selection', () => {
  const byWire = wireActivity(nodes, edges, 'c', { edge: 'first' })
  assert.deepEqual(modes(byWire), ['hot', 'quiet', 'quiet'])
  assert.deepEqual([...byWire.active], ['a', 'c'])
  assert.deepEqual([...byWire.muted], ['b'])
  assert.deepEqual([...byWire.outputs], ['a'])
  assert.deepEqual(wireActivity(nodes, edges, 'c', { source: 'a' }), byWire)
  assert.deepEqual(wireActivity(nodes, edges, 'a'), byWire)
  assert.deepEqual(modes(wireActivity(nodes, edges.slice(1), 'c', { edge: 'first' })), ['on', 'on'])
})

test('picking a wire only highlights that path and disconnection identifies the reassigned input', () => {
  const picked = [{ ...edges[0], selected: true }, ...edges.slice(1)]
  assert.deepEqual(modes(wireActivity(nodes, picked, null)), ['hot', 'quiet', 'quiet'])
  const after = [{ ...edges[1], targetHandle: 'image-1' }, edges[2]]
  const notice = disconnectNotice([edges[0]], edges, after, new Map(nodes.map(n => [n.id, n])))
  assert.match(notice, /a → Image 1。b 现为 Image 1。可撤销/)
})
