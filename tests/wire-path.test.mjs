import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, Path2D } from '@napi-rs/canvas'
import { wirePath } from '../src/wirePath.ts'

const ports = (dx, dy) => ({
  sourceX: 120 - dx, sourceY: 70 - dy, sourcePosition: 'right',
  targetX: 120, targetY: 70, targetPosition: 'left',
})

function trace(dx, dy) {
  const [path, x, y] = wirePath(ports(dx, dy))
  const ctx = createCanvas(140, 100).getContext('2d')
  const wire = new Path2D(path)
  ctx.lineWidth = 2
  ctx.stroke(wire)
  assert.ok(ctx.isPointInStroke(wire, x, y), 'disconnect action stays on the wire')
  assert.ok(x <= 8 || y <= 31 || y >= 75, 'disconnect action clears the input label')
  return ctx
}

test('connected curves leave a horizontal run below the full input label', () => {
  for (const dx of [145, 211, 620.5]) {
    for (const dy of [-480.25, 0, 69, 560]) {
      const ctx = trace(dx, dy)
      const area = ctx.getImageData(20, 45, 84, 17)
      assert.equal(area.data.some(channel => channel !== 0), false)
      const line = ctx.getImageData(15, 70, 105, 1)
      assert.ok(line.data.every((value, i) => i % 4 !== 3 || value > 0))
    }
  }
})

test('tight, stacked and reverse connections keep a reachable disconnect action', () => {
  for (const dx of [-480, -55, 0, 36, 72, 104, 120]) {
    for (const dy of [-230, -24, 0, 21, 64, 140]) trace(dx, dy)
  }
})

test('the free drag line ends at the pointer without a reserved label segment', () => {
  const [path] = wirePath(ports(300, 90), false)
  assert.match(path, /120[, ]70$/)
  assert.doesNotMatch(path, /H/)
})
