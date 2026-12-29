import test from 'node:test'
import { openAIModelIds } from '../src/openAIImages.ts'
import * as recovery from '../src/generationTaskRecovery.ts'
import { imageGenerationRecipe, resolveRecipeInputs, videoGenerationRecipe } from '../src/generationRecipe.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { apiMartNanoBanana3Model, imageModelForProvider, nanoBanana3Model, nearestFalAspectRatio, supportsTransparentPng } from '../src/falImageModels.ts'
import { apiMartVideoModels, videoCanvasSize } from '../src/apiMartVideoModels.ts'

const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const require = createRequire(import.meta.url)
const compile = (value) => ts.transpileModule(value, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
const promptModule = vm.createContext({ exports: {} })
vm.runInContext(compile(readFileSync(new URL('../src/workflowPrompts.ts', import.meta.url), 'utf8')), promptModule)
const { migrateLegacyPromptNodes, generationPromptText } = promptModule.exports
const mediaModule = vm.createContext({ exports: {} })
vm.runInContext(compile(readFileSync(new URL('../src/canvasMediaClipboard.ts', import.meta.url), 'utf8')), mediaModule)
const versionsModule = vm.createContext({ exports: {} })
vm.runInContext(compile(readFileSync(new URL('../src/resultVersions.ts', import.meta.url), 'utf8')), versionsModule)
const { includeCurrentResults, indexResultVersions, nodeResultVersions } = versionsModule.exports
const plain = (value) => JSON.parse(JSON.stringify(value))
const node = (id, kind, data = {}) => ({ id, type: 'workflow', position: { x: 10, y: 20 }, data: { kind, status: 'idle', ...data } })
const edge = (id, source, target, targetHandle) => ({ id, source, target, targetHandle, sourceHandle: 'output' })

function helpers(names, dependencies = {}) {
  const ast = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const functions = []
  function visit(value) {
    if (ts.isFunctionDeclaration(value) && names.includes(value.name?.text)) functions.push(value.getText(ast))
    ts.forEachChild(value, visit)
  }
  visit(ast)
  assert.equal(functions.length, names.length)
  const context = vm.createContext({ require, exports: {}, generationPromptText, videoCanvasSize, ...versionsModule.exports,
    ...recovery, imageGenerationRecipe, resolveRecipeInputs, videoGenerationRecipe,
    imageModelForProvider, apiMartNanoBanana3Model, nearestFalAspectRatio, supportsTransparentPng, ...dependencies })
  vm.runInContext(compile(functions.join('\n')), context)
  return context
}

test('shared legacy prompt migrates into image and video without changing saved source data', () => {
  const mention = { token: '@Image1', nodeId: 'ref', kind: 'image', label: '产品' }
  const nodes = [node('p', 'prompt', { prompt: '润色 @Image1', promptMentions: [mention] }), node('i', 'image'), node('v', 'video'), node('ref', 'reference')]
  const edges = [edge('pi', 'p', 'i', 'prompt'), edge('pv', 'p', 'v', 'prompt'), edge('ri', 'ref', 'i', 'image-1')]
  const before = JSON.stringify({ nodes, edges })
  const result = migrateLegacyPromptNodes(nodes, edges)
  assert.deepEqual(plain(result.nodes.map(value => value.id)), ['i', 'v', 'ref'])
  for (const id of ['i', 'v']) {
    const data = result.nodes.find(value => value.id === id).data
    assert.equal(data.prompt, '润色 @Image1')
    assert.deepEqual(plain(data.promptMentions), [mention])
  }
  assert.deepEqual(plain(result.edges), [edges[2]])
  assert.equal(JSON.stringify({ nodes, edges }), before)
  const restored = plain(result)
  const again = migrateLegacyPromptNodes(restored.nodes, restored.edges)
  assert.equal(again.nodes, restored.nodes)
  assert.equal(again.edges, restored.edges)
})

test('unconnected drafts become image nodes and inherited reference links survive migration', () => {
  const nodes = [node('draft', 'prompt', { prompt: '未使用草稿' }), node('p', 'prompt', { prompt: '主体' }), node('i', 'image', { prompt: '额外要求' }), node('ref', 'reference')]
  const edges = [edge('rp', 'ref', 'p', 'image'), edge('pi', 'p', 'i', 'prompt')]
  const result = migrateLegacyPromptNodes(nodes, edges)
  const draft = result.nodes.find(value => value.id === 'draft')
  assert.equal(draft.data.kind, 'image')
  assert.equal(draft.data.prompt, '未使用草稿')
  assert.deepEqual(plain(draft.position), { x: 10, y: 20 })
  assert.equal(result.nodes.find(value => value.id === 'i').data.prompt, '主体\n\n额外要求')
  assert.equal(result.edges.length, 1)
  assert.equal(result.edges[0].source, 'ref')
  assert.equal(result.edges[0].target, 'i')
  assert.equal(result.edges[0].targetHandle, 'image-1')
})

test('previous hidden generation text becomes editable and clearing it stays empty', () => {
  const old = [node('i', 'image', { prompt: '', generationPrompt: '旧灯光提示词' })]
  const result = migrateLegacyPromptNodes(old, [])
  assert.equal(result.nodes[0].data.prompt, '旧灯光提示词')
  const cleared = [{ ...result.nodes[0], data: { ...result.nodes[0].data, prompt: '', generationPrompt: '' } }]
  assert.equal(migrateLegacyPromptNodes(cleared, []).nodes, cleared)
  assert.equal(generationPromptText({ prompt: '', generationPrompt: 'previous' }), '')
})

const inputHelpers = ['imageInputHandleIndex', 'isImageInputHandle', 'videoInputHandleIndex', 'isVideoInputHandle', 'promptMentionOptionsForNode', 'promptContainsMentionToken', 'activePromptMentions', 'compilePromptMentions', 'promptWithReferenceImageOrder', 'promptWithReferenceVideoOrder']
const inputDependencies = { imageInputHandlePrefix: 'image-', videoInputHandlePrefix: 'video-' }

test('@ references belong to the current generation node and follow port order', () => {
  const context = helpers(inputHelpers, inputDependencies)
  const nodes = [node('i', 'image'), node('v', 'video'), node('a', 'reference', { imageUrl: '/a.png' }), node('b', 'reference', { imageUrl: '/b.png' }), node('clip', 'video-reference', { videoUrl: '/clip.mp4' })]
  const edges = [edge('bi', 'b', 'i', 'image-2'), edge('ai', 'a', 'i', 'image-1'), edge('cv', 'clip', 'v', 'video-1')]
  assert.deepEqual(plain(context.promptMentionOptionsForNode('i', nodes, edges).map(value => [value.token, value.nodeId])), [['@Image1', 'a'], ['@Image2', 'b']])
  assert.deepEqual(plain(context.promptMentionOptionsForNode('v', nodes, edges).map(value => [value.token, value.nodeId])), [['@Video1', 'clip']])
  // A bound first slot must not rewrite a manually typed two-digit slot before validation.
  const binding = { token: '@Image1', kind: 'image', nodeId: 'a' }
  assert.throws(() => context.compilePromptMentions('@Image1 @Image10', [binding], ['a'], []), /@Image10/)
})

function generationHarness(kind, prompt) {
  const requests = []
  const context = helpers([...inputHelpers, 'generateImageInNode', 'executeImageJob', 'generateVideoInNode', 'executeMartVideoJob', 'useVersionAsOutput',
    'referenceSizeInputUrl', 'referenceRequestSize', 'nodeImageConfig', 'providerImageModels'], {
    ...inputDependencies,
    versionsByNode: new Map(), generationProjectRef: { current: 0 },
    imageRuns: { current: new Map() }, videoRuns: { current: new Map() }, AbortController,
    nodes: [node('output', kind, { prompt, size: '1024x1024' })], edges: [], history: [],
    apiConfig: { mode: kind === 'video' ? 'apimart' : 'mock', model: 'mock-image', videoModel: 'test-video', imageSize: '1K', size: '1024x1024' },
    defaultApiConfig: { size: '1024x1024' },
    findApiMartVideoModel: () => ({ id: 'test-video', label: 'Video', resolutions: ['720p'], defaultResolution: '720p', minDuration: 1, maxDuration: 10, defaultDuration: 5, maxReferenceVideos: 2 }),
    normalizeLightDirection: () => ({ enabled: false }), promptWithLightDirection: value => value,
    setToast: message => { context.toast = message }, setIsGenerating() {},
    updateNodeData: (id, patch) => { context.nodes = context.nodes.map(value => value.id === id ? { ...value, data: { ...value.data, ...patch } } : value) },
    setHistory: update => { context.history = update(context.history) },
    requestGeneratedImage: async (...args) => { requests.push(args); return '/result.png' },
    requestGeneratedVideo: async (...args) => { requests.push(args); return '/result.mp4' },
  })
  return { context, requests }
}

test('element edit uses the chosen provider and model for the result, retaining the draft when the service is unavailable', async () => {
  const common = { id: 'gemini-3-pro-image-preview', label: 'Nano Banana Pro', resolutions: ['1K', '2K'], defaultResolution: '1K', maxReferenceImages: 14 }
  const martOnly = { ...common, id: 'midjourney-v8.2' }
  const source = node('source', 'image', { imageProvider: 'apimart', imageUrl: '/original.png', model: martOnly.id, imageSize: '2K' })
  const requests = []
  const ctx = helpers(['submitElementEdit', 'changeElementEditProvider', 'referenceEditModels', 'isApiMode',
    'nodeImageConfig', 'imageProviderForMode', 'providerImageModels'], {
    apiConfig: { mode: 'apimart', model: martOnly.id, imageSize: '1K', apiKey: 'mart-fixture', size: '1024x1024' },
    defaultApiConfig: { mode: 'mock', model: 'local-simulated' }, apiModePreset: mode => ({ mode }),
    apiMartModels: [common, martOnly], falImageModels: [common, { ...common, id: 'text-only', maxReferenceImages: 0 }],
    elementEditSession: { nodeId: source.id, provider: 'apimart', modelId: martOnly.id },
    falConfig: { ready: false }, falConfigReady: value => value.ready,
    nodes: [source], edges: [], id: prefix => prefix + '-test', getAbsoluteNodePosition: () => source.position,
    getWorkflowNodeSize: () => ({ width: 310 }), nearestAspectRatioOption: () => ({ size: '864x1536' }),
    defaultLightDirection: {}, imageInputHandlePrefix: 'image-', normalizeImageInputEdges: edges => edges,
    setElementEditSession: value => { ctx.elementEditSession = typeof value === 'function' ? value(ctx.elementEditSession) : value },
    setNodes: fn => { ctx.nodes = fn(ctx.nodes) }, setEdges: fn => { ctx.edges = fn(ctx.edges) },
    setSelectedNodeId() {}, markDirty() {}, setToast() {}, window: { setTimeout() {} },
    executeElementEditGeneration: (...args) => requests.push(args),
  })
  assert.deepEqual(plain(ctx.referenceEditModels('fal').map(m => m.id)), [common.id])
  ctx.changeElementEditProvider('fal')
  assert.equal(ctx.elementEditSession.modelId, common.id)
  ctx.changeElementEditProvider('apimart')
  assert.equal(ctx.elementEditSession.modelId, common.id)
  ctx.changeElementEditProvider('fal')
  const result = { sourceWidth: 1152, sourceHeight: 2048, operations: [{ prompt: '金色瓶盖', maskUrl: '/mask' }], prompt: '金色瓶盖' }
  await assert.rejects(ctx.submitElementEdit(result), /fal 专项服务/)
  assert.equal(ctx.nodes.length, 1)
  assert.equal(requests.length, 0)
  assert.equal(ctx.elementEditSession.provider, 'fal')
  ctx.falConfig.ready = true
  await ctx.submitElementEdit(result)
  const [output, original, operations, config] = requests[0]
  assert.equal(output.data.imageProvider, 'fal')
  assert.equal(output.data.model, common.id)
  assert.equal(output.data.size, '1152x2048')
  assert.deepEqual([config.mode, config.model, config.imageSize, config.size, config.apiKey], ['fal', common.id, '2K', '864x1536', ''])
  assert.equal(original, '/original.png')
  assert.equal(operations, result.operations)
  assert.deepEqual([ctx.edges[0].source, ctx.edges[0].target], ['source', output.id])
  assert.equal(ctx.nodes[0].data.model, martOnly.id)
  assert.equal(ctx.apiConfig.mode, 'apimart')
})

test('a canvas can run mixed image providers and serialize each node without copying credentials', async () => {
  const { context, requests } = generationHarness('image', '同一画布的两种生图服务')
  const model = { id: 'seedream-5-5', label: 'Seedream 5.5', defaultResolution: '2K', resolutions: ['1K', '2K'], maxReferenceImages: 10 }
  context.falImageModels = [model]
  context.apiMartModels = [model]
  const mart = { ...context.apiConfig, mode: 'apimart', endpoint: 'https://api.apimart.ai/v1/images/generations', apiKey: 'test-mart-key', model: model.id }
  context.apiConfig = mart
  context.apiModePreset = mode => ({ mode, model: model.id, imageSize: '2K' })
  context.readStoredApiProfile = mode => { assert.equal(mode, 'apimart'); return mart }
  Object.assign(context.nodes[0].data, { imageProvider: 'fal', model: model.id, imageSize: '2K' })
  context.nodes.push(node('mart', 'image', { prompt: '另一张', model: model.id, imageProvider: 'apimart' }))
  await context.generateImageInNode('output')
  context.apiConfig = { ...mart, mode: 'fal', endpoint: '', apiKey: '' }
  await context.generateImageInNode('mart')
  assert.deepEqual(requests.map(([, config]) => [config.mode, config.model, config.apiKey]), [
    ['fal', model.id, ''], ['apimart', model.id, 'test-mart-key'],
  ])
  const { cleanNode } = helpers(['cleanNode'])
  const saved = plain(context.nodes.map(cleanNode))
  assert.deepEqual(saved.map(n => n.data.imageProvider), ['fal', 'apimart'])
  assert.ok(saved.every(n => !('apiKey' in n.data) && !('endpoint' in n.data) && n.data.status === 'done'))
  assert.deepEqual(plain(context.history.map(item => item.recipe.provider)), ['apimart', 'fal'])
  assert.doesNotMatch(JSON.stringify(context.history), /test-mart-key|apiKey|endpoint/)
})

test('a fal node keeps the saved transparent PNG choice but omits it for unsupported models', async () => {
  const { context } = generationHarness('image', '透明底的产品')
  const other = { ...nanoBanana3Model, id: 'gemini-3-pro-image-preview' }
  context.falImageModels = [other, nanoBanana3Model]
  context.apiConfig = { ...context.apiConfig, mode: 'fal', model: other.id }
  const received = []
  const request = helpers(['requestGeneratedImage'], {
    nanoBanana3Model, requestFalImage: async payload => {
      received.push(plain(payload))
      return '/result.png'
    }, isLocalCanvas: () => true, cacheCanvasImage: async url => url,
  })
  context.requestGeneratedImage = request.requestGeneratedImage
  Object.assign(context.nodes[0].data, { imageProvider: 'fal', model: nanoBanana3Model.id, imageSize: '2K', transparentBackground: true })
  await context.generateImageInNode('output')
  const { cleanNode } = helpers(['cleanNode'])
  assert.equal(cleanNode(context.nodes[0]).data.transparentBackground, true)
  context.nodes[0].data.model = other.id
  await context.generateImageInNode('output')
  context.nodes[0].data.model = nanoBanana3Model.id
  context.nodes[0].data.transparentBackground = false
  await context.generateImageInNode('output')
  assert.deepEqual(received.map(p => [p.model, p.background, p.imageSize]), [
    [nanoBanana3Model.id, 'transparent', '2K'], [other.id, undefined, '2K'], [nanoBanana3Model.id, undefined, '2K'],
  ])
})

test('GPT Image 2.6 forwards transparent PNG only when enabled for each provider with or without references', async () => {
  const received = []
  const record = mode => async payload => {
    received.push({ mode, model: payload.model ?? payload.config.model, refs: payload.referenceImageUrls, background: payload.background })
    return '/result.png'
  }
  const { requestGeneratedImage } = helpers(['requestGeneratedImage', 'getValueByPath', 'imageFromResponse'], {
    requestOpenAIImage: record('openai'), requestFalImage: record('fal'),
    fetch: async (url, init) => {
      assert.equal(url, '/api/images/generate')
      await record('apimart')(JSON.parse(init.body))
      return Response.json({ data: [{ url: 'https://cdn.example/output.png' }] })
    },
    isLocalCanvas: () => true, cacheCanvasImage: async url => url,
  })
  for (const mode of ['apimart', 'fal', 'openai']) for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
    for (const refs of [[], ['https://cdn.example/source.png']]) for (const enabled of [true, false]) {
      await requestGeneratedImage('透明贴纸', { mode, model }, refs, undefined, enabled)
      assert.deepEqual(plain(received.pop()), plain({ mode, model, refs, background: enabled ? 'transparent' : undefined }))
    }
  }
})

