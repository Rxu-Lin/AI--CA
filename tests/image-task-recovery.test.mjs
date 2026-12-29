import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as recovery from '../src/generationTaskRecovery.ts'
import { requestFalImage } from '../src/falImageClient.ts'
import { requestOpenAIImage } from '../src/openAIClient.ts'
import { includeCurrentResults, indexResultVersions, nodeResultVersions } from '../src/resultVersions.ts'

const ast = ts.createSourceFile('App.tsx', readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const code = []
function visit(value) {
  if (ts.isFunctionDeclaration(value) && [
    'generateImageInNode', 'executeImageJob', 'resumeImage', 'dismissImage', 'requestGeneratedImage',
    'generateVideoInNode', 'executeMartVideoJob', 'resumeVideo', 'dismissVideo', 'requestGeneratedVideo', 'videoFromResponse',
    'normalizeImportedProject', 'cleanNode', 'cleanEdge', 'imageFromResponse', 'getValueByPath',
  ].includes(value.name?.text)) code.push(value.getText(ast))
  ts.forEachChild(value, visit)
}
visit(ast)
const handlers = ts.transpileModule(code.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2023 } }).outputText
const plain = value => JSON.parse(JSON.stringify(value))
const providerImage = 'https://cdn.example/received.png'
const receipt = 'image_job_12345'
const config = { mode: 'apimart', model: 'seedream-5-5', apiKey: 'test-only-key', endpoint: 'https://test.example/v1/images/generations' }
const job = { prompt: 'original', model: config.model, size: '1024x1024', imageSize: '2K', createdAt: 'today', edit: true, recipe: { id: 'recipe-id', inputs: [] } }
const input = { prompt: 'compiled', referenceImageUrls: ['/reference'], sizeSource: '/reference' }

function harness(t, replies) {
  const calls = []
  t.mock.method(globalThis, 'setTimeout', cb => queueMicrotask(cb))
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    const response = replies.shift()
    if (response instanceof Error) throw response
    assert.ok(response, 'unexpected additional API request')
    return response
  })
  const context = vm.createContext({
    ...recovery, requestFalImage, requestOpenAIImage, includeCurrentResults, indexResultVersions, nodeResultVersions,
    AbortController, Error, fetch, apiConfig: config, imageRuns: { current: new Map() }, generationProjectRef: { current: 0 },
    videoRuns: { current: new Map() }, apiMartLayerAccess: () => config, findApiMartVideoModel: id => ({ id, label: id }),
    nodes: [{ id: 'node', data: { kind: 'image', imageUrl: '/previous.png', status: 'done', prompt: 'original' } }],
    history: [], setHistory: fn => { context.history = fn(context.history) },
    setIsGenerating() {}, setToast: message => { context.toast = message },
    window: { confirm: () => context.confirm },
    updateNodeData: (id, patch) => { context.nodes = context.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n) },
    supportsTransparentPng: () => false, isLocalCanvas: () => true, cacheCanvasImage: async url => url,
    readReferenceDimensions: async () => ({ width: 720, height: 1200 }), referenceRequestSize: () => '864x1536',
    fitImageToExactSize: async (url, width, height, fit) => [url, width, height, fit].join('/'),
    nodeImageConfig: (_, data) => ({ ...config, mode: data.imageProvider }),
    migrateLegacyPromptNodes: (nodes, edges) => ({ nodes, edges }), migrateSavedImageSettings() {}, normalizeImageInputEdges: edges => edges,
  })
  vm.runInContext(handlers, context)
  const run = mode => context.executeImageJob(context.nodes[0], { ...config, mode }, job, input)
  return { c: context, calls, run, data: () => context.nodes[0].data }
}

for (const provider of ['apimart', 'fal']) {
  test(provider + ' keeps a receipt across interruption and reload, then recovers the original run once', async t => {
    const { c, calls, run, data } = harness(t, [
      Response.json({ requestId: receipt }),
      ...Array.from({ length: 3 }, () => new Response(null, { status: 503 })),
      ...(provider === 'fal' ? [Response.json({ status: 'COMPLETED' }), Response.json({ imageUrl: providerImage })]
        : [Response.json({ status: 'completed', imageUrl: providerImage })]),
    ])
    await Promise.all([run(provider), run(provider)])
    assert.equal(data().imagePending.requestId, receipt)
    assert.equal(data().status, 'error')
    assert.match(data().error, /继续查询/)
    assert.equal(data().imageUrl, '/previous.png')
    assert.equal(c.history.length, 0)
    const project = plain({ nodes: c.nodes.map(c.cleanNode), edges: [], history: c.history })
    assert.ok(!JSON.stringify(project).includes(config.apiKey))
    project.nodes[0].data.status = 'generating'
    c.nodes = c.normalizeImportedProject(project).nodes
    assert.equal(data().status, 'error')
    data().prompt = 'edited after interruption'
    data().model = 'later-model'
    await c.generateImageInNode('node')
    assert.equal(calls.length, 4)
    await Promise.all([c.resumeImage('node'), c.resumeImage('node')])
    assert.equal(data().imagePending, undefined)
    assert.equal(data().status, 'done')
    assert.equal(data().model, 'later-model')
    assert.equal(c.history[0].prompt, 'original')
    assert.equal(c.history[0].recipe.id, 'recipe-id')
    assert.equal(c.history[0].size, '720x1200')
    assert.equal(c.history[0].imageUrl, providerImage + '/720/1200/cover')
    assert.equal(c.history[1].imageUrl, '/previous.png')
    assert.equal(calls[0].url, provider === 'fal' ? '/api/fal/images/submit' : '/api/images/generate')
    if (provider === 'apimart') assert.equal(calls[0].body.submitOnly, true)
    for (const { url, body } of calls.slice(1)) {
      assert.ok(url.endsWith('/status') || url.endsWith('/result'))
      assert.equal(body.requestId, receipt)
      assert.equal(body.model ?? body.config.model, config.model)
      assert.equal(body.prompt, undefined)
      assert.equal(body.referenceImageUrls, undefined)
      if (provider === 'fal') assert.equal(body.edit, true)
    }
  })
}

