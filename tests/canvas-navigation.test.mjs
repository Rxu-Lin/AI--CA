import test from 'node:test'
import assert from 'node:assert/strict'
import { indexCanvas, navigationKey, searchCanvas } from '../src/canvasSearch.ts'
import { frameActiveTools } from '../src/toolViewport.ts'

const sample = [
  { id: 'group', data: { kind: 'group', title: '春季海报' } },
  { id: 'ref', parentId: 'group', data: { kind: 'reference', title: '参考图', sourceName: '瓶身 2026.png' } },
  { id: 'gen', parentId: 'group', data: { kind: 'image', title: '精修', model: 'nano-banana', prompt: '柔光，瓶身保持原样' } },
  { id: 'motion', data: { kind: 'video', title: '视频生成', model: 'seedance-2.5', generationPrompt: '摇镜头' } },
]
const lookup = indexCanvas(sample, model => model === 'nano-banana' ? 'Nano Banana Pro' : 'Seedance 2.5')
const search = q => searchCanvas(lookup, q).map(n => n.id)
test('search combines project-specific names, groups, prompts and model aliases', () => {
  assert.deepEqual(search('瓶身'), ['ref', 'gen'])
  assert.deepEqual(search('春季 2026'), ['ref'])
  assert.deepEqual(search('ＮＡＮＯbanana pro 柔光'), ['gen'])
  assert.deepEqual(search('SeEdance25 摇镜头'), ['motion'])
  assert.deepEqual(search('精修'), ['gen'])
  assert.deepEqual(search('  '), sample.map(n => n.id))
  assert.deepEqual(search('未知'), [])
})
test('opening search and focusing selection respect keyboard modifiers and IME', () => {
  assert.equal(navigationKey({ key: 'f', ctrlKey: true }), 'search')
  assert.equal(navigationKey({ key: 'F', metaKey: true }), 'search')
  assert.equal(navigationKey({ key: 'F', shiftKey: true }), 'focus')
  for (const extra of [{ isComposing: true }, { altKey: true }, { shiftKey: true }, { defaultPrevented: true }])
    assert.equal(navigationKey({ key: 'f', ctrlKey: true, ...extra }), undefined)
})
test('floating tools reserve screen space around a tall result at small viewport sizes', () => {
  for (const w of [800,1280,1920]) {
    const screen = { top: 52, left: 0, width: w, height: 668 }
    const view = { x: 40, y: 40, zoom: .9 }
    const card = { left: w - 100, top: 245, width: 297, height: 604.8 }
    const panel = { width: 560, height: 292 }, tools = { width: 680, height: 44 }
    const next = frameActiveTools(view, screen, card, panel, tools)
    const x = next.x + (card.left - view.x) / view.zoom * next.zoom
    const y = next.y + (card.top - screen.top - view.y) / view.zoom * next.zoom
    const center = x + 165 * next.zoom
    assert.ok(y >= 62.99 && y + 672 * next.zoom + panel.height + 12 <= screen.height - 75)
    assert.ok(center - tools.width / 2 >= 10 && center + tools.width / 2 < w)
    assert.equal(frameActiveTools(next, screen, { left: x, top: y + 52, width: 330 * next.zoom, height: 672 * next.zoom }, panel, tools), undefined)
  }
})
test('an already visible node does not move the viewport', () => {
  const view = { x: 30, y: 20, zoom: .6 }
  assert.equal(frameActiveTools(view, { left: 0, top: 60, width: 1280, height: 660 },
    { left: 365, top: 150, width: 198, height: 185 }, { width: 560, height: 260 }), undefined)
})
test('quick start centres the reference and full parameter panel between the left rail and the right edge', () => {
  for (const [screenWidth, rail, header] of [[800, 100, 96], [1280, 136, 52], [1920, 136, 52]]) {
    const screen = { left: 0, top: header, width: screenWidth, height: 720 - header }
    const view = { x: 0, y: 0, zoom: 1 }
    const reference = { left: 40, top: header + 32, width: 312, height: 388 }
    const card = { left: 560, top: header + 60, width: 330, height: 364 }
    const panel = { width: 560, height: 307 }
    const next = frameActiveTools(view, screen, card, panel, undefined, { reference, rail })
    const left = next.x + reference.left * next.zoom
    const right = next.x + (card.left + card.width / 2) * next.zoom + panel.width / 2
    assert.ok(left >= rail + 11 && right <= screenWidth - 11)
    assert.ok(Math.abs(left - rail - (screenWidth - right)) < 1)
    assert.ok(next.y + 32 * next.zoom >= 11)
    assert.ok(next.y + (60 + card.height) * next.zoom + 12 + panel.height <= screen.height - 75)
    assert.ok(next.zoom > .5)
  }
})