test('Nano Banana 3 follows provider switches, isolates keys and applies transparency only to the selected model', async () => {
  const { context } = generationHarness('image', '透明产品')
  const other = { ...nanoBanana3Model, id: 'gemini-3-pro-image-preview' }
  context.apiMartModels = [other, apiMartNanoBanana3Model]
  context.falImageModels = [other, nanoBanana3Model]
  context.apiConfig = { ...context.apiConfig, mode: 'apimart', apiKey: 'mart-only', model: other.id }
  context.apiModePreset = mode => ({ mode })
  const requests = []
  const request = helpers(['requestGeneratedImage', 'getValueByPath', 'imageFromResponse'], {
    nanoBanana3Model, isLocalCanvas: () => true,
    fetch: async (url, init) => {
      assert.equal(url, '/api/images/generate')
      requests.push(JSON.parse(init.body))
      return Response.json({ data: [{ url: 'https://cdn.example/output.png' }] })
    },
  })
  context.requestGeneratedImage = request.requestGeneratedImage
  const data = { kind: 'image', model: nanoBanana3Model.id, imageProvider: 'apimart', imageSize: '2K', transparentBackground: true }
  Object.assign(context.nodes[0].data, data)
  await context.generateImageInNode('output')
  assert.equal(requests[0].config.model, apiMartNanoBanana3Model.id)
  assert.equal(requests[0].config.apiKey, 'mart-only')
  assert.equal(requests[0].background, 'transparent')
  assert.equal(context.referenceRequestSize(requests[0].config, 1250, 1000), '5:4')
  const fal = context.nodeImageConfig(context.apiConfig, { ...context.nodes[0].data, imageProvider: 'fal', imageSize: '8K' })
  assert.deepEqual([fal.model, fal.apiKey, fal.imageSize], [nanoBanana3Model.id, '', '2K'])
  context.nodes[0].data.transparentBackground = false
  await context.generateImageInNode('output')
  Object.assign(context.nodes[0].data, { model: other.id, transparentBackground: true })
  await context.generateImageInNode('output')
  assert.deepEqual(requests.map(r => r.background), ['transparent', undefined, undefined])
})

