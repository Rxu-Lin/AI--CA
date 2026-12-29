import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { apiMartVideoModels } from '../src/apiMartVideoModels.ts'

const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const names = ['reuseVersion', 'findFreeWorkflowNodePosition', 'getAbsoluteNodePosition', 'getWorkflowNodeSize',
  'numericNodeDimension', 'referenceFramePixels', 'mediaCardWidth', 'parseImageSize', 'findApiMartVideoModel']
const handlers = []
function collect(ast) {
  if (ts.isFunctionDeclaration(ast) && names.includes(ast.name?.text)) handlers.push(ast.getText(app))
  ts.forEachChild(ast, collect)
}
collect(app)
const code = ts.transpileModule(handlers.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText

const box = (id, x, y, width, height) => ({ id, position: { x, y }, measured: { width, height }, data: { kind: 'image' } })

function reuse(kind, { obstacles = [], inputs = [], grouped = true } = {}) {
  const parent = box('group', 720, 160, 500, 440)
  const source = { ...box('output', 36, 58, 429, 341), parentId: parent.id, selected: true, data: { kind } }
  if (!grouped) {
    delete source.parentId
    source.position = { x: 756, y: 218 }
  }
  const nodes = [source, ...(grouped ? [parent] : []), ...obstacles]
  let counter = 0
  const version = { type: kind, size: '1920x1080', model: kind === 'video' ? 'seedance-2.5' : 'mock',
    recipe: { provider: 'mock', inputs: [] } }
  const ctx = vm.createContext({
    nodes, edges: [], apiMartVideoModels, apiConfig: { mode: 'mock' }, id: prefix => prefix + ++counter,
    nodeImageConfig: () => ({ model: 'mock', mode: 'mock' }), normalizeLightDirection: () => undefined,
    versionsByNode: new Map([[source.id, { items: [version] }]]),
    resolveRecipeInputs: () => ({ inputs, missing: [] }),
    setNodes(fn) { ctx.nodes = fn(ctx.nodes) }, setEdges(fn) { ctx.edges = fn(ctx.edges) },
    setSelectedNodeId(id) { ctx.selected = id }, setToast() {}, markDirty() {},
  })
  vm.runInContext(code, ctx)
  ctx.reuseVersion(source.id, 0)
  const target = ctx.nodes.at(-1)
  assert.equal(target.id, ctx.selected)
  assert.equal(target.parentId, undefined)
  assert.equal(target.position.y, 218)
  return { target, snapshots: ctx.nodes.slice(nodes.length, -1), ctx }
}

test('reuse starts immediately right of the measured card, keeping labels clear of groups and neighbours', () => {
  for (const kind of ['image', 'video']) {
    assert.equal(reuse(kind, { grouped: false }).target.position.x, 756 + 429 + 110)
    assert.equal(reuse(kind).target.position.x, 720 + 500 + 110)
    const obstacles = [box('occupied', 1261, 218, 312, 341)]
    assert.equal(reuse(kind, { obstacles }).target.position.x, 1261 + 312 + 110)
  }
})

test('old image and portrait video references avoid other cards without pushing the generator away', () => {
  const inputs = ['image', 'video'].map(type => ({
    source: { id: type, data: { title: type } }, handle: type + '-1', version: 1,
    snapshot: { type, size: '1080x1920', url: '/old-' + type },
  }))
  const obstacle = box('occupied-above', 850, -254, 312, 288)
  const { target, snapshots, ctx } = reuse('video', { inputs, obstacles: [obstacle] })
  assert.equal(target.position.x, 720 + 500 + 110)
  assert.equal(snapshots.length, 2)
  for (const [index, copy] of snapshots.entries()) {
    const bounds = ctx.getWorkflowNodeSize(copy)
    const next = snapshots[index + 1] ?? obstacle
    assert.ok(bounds.height > 600)
    assert.ok(copy.position.y + bounds.height + 38 <= next.position.y)
    assert.ok(copy.position.x + bounds.width < target.position.x)
    assert.equal(ctx.edges[index].source, copy.id)
    assert.equal(ctx.edges[index].target, target.id)
    assert.equal(ctx.edges[index].targetHandle, inputs[index].handle)
  }
})
