import assert from 'node:assert/strict'
import test from 'node:test'
import { fitView, initialComparison, linkComparisonPlayers, maxZoom, panView, selectComparison, zoomView } from '../src/versionComparison.ts'
import { versionMenuPlacement } from '../src/versionMenuPlacement.ts'

test('two panels open on output and viewed versions even when media URLs repeat', () => {
  const items = [{ url: '/red' }, { url: '/blue' }, { url: '/red' }]
  assert.deepEqual(initialComparison({ items, outputIndex: 2, viewedIndex: 0 }), [2, 0])
  assert.deepEqual(initialComparison({ items, outputIndex: 1, viewedIndex: 1 }), [0, 1])
  assert.deepEqual(initialComparison({ items, outputIndex: 0, viewedIndex: 0 }), [1, 0])
  assert.deepEqual(initialComparison({ items, outputIndex: -1, viewedIndex: 2 }), [1, 2])
})

test('choosing the opposite version swaps sides without changing the node or mutating the pair', () => {
  const pair = Object.freeze([2, 0])
  assert.deepEqual(selectComparison(pair, 0, 0), [0, 2])
  assert.deepEqual(selectComparison(pair, 1, 2), [0, 2])
  assert.deepEqual(selectComparison(pair, 1, 1), [2, 1])
  assert.deepEqual(selectComparison(pair, 0, 1), [1, 0])
})

test('zooming around a detail keeps its normalized position across differently sized images', () => {
  const point = { x: .8, y: .15 }
  const view = zoomView(fitView, 4, point)
  for (const [w, h] of [[960, 540], [300, 400], [640, 640]]) {
    assert.ok(Math.abs((point.x - view.x) * view.scale * w + w / 2 - point.x * w) < 1e-9)
    assert.ok(Math.abs((point.y - view.y) * view.scale * h + h / 2 - point.y * h) < 1e-9)
  }
  assert.deepEqual(zoomView(view, .25, point), fitView)
})

test('synchronized panning, reset and zoom cannot lose the image beyond the frame', () => {
  const zoom = zoomView(fitView, 100)
  assert.equal(zoom.scale, maxZoom)
  const pan = panView(zoom, .05, -.1)
  assert.deepEqual(pan, { x: .45, y: .6, scale: maxZoom })
  const edge = panView(pan, -10, 15)
  assert.equal(edge.x, 1 - .5 / maxZoom)
  assert.equal(edge.y, .5 / maxZoom)
  assert.deepEqual(zoomView(edge, .001), fitView)
  assert.deepEqual(panView(fitView, .6, .9), fitView)
})

test('version dropdown stays in the visible canvas when near edges or beside the assistant', () => {
  const canvas = { left: 0, right: 850, top: 52, bottom: 720 }
  const nearTop = versionMenuPlacement({ left: 740, top: 90, bottom: 119 }, canvas, 460)
  assert.equal(nearTop.down, true)
  assert.equal(740 + nearTop.offset + nearTop.width, 838)
  assert.equal(nearTop.maxHeight, 320)
  const nearBottom = versionMenuPlacement({ left: -15, top: 660, bottom: 685 }, canvas, 460)
  assert.equal(nearBottom.down, false)
  assert.equal(-15 + nearBottom.offset, 12)
  const small = versionMenuPlacement({ left: 125, top: 209, bottom: 233 }, { ...canvas, right: 360, bottom: 415 }, 250)
  assert.equal(small.width, 336)
  assert.equal(small.down, true)
  assert.equal(small.maxHeight, 164)
})

test('comparison transport resets retained media, corrects drift, stops on either end, and unlinks on close', () => {
  const player = duration => Object.assign(new EventTarget(), {
    duration, currentTime: 1.5, paused: false, pause() { this.paused = true },
  })
  const a = player(10), b = player(NaN)
  const state = {}
  const unlink = linkComparisonPlayers(a, b, {
    duration: seconds => { state.duration = seconds },
    time: seconds => { state.time = seconds },
    stopped: () => { state.stopped = true },
  })
  assert.deepEqual([a.currentTime, b.currentTime, state.duration], [0, 0, 0])
  b.duration = 5
  b.dispatchEvent(new Event('durationchange'))
  assert.equal(state.duration, 5)
  a.currentTime = 2
  a.dispatchEvent(new Event('timeupdate'))
  assert.equal(b.currentTime, 2)
  b.currentTime = 2.06
  a.dispatchEvent(new Event('timeupdate'))
  assert.equal(b.currentTime, 2.06)
  b.dispatchEvent(new Event('ended'))
  assert.ok(a.paused && b.paused && state.stopped)
  unlink()
  b.dispatchEvent(new Event('error'))
  a.currentTime = 4
  a.dispatchEvent(new Event('timeupdate'))
  assert.deepEqual(state, { duration: 5, time: 2, stopped: true })
})