test('Reference Size follows Image 1 through replacement and keeps exact sizes on each output version', async () => {
  const { context, requests } = generationHarness('image', '产品摄影')
  context.nodes[0].data.followReferenceSize = true
  context.apiMartModels = [{ id: 'seedream-5-5', resolutions: ['1K', '2K'], defaultResolution: '2K', maxReferenceImages: 10 }]
  Object.assign(context.apiConfig, { mode: 'apimart', model: 'seedream-5-5' })
  context.apiConfig.imageSize = '2K'
  context.aspectRatioOptions = [{ value: '16:9', size: '1536x864' }, { value: '9:16', size: '864x1536' }]
  context.nodes.push(node('first', 'reference', { size: '1024x1024' }), node('second', 'reference', { imageUrl: '/other' }))
  context.edges = [edge('b', 'second', 'output', 'image-2'), edge('a', 'first', 'output', 'image-1')]
  context.readReferenceDimensions = async url => {
    assert.ok(['/portrait', '/landscape'].includes(url))
    return url === '/portrait' ? { width: 1200, height: 2132 } : { width: 2100, height: 1200 }
  }
  context.fitImageToExactSize = async (url, width, height, fit) => {
    assert.equal(fit, 'cover')
    return `${url}-${width}x${height}`
  }
  await context.generateImageInNode('output')
  assert.equal(requests.length, 0, 'empty Image 1 cannot borrow Image 2')
  for (const url of ['/portrait', '/landscape']) {
    context.nodes[1].data.imageUrl = url
    await context.generateImageInNode('output')
  }
  assert.deepEqual(requests.map(([, config]) => [config.size, config.imageSize]), [['864x1536', '2K'], ['1536x864', '2K']])
  assert.deepEqual(plain(context.history.map(v => [v.size, v.imageUrl])), [
    ['2100x1200', '/result.png-2100x1200'], ['1200x2132', '/result.png-1200x2132'],
  ])
  assert.equal(context.nodes[0].data.size, '2100x1200')
  assert.equal(context.nodes[0].data.followReferenceSize, true)
  context.readReferenceDimensions = async () => { throw new Error('解码失败') }
  await context.generateImageInNode('output')
  assert.equal(requests.length, 2)
  assert.equal(context.nodes[0].data.imageUrl, '/result.png-2100x1200')
})

test('exact-size cover centers the crop on each axis and skips resampling on an exact match', async () => {
  const image = { naturalWidth: 120, naturalHeight: 80 }
  const draws = []
  const canvas = {
    getContext: () => ({ drawImage: (_image, ...args) => draws.push(args) }),
    toDataURL: () => 'resized',
  }
  const { fitImageToExactSize } = helpers(['fitImageToExactSize'], {
    document: { createElement: () => canvas }, loadCanvasImage: async () => image,
    imageAsDataUrl: async url => url, cacheCanvasImage: async url => url,
  })
  assert.equal(await fitImageToExactSize('source', 120, 80, 'cover'), 'source')
  assert.equal(await fitImageToExactSize('source', 40, 80, 'cover'), 'resized')
  assert.equal(await fitImageToExactSize('source', 120, 40, 'cover'), 'resized')
  assert.deepEqual(draws, [[40, 0, 40, 80, 0, 0, 40, 80], [0, 20, 120, 40, 0, 0, 120, 40]])
  assert.deepEqual([canvas.width, canvas.height], [120, 40])
})