for (const mode of ['apimart', 'fal', 'openai']) {
  test(mode + ' never resubmits when the response to a paid request is lost', async t => {
    const { c, calls, run, data } = harness(t, [new TypeError('Failed to fetch')])
    await run(mode)
    assert.equal(data().imagePending.mode, mode)
    assert.match(data().error, /提交状态待确认/)
    assert.equal(data().imagePending.requestId, undefined)
    await c.resumeImage('node')
    await c.generateImageInNode('node')
    assert.equal(calls.length, 1)
    c.confirm = false
    c.dismissImage('node')
    assert.ok(data().imagePending)
    c.confirm = true
    c.dismissImage('node')
    assert.equal(data().imagePending, undefined)
    assert.equal(data().imageUrl, '/previous.png')
    assert.equal(calls.length, 1)
  })
  test(mode + ' unlocks Run on a definite rejection without erasing the previous image', async t => {
    const { run, calls, data } = harness(t, [Response.json({ error: 'Invalid input' }, { status: 400 })])
    await run(mode)
    assert.equal(data().imagePending, undefined)
    assert.equal(data().imageUrl, '/previous.png')
    assert.equal(calls.length, 1)
  })
}

for (const model of ['happywan-prime', 'muse-video-ext', 'MiniMax-H3', 'seedance-2.0']) {
  test(model + ' receipt resumes the original video, preserving recipe, duration and the last output', async t => {
    const videoUrl = 'https://cdn.example/result.mp4'
    const { c, calls, data } = harness(t, [
      Response.json({ requestId: receipt }),
      ...Array.from({ length: 3 }, () => new Response(null, { status: 503 })),
      Response.json({ status: 'completed', videoUrl }),
    ])
    c.nodes[0].data = { kind: 'video', model, videoUrl: '/old.mp4', status: 'done' }
    const task = { mode: 'apimart', mediaType: 'video', prompt: 'submitted', createdAt: 'today', size: '1536x864',
      model, videoResolution: '720p', videoDuration: 5, recipe: job.recipe }
    const submit = () => c.executeMartVideoJob(c.nodes[0], task, { ...input, referenceVideoUrls: [] })
    await Promise.all([submit(), submit()])
    assert.equal(data().videoPending.requestId, receipt)
    assert.equal(data().videoUrl, '/old.mp4')
    assert.ok(!JSON.stringify(data()).includes(config.apiKey))
    c.nodes = c.normalizeImportedProject(plain({ nodes: c.nodes, edges: [], history: [] })).nodes
    data().model = 'seedance-2.5'
    await c.generateVideoInNode('node')
    await Promise.all([c.resumeVideo('node'), c.resumeVideo('node')])
    assert.equal(c.history[0].model, model)
    assert.equal(c.history[0].prompt, 'submitted')
    assert.equal(c.history[0].videoDurationSeconds, 5)
    assert.equal(c.history[0].recipe.id, 'recipe-id')
    assert.equal(data().videoUrl, videoUrl)
    assert.equal(data().videoPending, undefined)
    assert.equal(calls.length, 5)
    assert.equal(calls[0].url, '/api/videos/generate')
    assert.equal(calls[0].body.submitOnly, true)
    assert.ok(calls.slice(1).every(call => call.url === '/api/videos/status' && call.body.requestId === receipt &&
      call.body.config.videoModel === model && !call.body.prompt && !call.body.referenceImageUrls))
  })
}

test('unknown video submission outcome blocks Run until acknowledgement', async t => {
  const { c, calls, data } = harness(t, [new TypeError('Failed to fetch')])
  c.nodes[0].data = { kind: 'video', model: 'happywan-prime', status: 'idle' }
  await c.executeMartVideoJob(c.nodes[0], { mode: 'apimart', mediaType: 'video', model: data().model }, { ...input, referenceVideoUrls: [] })
  assert.match(data().error, /提交状态待确认/)
  await c.generateVideoInNode('node')
  await c.resumeVideo('node')
  assert.equal(calls.length, 1)
  c.confirm = true
  c.dismissVideo('node')
  assert.equal(data().videoPending, undefined)
  assert.equal(data().status, 'idle')
})

test('receipt survives a query auth error, terminal failures unlock Run and cannot start a generation', async t => {
  const { c, calls, run, data } = harness(t, [
    Response.json({ requestId: receipt }), new Response(null, { status: 401 }),
    Response.json({ status: 'failed', error: 'terminal' }),
  ])
  await run('apimart')
  assert.equal(data().imagePending.requestId, receipt)
  await c.resumeImage('node')
  assert.equal(data().imagePending, undefined)
  assert.equal(data().error, 'terminal')
  assert.equal(c.history[0].status, '失败')
  assert.equal(calls.length, 3)
  await assert.rejects(recovery.waitForGenerationTask({ mode: 'apimart', requestId: '../invalid' }, config, undefined, true))
  assert.equal(calls.length, 3)
})
