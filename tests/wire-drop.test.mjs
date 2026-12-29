import test from 'node:test'
import assert from 'node:assert/strict'
import { wireError, wireInputError, wirePair } from '../src/wireDrop.ts'

const from = { type: 'source', nodeId: 'ref', id: 'output' }
const to = { type: 'target', nodeId: 'gen', id: 'image-1' }
const pair = wirePair(from, to)
const photo = { kind: 'reference' }
const video = { kind: 'video' }

test('dragging from either end and clicking two ports describe the same wire', () => {
  assert.deepEqual(wirePair(to, from), pair)
  assert.equal(wirePair(from, { ...from, nodeId: 'other' }), null)
  assert.equal(wirePair(to, { ...to, nodeId: 'other' }), null)
  assert.equal(wireError(pair, photo, video, [], 'image'), null)
  assert.match(wireError({ ...pair, source: pair.target }, video, video, [], 'video'), /同一节点/)
})

test('occupied inputs and duplicate references cannot overwrite or append a wire', () => {
  const incoming = Object.freeze([pair])
  assert.match(wireError({ ...pair, source: 'other' }, photo, video, incoming, 'image'), /已有连线/)
  const next = { ...pair, targetHandle: 'image-2' }
  assert.match(wireError(next, photo, video, incoming, 'image'), /已连接/)
  assert.equal(wireError({ ...next, source: 'other' }, photo, video, incoming, 'image'), null)
  assert.match(wireInputError(video, 'image-1', incoming), /已有连线/)
})

test('generated videos and uploaded videos can only connect to video inputs', () => {
  const movie = { ...pair, targetHandle: 'video-1' }
  for (const source of [video, { kind: 'video-reference' }]) {
    assert.match(wireError(pair, source, video, [], 'image'), /Video/)
    assert.equal(wireError(movie, source, video, [], 'video'), null)
  }
  assert.match(wireError(movie, photo, video, [], 'video'), /Video/)
})

test('locked edits and unfinished outpaints are unavailable for new wires', () => {
  assert.match(wireInputError({ ...video, seedanceEditNode: true }, 'video-1', []), /原片/)
  assert.match(wireInputError({ kind: 'outpaint', status: 'generating' }, 'image', []), /扩图/)
  assert.match(wireError(pair, { kind: 'outpaint' }, video, [], 'image'), /扩图/)
  assert.equal(wireError(pair, { kind: 'outpaint', imageUrl: 'result' }, video, [], 'image'), null)
})