test('empty-canvas starters connect one reference and use the selected model and settings', () => {
  let sequence = 0
  const context = helpers(['addCanvasStarter', 'addReferenceImageStarter', 'addVideoStarter', 'addProductRetouchStarter', 'imageProviderForMode'], {
    ...inputDependencies,
    nodes: [], edges: [], productRetouchPrompt: '产品图精修',
    apiConfig: { model: 'seedream-5-5', videoModel: 'MiniMax-H3', size: '864x1536', imageSize: '2K' },
    defaultApiConfig: { size: '1024x1024' }, defaultLightDirection: { enabled: false },
    findApiMartVideoModel: id => {
      assert.equal(id, 'MiniMax-H3')
      return { defaultResolution: '2K', defaultDuration: 6 }
    },
    id: prefix => prefix + '-' + ++sequence,
    window: { innerWidth: 1280, innerHeight: 840, setTimeout: callback => callback() },
    setNodes: update => { context.nodes = update(context.nodes) },
    setEdges: update => { context.edges = update(context.edges) },
    setSelectedNodeId: id => { context.selectedNodeId = id },
    flowInstance: { screenToFlowPosition: () => ({ x: 720, y: 460 }), fitView() {} },
    setToast() {}, markDirty() {}, setShowPromptLibrary() {},
  })
  for (const [start, kind, prompt] of [
    ['addReferenceImageStarter', 'image', ''],
    ['addVideoStarter', 'video', ''],
    ['addProductRetouchStarter', 'image', context.productRetouchPrompt],
  ]) {
    context.nodes = []
    context.edges = []
    context[start]()
    const [reference, output] = context.nodes
    assert.deepEqual(plain(context.nodes.map(n => n.data.kind)), ['reference', kind])
    assert.equal(output.id, context.selectedNodeId)
    assert.equal(output.data.prompt, prompt)
    assert.equal(output.data.size, context.apiConfig.size)
    assert.equal(output.data.referenceRequirements, undefined)
    assert.equal(output.data.model, kind === 'video' ? context.apiConfig.videoModel : context.apiConfig.model)
    if (kind === 'video') {
      assert.equal(output.data.videoResolution, '2K')
      assert.equal(output.data.videoDuration, 6)
    } else {
      assert.equal(output.data.imageSize, '2K')
      assert.equal(reference.data.lightDirection.enabled, start === 'addProductRetouchStarter')
    }
    assert.equal(context.edges.length, 1)
    assert.deepEqual(plain(context.edges[0]), edge(context.edges[0].id, reference.id, output.id, 'image-1'))
  }
})

test('HappyWan canvas uses numbered media in port order, accepts media alone, and validates clip durations', async () => {
  const { context, requests } = generationHarness('video', '@Image2 跟随 @Video1，保留 @Image1')
  context.findApiMartVideoModel = id => apiMartVideoModels.find(model => model.id === id)
  Object.assign(context.nodes[0].data, { model: 'happywan-prime', size: '2016x864' })
  context.nodes.push(node('a', 'reference', { imageUrl: '/a.png' }), node('b', 'reference', { imageUrl: '/b.png' }),
    node('clip', 'video-reference', { videoUrl: '/clip.mp4', videoDurationSeconds: 40 }))
  context.edges = [edge('b', 'b', 'output', 'image-2'), edge('clip', 'clip', 'output', 'video-1'), edge('a', 'a', 'output', 'image-1')]
  await context.generateVideoInNode('output')
  assert.equal(requests[0][0], '图2 跟随 视频1，保留 图1')
  assert.equal(requests[0][1].videoModel, 'happywan-prime')
  assert.equal(requests[0][1].size, '2016x864')
  assert.deepEqual(plain(requests[0].slice(2, 4)), [['/a.png', '/b.png'], ['/clip.mp4']])
  assert.equal(typeof requests[0][4].accepted, 'function')
  assert.equal(context.history[0].model, 'happywan-prime')
  context.nodes[0].data.prompt = ''
  await context.generateVideoInNode('output')
  assert.equal(requests[1][0], '')
  context.nodes.push(node('second', 'video-reference', { videoUrl: '/second.mp4', videoDurationSeconds: 6 }))
  context.edges.push(edge('second', 'second', 'output', 'video-2'))
  await context.generateVideoInNode('output')
  assert.match(context.nodes[0].data.error, /45 秒/)
  context.nodes.at(-1).data.videoDurationSeconds = 1
  await context.generateVideoInNode('output')
  assert.match(context.nodes[0].data.error, /至少需要 2 秒/)
  assert.equal(requests.length, 2)
})

test('saved video nodes still enforce their stored image and video requirements', async () => {
  const { context, requests } = generationHarness('video', '使用已连接的参考素材')
  context.nodes[0].data.referenceRequirements = { images: 1, videos: 1 }
  context.nodes.push(node('photo', 'reference', { imageUrl: '/photo.png' }), node('clip', 'video-reference', { videoUrl: '/clip.mp4' }))
  const photoEdge = edge('a', 'photo', 'output', 'image-1')
  const clipEdge = edge('b', 'clip', 'output', 'video-1')

  for (const singleEdge of [photoEdge, clipEdge]) {
    context.edges = [singleEdge]
    await context.generateVideoInNode('output')
    assert.equal(requests.length, 0)
    assert.match(context.nodes[0].data.error, /1 张参考图和 1 个参考视频/)
  }

  context.edges = [photoEdge, clipEdge]
  await context.generateVideoInNode('output')
  assert.equal(requests.length, 1)
  assert.deepEqual(plain(requests[0].slice(2, 4)), [['/photo.png'], ['/clip.mp4']])
  assert.equal(context.history[0].prompt, '使用已连接的参考素材')
  assert.equal(context.nodes[0].data.status, 'done')
})

for (const kind of ['image', 'video']) {
  test(`${kind} reruns preserve an unarchived output, separate browsing from output, and survive a failed run`, async () => {
    const { context } = generationHarness(kind, '第一轮')
    const field = kind === 'image' ? 'imageUrl' : 'videoUrl'
    const generate = context[kind === 'image' ? 'generateImageInNode' : 'generateVideoInNode']
    const request = kind === 'image' ? 'requestGeneratedImage' : 'requestGeneratedVideo'
    context.nodes[0].data[field] = '/original'
    context.nodes[0].data.status = 'done'
    await generate('output')
    const versions = choice => nodeResultVersions(context.nodes[0], indexResultVersions(context.history), choice)
    assert.equal(versions().items.length, 2)
    assert.equal(versions().outputIndex, 1)
    const choice = { index: 0, count: 2 }
    assert.equal(versions(choice).items[versions(choice).viewedIndex].url, '/original')
    assert.notEqual(context.nodes[0].data[field], '/original')
    context.versionsByNode.set('output', versions(choice))
    context.useVersionAsOutput('output')
    assert.equal(versions().outputIndex, 0)
    context[request] = async () => { throw Object.assign(new Error('任务失败'), { status: 422 }) }
    await generate('output')
    assert.equal(versions().items.length, 2)
    assert.equal(context.nodes[0].data[field], '/original')
    context[request] = async () => '/third'
    await generate('output')
    assert.equal(versions(choice).items.length, 3)
    assert.equal(versions(choice).viewedIndex, 2)
    assert.equal(context.nodes[0].data[field], '/third')
    if (kind === 'video') assert.equal(context.history[0].videoDurationSeconds, 5)
  })
  test(`${kind} downstream requests use the committed version until the user promotes the one being viewed`, async () => {
    const { context, requests } = generationHarness(kind, '下游素材')
    const field = kind === 'image' ? 'imageUrl' : 'videoUrl'
    const previous = { id: 'source', mediaType: kind, status: '成功', [field]: '/version-one' }
    const source = node('source', kind, { [field]: '/version-two', status: 'done' })
    context.nodes.push(source)
    context.history = [{ ...previous, [field]: '/version-two' }, previous]
    context.edges.push(edge('link', 'source', 'output', kind + '-1'))
    context.versionsByNode.set(source.id, nodeResultVersions(source, indexResultVersions(context.history), { index: 0, count: 2 }))
    const generate = kind === 'image' ? context.generateImageInNode : context.generateVideoInNode
    const references = kind === 'image' ? 2 : 3
    await generate('output')
    assert.deepEqual(plain(requests[0][references]), ['/version-two'])
    context.useVersionAsOutput(source.id)
    await generate('output')
    assert.deepEqual(plain(requests[1][references]), ['/version-one'])
    assert.equal(context.nodes.find(item => item.id === source.id).data.outputVersion, 1)
  })
  test(`a pending ${kind} run cannot add a result to a newly opened project with the same node ID`, async () => {
    const { context } = generationHarness(kind, '先前项目')
    let finish
    context[kind === 'image' ? 'requestGeneratedImage' : 'requestGeneratedVideo'] = () => new Promise(resolve => { finish = resolve })
    const pending = (kind === 'image' ? context.generateImageInNode : context.generateVideoInNode)('output')
    context.generationProjectRef.current++
    context.nodes = [node('output', kind, { prompt: '新项目' })]
    finish('/old-project-result')
    await pending
    assert.equal(context.history.length, 0)
    assert.equal(context.nodes[0].data.status, 'idle')
  })
  test(`${kind} generation reads its attached prompt without any prompt edge`, async () => {
    const { context, requests } = generationHarness(kind, '生成一片森林')
    await context[kind === 'image' ? 'generateImageInNode' : 'generateVideoInNode']('output')
    assert.equal(requests.length, 1)
    assert.equal(requests[0][0], '生成一片森林')
    assert.equal(context.nodes[0].data.status, 'done')
    assert.equal(context.history[0].prompt, '生成一片森林')
  })
  test(`${kind} with empty or disconnected references makes no API call`, async () => {
    const { context, requests } = generationHarness(kind, '')
    const generate = context[kind === 'image' ? 'generateImageInNode' : 'generateVideoInNode']
    await generate('output')
    assert.equal(requests.length, 0)
    context.nodes[0].data.prompt = '处理 @Image1'
    context.nodes[0].data.promptMentions = [{ token: '@Image1', nodeId: 'removed-ref', kind: 'image', label: 'missing' }]
    await generate('output')
    assert.equal(requests.length, 0)
    assert.equal(context.nodes[0].data.status, 'error')
    assert.match(context.nodes[0].data.error, /未连接/)
  })
}

