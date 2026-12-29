import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { includeCurrentResults, indexResultVersions, nodeResultVersions, versionsAfterDeletion, withoutVersionRecord } from '../src/resultVersions.ts'
import { collectResultAssets } from '../src/resultAssets.ts'
import { CanvasUndo } from '../src/canvasUndo.ts'
import { emptyFineDraft, fineDraftForVersion, withFineDraft, withoutFineDraftVersion, mapFineDraftImages } from '../src/fineLayerDocument.ts'

// Exercise the real handlers against two distinct versions without contacting a provider.
const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const handlers = ['imageToolSource', 'openImageTool', 'submitElementEdit', 'submitMultiAngle', 'saveFineLayerDraft', 'normalizeImportedProject', 'confirmDeleteVersion']
const functions = []
function collect(ast) {
  if (ts.isFunctionDeclaration(ast) && handlers.includes(ast.name?.text)) functions.push(ast.getText(app))
  ts.forEachChild(ast, collect)
}
collect(app)
const code = ts.transpileModule(functions.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText

function fixture() {
  const node = { id: 'photo', position: { x: 0, y: 0 }, data: { kind: 'image', status: 'done', imageUrl: '/v2.png' } }
  const history = [2, 1].map(v => ({ id: node.id, status: '成功', imageUrl: '/v' + v + '.png', prompt: 'prompt ' + v }))
  const versions = nodeResultVersions(node, indexResultVersions(history), { count: 2, index: 0 })
  const apiConfig = { mode: 'mock', model: 'local' }
  const models = [{ id: 'local', resolutions: ['1K'], defaultResolution: '1K' }]
  const ctx = vm.createContext({
    nodes: [node], edges: [], versionsByNode: new Map([[node.id, versions]]),
    generationProjectRef: { current: 0 }, imageToolOpening: { current: 0 },
    imageAsDataUrl: async url => 'pixels:' + url, setToast: assert.fail,
    apiConfig, defaultApiConfig: apiConfig, nodeImageConfig: () => apiConfig,
    providerImageModels: () => models, referenceEditModels: () => models, imageProviderForMode: () => undefined,
    setElementEditSession(v) { ctx.elementEditSession = v }, setMultiAngleSession(v) { ctx.multiAngleSession = v },
    setLayerSplitSession(v) { ctx.layerSplitSession = v }, setUpscaleSession(v) { ctx.upscaleSession = v },
    setNodes(fn) { ctx.nodes = fn(ctx.nodes) }, setEdges(fn) { ctx.edges = fn(ctx.edges) },
    id: value => value, findImageResultPosition: () => node.position, getAbsoluteNodePosition: () => node.position,
    getWorkflowNodeSize: () => ({ width: 340 }), nearestAspectRatioOption: () => ({ size: '1024x1024' }),
    imageInputHandlePrefix: 'image-', normalizeImageInputEdges: edges => edges, defaultLightDirection: {},
    window: { setTimeout() {} }, markDirty() {}, setSelectedNodeId() {}, withFineDraft,
    history, includeCurrentResults, indexResultVersions, nodeResultVersions, migrateSavedImageSettings() {},
    cleanNode: n => structuredClone(n), cleanEdge: item => item, migrateLegacyPromptNodes: (nodes, edges) => ({ nodes, edges }),
    executeElementEditGeneration: (_, url) => { ctx.request = url },
    executeMultiAngleGeneration: (_, url) => { ctx.request = url },
  })
  vm.runInContext(code, ctx)
  return { ctx, node, versions }
}

test('the four editors bind the viewed image while connections keep the committed one', async () => {
  const { ctx, node, versions } = fixture()
  await ctx.openImageTool(node.id, 'element')
  await ctx.openImageTool(node.id, 'angle')
  await ctx.openImageTool(node.id, 'layers')
  await ctx.openImageTool(node.id, 'upscale')
  for (const session of [ctx.elementEditSession, ctx.multiAngleSession, ctx.layerSplitSession, ctx.upscaleSession]) {
    assert.equal(session.sourceImageUrl, 'pixels:/v1.png')
    assert.equal(session.sourceVersion, 1)
    assert.equal(session.sourcePrompt, 'prompt 1')
  }
  assert.equal(versions.outputIndex, 1)
  assert.equal(node.data.imageUrl, '/v2.png')
})

for (const tool of ['element', 'angle']) {
  test(tool + ' submits the editor snapshot even if the preview changes during image loading', async () => {
    const { ctx, node, versions } = fixture()
    const opening = ctx.openImageTool(node.id, tool)
    versions.viewedIndex = 1
    await opening
    const input = { prompt: 'edit', modelId: 'local', sourceWidth: 400, sourceHeight: 640, operations: [{ maskUrl: '/mask' }] }
    ctx.setToast = () => {}
    if (tool === 'element') await ctx.submitElementEdit(input)
    else await ctx.submitMultiAngle(input)
    assert.equal(ctx.request, 'pixels:/v1.png')
    assert.equal(ctx.nodes[0].data.imageUrl, '/v2.png')
    assert.equal(ctx.nodes[1].data.sourceImageUrl, '/v1.png')
    assert.equal(ctx.edges[0].source, node.id)
    assert.equal(ctx.edges[0].target, ctx.nodes[1].id)
  })
}

test('a reference edits its own image and existing layer and upscale jobs retain their original input', () => {
  const { ctx, node, versions } = fixture()
  const ref = { data: { kind: 'reference', imageUrl: '/ref.png' } }
  assert.equal(ctx.imageToolSource(ref, undefined, 'layers').sourceUrl, '/ref.png')
  for (const key of ['layerDocument', 'layerSplitJob', 'upscaleJob']) {
    const special = { data: { ...node.data, [key]: {}, sourceImageUrl: '/job-input.png' } }
    const target = ctx.imageToolSource(special, versions, key === 'upscaleJob' ? 'upscale' : 'layers')
    assert.equal(target.sourceUrl, '/job-input.png')
    assert.equal(target.sourceVersion, undefined)
    assert.equal(ctx.imageToolSource(special, versions, 'element').sourceUrl, '/v1.png')
  }
})

test('fine-layer drafts, pending work and packaged masks are isolated, cleared and renumbered per version', async () => {
  const { ctx, node, versions } = fixture()
  const first = { ...emptyFineDraft(), maskUrl: 'first' }
  const second = { ...emptyFineDraft(), pending: { requestId: 'paid', imageUrl: 'second' } }
  await ctx.openImageTool(node.id, 'layers')
  ctx.saveFineLayerDraft(first)
  versions.viewedIndex = 1
  await ctx.openImageTool(node.id, 'layers')
  assert.equal(fineDraftForVersion(ctx.nodes[0].data.fineLayerDraft, 2), undefined)
  ctx.saveFineLayerDraft(second)
  const drafts = ctx.nodes[0].data.fineLayerDraft
  assert.equal(fineDraftForVersion(drafts, 1), first)
  assert.equal(fineDraftForVersion(drafts, 2), second)
  ctx.saveFineLayerDraft(undefined)
  assert.equal(fineDraftForVersion(ctx.nodes[0].data.fineLayerDraft, 1), first)
  const packed = await mapFineDraftImages(drafts, async url => 'images/' + url)
  assert.equal(fineDraftForVersion(packed, 1).maskUrl, 'images/first')
  const remaining = withoutFineDraftVersion(packed, 1)
  assert.equal(fineDraftForVersion(remaining, 1).pending.requestId, 'paid')
  assert.equal(fineDraftForVersion(remaining, 1).pending.imageUrl, 'images/second')
  assert.equal(fineDraftForVersion(remaining, 2), undefined)
  assert.equal(withoutFineDraftVersion(remaining, 1), undefined)
})

test('a legacy draft opens on its committed output and deletion only releases the removed draft', async () => {
  const { ctx, node, versions } = fixture()
  const keep = 'blob:http://localhost/keep', discard = 'blob:http://localhost/discard'
  node.data.fineLayerDraft = { ...emptyFineDraft(), maskUrl: keep }
  const project = ctx.normalizeImportedProject({ version: 3, nodes: [node], edges: [], history: ctx.history })
  const store = project.nodes[0].data.fineLayerDraft
  assert.equal(fineDraftForVersion(store, 1), undefined)
  assert.equal(fineDraftForVersion(store, 2).maskUrl, keep)
  node.data.fineLayerDraft = withFineDraft(store, 1, { ...emptyFineDraft(), maskUrl: discard })
  const removed = []
  Object.assign(ctx, {
    versionsAfterDeletion, withoutVersionRecord, withoutFineDraftVersion, collectResultAssets, undoLog: new CanvasUndo(),
    versionDeletion: { nodeId: node.id, index: 0, version: versions.items[0] }, mediaClipboard: null, resultPreview: null,
    setHistory(fn) { ctx.history = fn(ctx.history) }, setVersionDeletion() {}, setVersionChoices() {},
    location: { origin: 'http://localhost' }, localMediaCleanup: false,
    sketchSession: null, elementEditSession: null, multiAngleSession: null, layerSplitSession: null, upscaleSession: null,
    videoEditSession: null, videoFinal: null, deleteUnusedAsset: url => removed.push(url),
  })
  await ctx.confirmDeleteVersion()
  assert.deepEqual(removed, [discard])
  assert.equal(fineDraftForVersion(ctx.nodes[0].data.fineLayerDraft, 1).maskUrl, keep)
})