test('version numbers survive duplicate media and exclude other nodes, failures and unavailable media', () => {
  const output = node('a', 'image', { imageUrl: '/same', status: 'done', outputVersion: 1 })
  const record = { id: 'a', imageUrl: '/same', status: '成功', createdAt: 'same time' }
  const history = [{ ...record, prompt: 'second' }, { ...record, id: 'b' }, { ...record, imageUrl: undefined },
    { ...record, status: '失败' }, { ...record, prompt: 'first' }]
  assert.equal(includeCurrentResults(history, [output]), history)
  const versions = nodeResultVersions(output, indexResultVersions(history))
  assert.deepEqual(plain(versions.items.map(item => item.prompt)), ['first', 'second'])
  assert.equal(versions.viewedIndex, 0)
  delete output.data.outputVersion
  assert.equal(nodeResultVersions(output, indexResultVersions(history)).outputIndex, 1)
})

function reuseHarness(nodes, history) {
  const versions = indexResultVersions(history)
  let counter = 0
  const ctx = helpers(['reuseVersion', 'nodeImageConfig', 'providerImageModels', 'normalizeLightDirection',
    'findFreeWorkflowNodePosition', 'getAbsoluteNodePosition', 'getWorkflowNodeSize', 'numericNodeDimension',
    'referenceFramePixels', 'mediaCardWidth', 'parseImageSize', 'findApiMartVideoModel'], {
    nodes, edges: [], versionsByNode: new Map(nodes.map(n => [n.id, nodeResultVersions(n, versions)])),
    apiConfig: { mode: 'apimart', imageSize: '1K', size: '1024x1024', apiKey: 'never-copy-this' },
    defaultApiConfig: { mode: 'mock', imageSize: '1K', model: 'local-simulated', size: '1024x1024' },
    defaultLightDirection: { x: 0, y: -1 }, apiModePreset: mode => ({ mode }),
    apiModeOptions: ['apimart', 'fal', 'openai', 'mock'].map(value => ({ value })),
    apiMartModels: [apiMartNanoBanana3Model], falImageModels: [nanoBanana3Model], openAIModels: [],
    apiMartVideoModels, id: prefix => prefix + ++counter, markDirty() {},
    setNodes: update => { ctx.nodes = update(ctx.nodes) }, setEdges: update => { ctx.edges = update(ctx.edges) },
    setSelectedNodeId: id => { ctx.selected = id }, setToast: text => { ctx.toast = text },
  })
  ctx.reuseVersion('output', 0)
  return ctx
}

test('a version restores actual reference order and settings, pinning a changed upstream output without a request', () => {
  const first = node('one', 'image', { imageUrl: '/red.png', title: '产品' })
  const second = node('two', 'reference', { imageUrl: 'data:image/png;base64,not-copied' })
  const old = { id: first.id, status: '成功', imageUrl: '/red.png', createdAt: 'same',
    recipe: { id: 'red', provider: 'fal', inputs: [] } }
  const newer = { ...old, imageUrl: '/blue.png', recipe: { ...old.recipe, id: 'blue' } }
  const group = nodeResultVersions(first, indexResultVersions([newer, old]), { index: 1, count: 2 })
  const output = node('output', 'image', { imageUrl: '/generated.png', imageProvider: 'apimart',
    transparentBackground: true, followReferenceSize: true, promptMentions: [
      { token: '@Image1', nodeId: first.id, kind: 'image', label: '产品', previewUrl: 'never-copy-this' },
    ] })
  const lighting = { x: 0.6, y: -0.8, enabled: true }
  const recipe = imageGenerationRecipe(output, 'fal', '2K', lighting, [{ sourceNode: first }, { sourceNode: second }], new Map([[first.id, group]]))
  assert.equal(recipe.inputs[0].version, 1)
  assert.doesNotMatch(JSON.stringify(recipe), /never-copy-this|not-copied|red\.png/)
  const record = { id: output.id, imageUrl: output.data.imageUrl, model: nanoBanana3Model.id,
    prompt: '保留 @Image1', size: '1920x1080', status: '成功', recipe }
  first.data.imageUrl = '/blue.png'
  const ctx = reuseHarness([first, second, output], plain([record, newer, old]))
  const copy = ctx.nodes.at(-2), fresh = ctx.nodes.at(-1)
  assert.equal(copy.data.imageUrl, '/red.png')
  assert.equal(first.data.imageUrl, '/blue.png')
  assert.equal(fresh.data.promptMentions[0].nodeId, copy.id)
  assert.deepEqual(plain(ctx.edges.map(e => [e.source, e.targetHandle])), [[copy.id, 'image-1'], ['two', 'image-2']])
  assert.equal(fresh.data.prompt, record.prompt)
  assert.equal(fresh.data.imageSize, '2K')
  assert.equal(fresh.data.size, '1920x1080')
  assert.equal(fresh.data.imageProvider, 'fal')
  assert.equal(fresh.data.transparentBackground, true)
  assert.equal(fresh.data.followReferenceSize, true)
  assert.deepEqual(plain(fresh.data.lightDirection), lighting)
  assert.equal(fresh.data.status, 'idle')
  assert.equal(fresh.data.imageUrl, undefined)
  assert.equal(ctx.selected, fresh.id)
  assert.doesNotMatch(JSON.stringify(fresh), /never-copy-this/)
  assert.match(ctx.toast, /尚未运行/)
  const missing = reuseHarness([first, second, output], [record, newer])
  assert.equal(missing.edges.length, 0)
  assert.match(missing.nodes.at(-1).data.error, /图片 1 V1 已失效/)
  const legacy = [{ ...newer, recipe: undefined }, { ...old, recipe: undefined }]
  const ambiguous = nodeResultVersions(first, indexResultVersions(legacy))
  const uncertain = imageGenerationRecipe(output, 'fal', '2K', lighting, [{ sourceNode: first }], new Map([[first.id, ambiguous]]))
  const afterDeletion = reuseHarness([first, output], [{ ...record, recipe: uncertain }, legacy[0]])
  assert.equal(afterDeletion.edges.length, 0)
  assert.match(afterDeletion.toast, /图片 1 V2 已失效/)
})

test('video recipe restores a Seedance draft without its task ID and refuses to silently reuse replaced references', () => {
  const first = node('one', 'reference', { imageUrl: '/still' })
  const clip = node('clip', 'video-reference', { videoUrl: '/motion' })
  const output = node('output', 'video', { videoUrl: '/video' })
  const recipe = videoGenerationRecipe(output, '1080p', 9, [{ sourceNode: first }], [{ sourceNode: clip }], new Map(), true)
  const item = { id: output.id, status: '成功', videoUrl: output.data.videoUrl, model: 'seedance-2.5',
    seedance: { taskId: 'old-task' }, prompt: '动起来', size: '864x1536', recipe }
  const ctx = reuseHarness([first, clip, output], [item])
  const fresh = ctx.nodes.at(-1)
  assert.equal(fresh.data.seedanceDraft, true)
  assert.equal(fresh.data.videoDuration, 9)
  assert.equal(fresh.data.videoResolution, '480p')
  assert.equal(fresh.data.seedance, undefined)
  assert.equal(fresh.data.videoUrl, undefined)
  assert.deepEqual(plain(ctx.edges.map(e => e.targetHandle)), ['image-1', 'video-1'])
  clip.data.mediaRevision = 'replaced'
  const missing = reuseHarness([first, clip, output], [item])
  assert.equal(missing.edges.length, 0)
  assert.match(missing.toast, /视频 1 已失效/)
})

test('legacy runs keep their recorded model when available and do not invent reference links', () => {
  const output = node('output', 'image', { imageUrl: '/image', imageProvider: 'apimart' })
  const record = { id: output.id, imageUrl: output.data.imageUrl, model: nanoBanana3Model.id, status: '成功' }
  const ctx = reuseHarness([output], [record])
  assert.equal(ctx.nodes.at(-1).data.imageProvider, 'fal')
  assert.equal(ctx.nodes.at(-1).data.model, nanoBanana3Model.id)
  assert.equal(ctx.edges.length, 0)
  assert.match(ctx.toast, /旧版本/)
  const malformed = reuseHarness([output], [{ ...record, recipe: { id: 'broken', provider: 'fal', inputs: [null] } }])
  assert.match(malformed.toast, /旧版本/)
  const mock = reuseHarness([output], [{ ...record, model: 'local-simulated' }])
  assert.equal(mock.nodes.at(-1).data.imageProvider, 'mock')
})

test('a version row copies its own image or video and metadata to the right of a grouped source', () => {
  const copies = []
  const context = helpers(['copyVersionToCanvas', 'getAbsoluteNodePosition', 'getWorkflowNodeSize', 'numericNodeDimension'], {
    ...mediaModule.exports, versionsByNode: new Map(),
    pasteNodeResults: (payload, position, anchor) => copies.push({ data: payload.items[0].data, position, anchor }),
  })
  for (const kind of ['image', 'video']) {
    const field = kind === 'video' ? 'videoUrl' : 'imageUrl'
    const parent = { ...node('group', 'group'), position: { x: 900, y: 200 } }
    const source = { ...node('source', kind, { [field]: '/latest', title: '山景', status: 'done', prompt: '新提示词', videoDuration: 9 }),
      parentId: parent.id, measured: { width: 345, height: 290 } }
    const old = { id: source.id, status: '成功', mediaType: kind, [field]: '/first', size: '720x480', prompt: '旧提示词', model: '旧模型', videoDurationSeconds: 2 }
    const versions = nodeResultVersions(source, indexResultVersions([{ ...old, [field]: '/latest' }, old]))
    context.nodes = [parent, source]
    context.versionsByNode.set(source.id, versions)
    context.copyVersionToCanvas(source.id, 0)
    const copy = copies.at(-1)
    assert.equal(copy.data.kind, kind === 'video' ? 'video-reference' : 'reference')
    assert.equal(copy.data[field], '/first')
    assert.equal(copy.data.prompt, '旧提示词')
    assert.equal(copy.data.model, '旧模型')
    assert.equal(copy.data.size, '720x480')
    assert.equal(copy.data.sourceName, '版本 1 · 山景')
    if (kind === 'video') assert.equal(copy.data.videoDurationSeconds, 2)
    assert.equal(copy.anchor, source.id)
    assert.deepEqual(plain(copy.position), { x: 1331, y: 220 })
    assert.equal(versions.viewedIndex, 1)
    assert.equal(source.data[field], '/latest')
  }
})

test('copying versions skips occupied right-hand slots and keeps the first free space on the source row', () => {
  const context = helpers(['findFreeWorkflowNodePosition', 'getAbsoluteNodePosition', 'getWorkflowNodeSize', 'numericNodeDimension'], {})
  const preferred = { x: 400, y: 120 }
  const size = { width: 312, height: 510 }
  const obstacle = (id, x, y) => ({ ...node(id, 'reference'), position: { x, y }, measured: { width: 312, height: 300 } })
  const occupied = Array.from({ length: 8 }, (_, i) => obstacle(String(i), 400 + 350 * i, 280)).reverse()
  occupied.push(obstacle('upper', 4000, -300), obstacle('separate', 8000, 120))
  assert.deepEqual(plain(context.findFreeWorkflowNodePosition(preferred, size, occupied, 'right')), { x: 3200, y: 120 })
  assert.deepEqual(plain(context.findFreeWorkflowNodePosition(preferred, size, [obstacle('above', 400, -300)], 'right')), preferred)
})

test('reference layout reserves 30% more width for 16:9 and uses the uploaded video dimensions', () => {
  const { getWorkflowNodeSize } = helpers(['getWorkflowNodeSize', 'referenceFramePixels', 'mediaCardWidth', 'parseImageSize', 'numericNodeDimension'])
  for (const [width, height, cardWidth] of [[1920, 1080, 405.6], [854, 480, 405.6], [1080, 1920, 312], [1024, 1024, 312]]) {
    const image = node('ref', 'reference', { imageUrl: '/pic', size: `${width}x${height}` })
    const video = node('clip', 'video-reference', { videoUrl: '/clip', size: '1536x864', sourceWidth: width, sourceHeight: height })
    for (const reference of [image, video]) {
      const layout = getWorkflowNodeSize(reference)
      assert.equal(layout.width, cardWidth)
      assert.equal(layout.height, Math.ceil((cardWidth - 24) * height / width) + 100)
    }
  }
})

test('new image results clear a widescreen source and reserve their own full width', () => {
  const { findImageResultPosition } = helpers([
    'findImageResultPosition', 'findFreeWorkflowNodePosition', 'getAbsoluteNodePosition',
    'getWorkflowNodeSize', 'numericNodeDimension', 'mediaCardWidth', 'parseImageSize', 'referenceFramePixels',
  ])
  const source = node('wide', 'image', { size: '1920x1080' })
  const blocker = { ...node('ref', 'reference'), position: { x: 940, y: 20 }, measured: { width: 312, height: 300 } }
  const start = { x: 539, y: 20 }
  const wide = { width: 1920, height: 1080 }
  assert.deepEqual(plain(findImageResultPosition(source, [source], wide, 240)), start)
  assert.deepEqual(plain(findImageResultPosition(source, [source, blocker], { width: 1024, height: 1024 }, 240)), start)
  assert.notDeepEqual(plain(findImageResultPosition(source, [source, blocker], wide, 240)), start)
})

test('importing during a rerun restores the last usable media and leaves an edited outpaint region clear', () => {
  const context = helpers(['normalizeImportedProject', 'migrateSavedImageSettings', 'cleanNode', 'cleanEdge'], {
    migrateLegacyPromptNodes, normalizeImageInputEdges: edges => edges,
  })
  const history = ['saved', 'draft'].map(id => ({ id, imageUrl: '/archived', status: '成功' }))
  const restored = context.normalizeImportedProject({
    nodes: [node('saved', 'image', { status: 'generating', generationPanelOpen: true, resultCopied: true }), node('draft', 'outpaint'), node('empty', 'video', { status: 'generating' })],
    edges: [], history,
  })
  assert.equal(restored.nodes[0].data.imageUrl, '/archived')
  assert.equal(restored.nodes[0].data.status, 'done')
  assert.equal(restored.nodes[0].data.generationPanelOpen, undefined)
  assert.equal(restored.nodes[0].data.resultCopied, undefined)
  assert.equal(restored.nodes[1].data.imageUrl, undefined)
  assert.equal(restored.nodes[2].data.status, 'idle')
})

test('import migrates editable image settings while preserving the original media, version model and other tools', () => {
  const fallback = { id: 'gemini-3-pro-image-preview', label: 'Nano Banana Pro' }
  const ctx = helpers(['normalizeImportedProject', 'migrateSavedImageSettings', 'isApiMode', 'imageProviderForMode',
    'cleanNode', 'cleanEdge', 'findCanvasImageModel', 'apiModelDisplayName'], {
    migrateLegacyPromptNodes, normalizeImageInputEdges: edges => edges, defaultApiConfig: { model: 'local-simulated' },
    falImageModels: [nanoBanana3Model],
    apiMartModels: [fallback, { id: 'gpt-image-2.6-flare', label: 'GPT Image 2.6 Flare' }], flareModel: 'gpt-image-2.6-flare',
  })
  const source = { nodes: [
    node('image', 'image', { status: 'done', model: 'gpt-image-2', imageUrl: '/original.png', imageProvider: 'grsai',
      multiAngleSettings: { modelId: 'gpt-image-2', modelLabel: 'GPT Image 2' } }),
    node('sketch', 'reference', { sketch: { model: 'nano-banana-pro::2k', layers: [] }, imageUrl: '/sketch.png' }),
    node('outpaint', 'outpaint', { outpaintProvider: 'change2pro', model: 'gpt-image-2' }),
    node('layer', 'image', { model: 'Qwen-Image-Layered', layerDocument: {}, imageUrl: '/layers.png' }),
    node('video', 'video', { model: 'seedance-2.5', videoUrl: '/clip.mp4' }),
  ], history: [], edges: [edge('link', 'sketch', 'image', 'image-1')] }
  const restored = ctx.normalizeImportedProject(source)
  assert.equal(restored.history.find(record => record.id === 'image').model, 'gpt-image-2')
  assert.equal(restored.nodes[0].data.imageUrl, '/original.png')
  assert.equal(restored.nodes[0].data.imageProvider, undefined)
  assert.equal(restored.nodes[0].data.model, fallback.id)
  assert.equal(restored.nodes[0].data.multiAngleSettings.modelLabel, fallback.label)
  assert.equal(restored.nodes[1].data.sketch.model, fallback.id)
  assert.equal(restored.nodes[2].data.outpaintProvider, undefined)
  assert.equal(restored.nodes[2].data.model, 'gpt-image-2.6-flare')
  assert.equal(restored.nodes[3].data.model, 'Qwen-Image-Layered')
  assert.equal(restored.nodes[4].data.model, 'seedance-2.5')
  assert.equal(restored.edges.length, 1)
  assert.deepEqual(plain(ctx.normalizeImportedProject(restored)), plain(restored))
})

test('image and video show all generation controls in the active floating panel only', async () => {
  const React = await import('react')
  const icons = await import('lucide-react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const selectModule = vm.createContext({ require, exports: {} })
  vm.runInContext(compile(readFileSync(new URL('../src/GenerationSelect.tsx', import.meta.url), 'utf8')), selectModule)
  const costModule = vm.createContext({ require, exports: {} })
  vm.runInContext(compile(readFileSync(new URL('../src/GenerationCost.tsx', import.meta.url), 'utf8')), costModule)
  const versionPromptModule = vm.createContext({ require, exports: {} })
  vm.runInContext(compile(readFileSync(new URL('../src/VersionPrompt.tsx', import.meta.url), 'utf8')), versionPromptModule)
  const model = { id: 'test', label: 'test', resolutions: ['1K'], defaultResolution: '1K', minDuration: 1, maxDuration: 10, defaultDuration: 5, maxReferenceVideos: 1 }
  const gptModels = openAIModelIds.map(id => ({ ...model, id }))
  const aspectRatio = { value: '1:1', label: '1:1', size: '1024x1024', cssRatio: '1 / 1' }
  const context = helpers(['WorkflowCard', 'providerImageModels', 'promptContainsMentionToken', 'activePromptMentions', 'parseImageSize', 'mediaCardWidth', 'referenceFramePixels'], {
    ...React, ...icons, ImageIcon: icons.Image, mediaDataForCopy: mediaModule.exports.mediaDataForCopy,
    ...inputDependencies,
    useUpdateNodeInternals: () => () => {},
    useWireActivity: () => ({ active: new Set(), muted: new Set(), inputs: new Map(), outputs: new Set(), modes: new Map() }),
    // React Flow supplies this context in the browser; render inert handles for the card test.
    Handle: ({ id, type, children }) => React.createElement('span', { 'data-handle': id, 'data-type': type }, children),
    UnifiedRange: ({ value, 'aria-label': label }) => React.createElement('input', { type: 'range', value, 'aria-label': label, readOnly: true }),
    GenerationSelect: selectModule.exports.default,
    GenerationCost: costModule.exports.default,
    VersionPrompt: versionPromptModule.exports.default,
    versionModelLabel: version => version.model, ResultVersionPicker: () => null,
    Position: { Left: 'left', Right: 'right' },
    getAspectRatioOption: () => aspectRatio, aspectRatioOptions: [aspectRatio],
    defaultApiConfig: { size: '1024x1024' },
    defaultOutpaintInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    findCanvasImageModel: id => [nanoBanana3Model, apiMartNanoBanana3Model, ...gptModels].find(m => m.id === id) ?? model, findApiMartVideoModel: () => model,
    falImageModels: [model, nanoBanana3Model, ...gptModels],
    openAIModelIds, openAIModels: gptModels,
    nanoBanana3Model,
    apiMartModels: [model, apiMartNanoBanana3Model, ...gptModels], apiMartVideoModels: [model], apiModelDisplayName: () => 'Test Model',
  })
  for (const kind of ['image', 'video']) {
    const props = {
      id: kind, selected: true,
      data: { kind, title: kind, status: 'idle', apiMode: 'mock', prompt: '当前节点的提示词' },
    }
    if (kind === 'image') {
      for (const [apiMode, selectedModel, transparentOption] of [
        ['fal', nanoBanana3Model.id, true], ['apimart', apiMartNanoBanana3Model.id, true],
        ['fal', model.id, false], ['apimart', model.id, false],
        ...['fal', 'apimart', 'openai'].flatMap(mode => gptModels.map(({ id }) => [mode, id, mode === 'openai' || id.startsWith('gpt-image-2.6-')])),
      ]) {
        const data = { ...props.data, apiMode, model: selectedModel, transparentBackground: true }
        const markup = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, data }))
        assert.equal(markup.includes('透明背景 PNG'), transparentOption)
        if (transparentOption) assert.match(markup, /type="checkbox" role="switch" checked=""/)
      }
    }
    const hidden = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, selected: false }))
    assert.doesNotMatch(hidden, /<textarea|generation-panel|运行生成|运行视频生成|图像生成模型|视频生成模型/)
    for (const [size, width] of [['1536x864', 429], ['1920x1080', 429], ['854x480', 429], ['864x1536', 330], ['1024x1024', 330], ['2560x1080', 330]]) {
      const frame = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, selected: false, data: { ...props.data, size } }))
      assert.match(frame, new RegExp(`class="workflow-node [^"]*" style="width:${width}px"`), `${kind} frame for ${size}`)
    }
    const html = renderToStaticMarkup(React.createElement(context.WorkflowCard, props))
    assert.equal((html.match(/<textarea/g) || []).length, 1)
    assert.match(html, /floating-prompt-control.*nodrag nopan nowheel/)
    assert.match(html, new RegExp(`aria-label="${kind === 'image' ? '图像' : '视频'}生成提示词"`))
    assert.ok(html.indexOf('floating-prompt-control') > html.indexOf('data-handle="output"'))
    assert.match(html, /data-handle="image-1"/)
    assert.match(html, /data-handle="image-1"[^>]*><span class="port-ring"><\/span><span class="node-port-label".*?Image 1<\/span>/)
    assert.doesNotMatch(html, /data-handle="prompt"|Prompt 输入|Prompt 输出/)
    assert.match(html, /当前节点的提示词/)
    const panelStart = html.indexOf('<section class="generation-panel')
    const card = html.slice(0, panelStart)
    const panel = html.slice(panelStart)
    assert.doesNotMatch(card, /<select|<textarea|node-model-picker|node-run-button|aspect-ratio-control/)
    assert.match(panel, new RegExp(`aria-label="${kind === 'image' ? '图像' : '视频'}生成模型"`))
    assert.match(panel, /画面比例/)
    assert.match(panel, /清晰度/)
    assert.equal((panel.match(/role="combobox"/g) || []).length, kind === 'image' ? 4 : 3)
    assert.match(panel, /generation-submit/)
    assert.match(panel, /generation-submit-run/)
    assert.match(panel, />Run<\/button>/)
    assert.doesNotMatch(panel, />生成视频<\/button>/)
    if (kind === 'image') {
      assert.match(panel, /image-generation-toolbar/)
      assert.match(panel, /aria-label="生图 API"/)
    }
    if (kind === 'video') assert.match(panel, /视频生成时长/)
    const resultData = { ...props.data, status: 'done', [kind === 'video' ? 'videoUrl' : 'imageUrl']: kind === 'video' ? '/output.mp4' : '/output.png' }
    const items = ['第一版的原文 @Image1', '本版已运行的原文'].map((prompt, index) => ({
      type: kind, prompt, model: '模型' + index, size: '1024x1024', url: '/version-' + index,
    }))
    const renderVersion = resultVersions => renderToStaticMarkup(React.createElement(context.WorkflowCard,
      { ...props, data: { ...resultData, resultVersions } }))
    const archived = renderVersion({ items, viewedIndex: 0, outputIndex: 1 })
    assert.match(archived, /版本 1 的提示词" readOnly="".*第一版的原文 @Image1<\/textarea>/i)
    assert.match(archived, /按此版参数新建/)
    assert.match(archived, /返回编辑/)
    assert.doesNotMatch(archived, /当前节点的提示词|本版已运行的原文|generation-submit-run/)
    const restored = renderVersion({ items, viewedIndex: 1, outputIndex: 1 })
    assert.match(restored, /当前节点的提示词<\/textarea>/)
    assert.match(restored, /查看本版提示词/)
    assert.match(restored, /generation-submit-run/)
    const promoted = renderVersion({ items, viewedIndex: 0, outputIndex: 0, inspectPrompt: true })
    assert.match(promoted, /第一版的原文 @Image1<\/textarea>/)
    const missing = renderVersion({ items: [{ ...items[0], prompt: undefined }, items[1]], viewedIndex: 0, outputIndex: 1 })
    assert.match(missing, /此版本未记录提示词/)
    assert.doesNotMatch(missing, /当前节点的提示词/)
    assert.equal(resultData.prompt, '当前节点的提示词')
    const result = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, selected: false, data: resultData }))
    const actions = result.match(/<div class="node-actions">([\s\S]*?)<\/div>/)?.[1] || ''
    assert.match(actions, new RegExp(`aria-label="放大查看${kind === 'video' ? '视频' : '图片'}"`))
    assert.doesNotMatch(html, /放大查看/)
    const busyHtml = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, data: { ...resultData, status: 'generating' } }))
    assert.doesNotMatch(busyHtml, /放大查看/)
    assert.equal((busyHtml.match(/<button[^>]*role="combobox"[^>]*disabled=""/g) || []).length, kind === 'image' ? 4 : 3)
    const busyButton = busyHtml.match(/<button class="generation-submit generation-submit-run"[^>]*>[\s\S]*?<\/button>/)?.[0]
    assert.ok(busyButton, 'generating keeps the same square Run button')
    assert.match(busyButton, /disabled=""/)
    assert.match(busyButton, /aria-label="正在生成"/)
    assert.match(busyButton, /export-spinner/)
    assert.doesNotMatch(busyButton, />生成中…|>Run<\/button>/)
    const inactiveSelection = renderToStaticMarkup(React.createElement(context.WorkflowCard, { ...props, data: { ...props.data, generationPanelOpen: false } }))
    assert.doesNotMatch(inactiveSelection, /generation-panel|<textarea/)
  }
})

test('multi-angle generation uses the model selected in the editor', async () => {
  let sequence = 0
  const executions = []
  const context = helpers(['submitMultiAngle', 'nodeImageConfig', 'providerImageModels', 'imageProviderForMode'], {
    multiAngleSession: { nodeId: 'source', sourceImageUrl: '/source.png' },
    nodes: [node('source', 'reference', { imageUrl: '/source.png', title: 'Source' })],
    edges: [],
    apiConfig: { mode: 'apimart', model: 'model-a', imageSize: '1K' },
    apiMartModels: [
      { id: 'model-a', label: 'Model A', resolutions: ['1K'], defaultResolution: '1K' },
      { id: 'model-b', label: 'Model B', resolutions: ['2K'], defaultResolution: '2K' },
    ],
    findImageResultPosition: node => node.position,
    id: prefix => `${prefix}-${++sequence}`,
    defaultLightDirection: { x: 0, y: 0, enabled: false },
    MarkerType: { ArrowClosed: 'arrow-closed' },
    workflowEdgeColor: '#fff',
    imageInputHandlePrefix: 'image-',
    normalizeImageInputEdges: values => values,
    setNodes: update => { context.nodes = update(context.nodes) },
    setEdges: update => { context.edges = update(context.edges) },
    setSelectedNodeId: value => { context.selectedNodeId = value },
    setMultiAngleSession: value => { context.multiAngleSession = value },
    markDirty: () => { context.dirty = true },
    setToast: value => { context.toast = value },
    window: { setTimeout: callback => callback() },
    flowInstance: null,
    executeMultiAngleGeneration: (...args) => { executions.push(args) },
  })
  const result = {
    presetId: 'custom', presetLabel: '自定义', horizontal: 0, vertical: 0,
    framing: 'medium', lens: 'standard', roll: 0,
    modelId: 'model-b', modelLabel: 'Model B', prompt: 'new angle',
    sourceWidth: 1200, sourceHeight: 800,
  }

  await context.submitMultiAngle(result)

  const output = context.nodes.find(value => value.id.startsWith('multi-angle-result-'))
  assert.equal(output.data.model, 'model-b')
  assert.equal(output.data.imageSize, '2K')
  assert.equal(context.edges[0].source, 'source')
  assert.equal(context.edges[0].target, output.id)
  assert.equal(executions[0][0], output)
  assert.equal(executions[0][2], result)
  assert.match(context.toast, /Model B/)
})
