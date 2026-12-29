import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { apiMartVideoModels, happyWanAspectRatio, happyWanAspectRatios, videoCanvasSize } from '../src/apiMartVideoModels.ts'

const plain = value => JSON.parse(JSON.stringify(value))
function contextFrom(file, names, dependencies = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const selected = ast.statements.filter(statement => {
    if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) return names.includes(statement.name?.text)
    return ts.isVariableStatement(statement) && statement.declarationList.declarations.some(value => names.includes(value.name.getText(ast)))
  })
  assert.equal(selected.length, names.length)
  const context = vm.createContext({ URL, Buffer, ...dependencies })
  vm.runInContext(ts.transpileModule(selected.map(value => value.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context)
  return context
}

const config = { mode: 'apimart', apiKey: 'test-key', endpoint: 'https://api.apimart.ai/v1/images/generations', videoModel: 'muse-video-ext', size: '1536x864' }
const submitted = { code: 200, data: [{ status: 'submitted', task_id: 'muse-task' }] }
const completed = { data: { status: 'completed', result: { videos: [{ url: ['https://example.com/result.mp4'] }] } } }
function harness(responses = [submitted, completed], byteSizes = {}) {
  const calls = [], waits = [], uploads = [], downloads = []
  let sequence = 0
  const context = contextFrom('../vite.config.ts', [
    'UpstreamHttpError', 'requestApiMartVideo', 'prepareMuseVideoReferenceImages', 'prepareVideoReferences',
    'proxyVideoGeneration', 'proxyVideoStatus', 'referenceImageUrlsFromBody',
    'apiMartVideoEndpoint', 'apiMartSiblingEndpoint', 'aspectRatioFromSize', 'apiMartTaskEndpoint',
    'apiMartTaskId', 'apiMartTaskData', 'apiMartTaskStatus', 'apiMartTaskError', 'apiMartVideoUrl',
    'postJson', 'getJson', 'parseJsonLikeResponse', 'httpFailureMessage', 'knownErrorText', 'stringValue', 'compactJson',
    'validateReferenceImage', 'supportedReferenceMediaTypes', 'maxReferenceImageBytes',
    'parseDataUrl', 'extensionFromMediaType', 'dataUrlFromImage',
    'uploadApiMartReferenceVideo', 'apiMartUploadVideoEndpoint', 'validateReferenceVideo',
    'supportedReferenceVideoMediaTypes', 'shouldInlineReferenceImage', 'isJsonRecord',
  ], {
    FormData, Blob, apiMartVideoModels, happyWanAspectRatio, happyWanAspectRatios,
    randomUUID: () => `operation-${++sequence}`,
    setTimeout: (callback, delay) => { waits.push(delay); callback() },
    fetchUpstream: async (endpoint, options) => {
      const payload = typeof options.body === 'string' ? JSON.parse(options.body) : options.body
      calls.push({ endpoint, method: options.method, headers: plain(options.headers), payload })
      const response = typeof responses === 'function' ? responses(calls.length) : responses[calls.length - 1]
      assert.ok(response, 'unexpected upstream request')
      return response instanceof Response ? response : new Response(JSON.stringify(response))
    },
    formatUpstreamFetchError: error => error.message,
    loadImageBuffer: async url => {
      downloads.push(url)
      return url.startsWith('data:') ? context.parseDataUrl(url) : { mediaType: 'image/png', buffer: Buffer.alloc(byteSizes[url] ?? 8, 1) }
    },
    uploadApiMartReferenceImage: async (...args) => { uploads.push(args); return 'https://example.com/upload.png' },
    loadMediaBuffer: async url => context.parseDataUrl(url),
  })
  return { context, calls, waits, downloads, uploads, run: (overrides = {}, images = [], videos = [], prompt = '镜头缓慢推进') => context.requestApiMartVideo({ ...config, ...overrides }, prompt, images, videos) }
}

test('all standard video models can obtain a receipt and query without a second billable request', async () => {
  for (const videoModel of ['happywan-prime', 'muse-video-ext', 'MiniMax-H3', 'seedance-2.0']) {
    const h = harness([submitted, { data: { status: 'processing' } }, completed])
    const profile = { ...config, videoModel }
    const { requestId } = await h.context.proxyVideoGeneration({ config: profile, prompt: '镜头缓慢推进', submitOnly: true })
    assert.equal(requestId, 'muse-task')
    assert.equal(h.calls.length, 1)
    const status = () => h.context.proxyVideoStatus({ config: profile, requestId })
    assert.equal((await status()).status, 'pending')
    assert.equal((await status()).videoUrl, 'https://example.com/result.mp4')
    assert.deepEqual(h.calls.map(call => call.method), ['POST', 'GET', 'GET'])
    assert.ok(h.calls.slice(1).every(call => call.endpoint.includes('/v1/tasks/muse-task')))
    await assert.rejects(h.context.proxyVideoStatus({ config: profile, requestId: '../invalid' }), /任务编号/)
    await assert.rejects(h.context.proxyVideoStatus({ config: { ...profile, videoModel: 'seedance-2.5' }, requestId }), /视频模型/)
    assert.equal(h.calls.length, 3)
  }
})

test('Muse sends the documented fixed spec, aspect_ratio and unique idempotency key', async () => {
  const h = harness()
  const result = await h.run({ videoDuration: 5, videoResolution: '1080p', size: '1536x1024' })
  assert.equal(result.data[0].url, 'https://example.com/result.mp4')
  assert.equal(h.calls[0].endpoint, 'https://api.apimart.ai/v1/videos/generations')
  assert.deepEqual(h.calls[0].payload, { model: 'muse-video-ext', prompt: '镜头缓慢推进', duration: 10, resolution: '720p', aspect_ratio: '3:2', n: 1 })
  assert.equal(h.calls[0].headers['Idempotency-Key'], 'operation-1')
  assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/tasks/muse-task?language=zh')
  assert.deepEqual(h.waits, [5000])
})

test('Muse accepts nine ordered references, counts raw bytes and omits automatic aspect ratio', async () => {
  const h = harness()
  const references = ['data:image/png;base64,aW1hZ2U=', '/api/projects/assets/local.png', ...Array.from({ length: 7 }, (_, i) => `https://example.com/${i}.png`)]
  await h.run({ size: 'auto' }, references)
  const payload = h.calls[0].payload
  assert.equal(payload.image_urls.length, 9)
  assert.deepEqual(h.downloads, references)
  assert.equal(payload.image_urls[0], references[0])
  assert.ok(payload.image_urls.every(url => url.startsWith('data:image/png;base64,')))
  for (const key of ['size', 'aspect_ratio', 'video_urls', 'generate_audio', 'audio']) assert.equal(Object.hasOwn(payload, key), false)
  assert.equal(h.uploads.length, 0)
})

test('Muse rejects excess references, videos, empty prompts and invalid ratios before any upload or submission', async () => {
  for (const [overrides, images, videos, prompt, message] of [
    [{}, Array(10).fill('https://example.com/ref.png'), [], 'test', /最多支持 9 张/],
    [{}, [], ['https://example.com/ref.mp4'], 'test', /不支持参考视频/],
    [{}, [], [], '  ', /必须填写提示词/],
    [{ size: '21:9' }, [], [], 'test', /暂不支持/],
  ]) {
    const h = harness()
    await assert.rejects(h.run(overrides, images, videos, prompt), message)
    assert.equal(h.calls.length + h.downloads.length + h.uploads.length, 0)
  }
})

test('11 MiB is a combined decoded-byte limit, including remote references', async () => {
  const h = harness(undefined, { '/local.png': 6 * 1024 * 1024, 'https://example.com/ref.png': 5 * 1024 * 1024 + 1 })
  await assert.rejects(h.run({}, ['/local.png', 'https://example.com/ref.png']), /合计不能超过 11 MiB/)
  assert.equal(h.calls.length, 0)
  const boundary = harness(undefined, { '/local.png': 6 * 1024 * 1024, 'https://example.com/ref.png': 5 * 1024 * 1024 })
  await boundary.run({}, ['/local.png', 'https://example.com/ref.png'])
  assert.equal(boundary.calls[0].payload.image_urls.length, 2)
})

test('Muse waits for terminal success and reports failure even if a URL is present', async () => {
  const pending = { data: { ...completed.data, status: 'processing', progress: 100 } }
  const h = harness([submitted, pending, completed])
  await h.run()
  assert.equal(h.calls.length, 3)
  const failed = harness([submitted, { data: { ...completed.data, status: 'failed', error: { message: 'reference rejected' } } }])
  await assert.rejects(failed.run(), /reference rejected/)
  const timeout = harness(index => index === 1 ? submitted : pending)
  await assert.rejects(timeout.run(), /muse-task.*避免重复提交扣费/)
  assert.equal(timeout.calls.filter(call => call.method === 'POST').length, 1)
})

test('Seedance uploads a local clip as a video file and submits its returned URL with the other references', async () => {
  const uploaded = 'https://cdn.example/uploaded.mp4'
  const remote = 'https://cdn.example/reference.mp4'
  const asset = 'asset://asset_video'
  const h = harness([{ url: uploaded }, completed])
  await h.run({ videoModel: 'seedance-2.5' }, ['/local.png'], ['data:video/mp4;base64,Y2xpcA==', remote, asset])
  assert.equal(h.calls.length, 2)
  const [upload, generation] = h.calls
  assert.equal(upload.endpoint, 'https://api.apimart.ai/v1/uploads/videos')
  assert.equal(upload.method, 'POST')
  assert.equal(upload.headers.Authorization, 'Bearer test-key')
  assert.deepEqual([...upload.payload.keys()], ['file'])
  const file = upload.payload.get('file')
  assert.equal(file.type, 'video/mp4')
  assert.equal(await file.text(), 'clip')
  assert.equal(generation.endpoint, 'https://api.apimart.ai/v1/videos/generations')
  assert.deepEqual(generation.payload.video_urls, [uploaded, remote, asset])
  assert.deepEqual(generation.payload.image_urls, ['https://example.com/upload.png'])
})

test('video polling resumes the same task after connection timeouts and keeps its ID if polling stops', async () => {
  const offline = () => { throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }) }
  const recovered = harness(index => index === 1 ? submitted : index === 4 ? completed : offline())
  const result = await recovered.run({ videoModel: 'seedance-2.5' })
  assert.equal(result.data[0].url, 'https://example.com/result.mp4')
  assert.deepEqual(recovered.calls.map(call => call.method), ['POST', 'GET', 'GET', 'GET'])
  assert.equal(new Set(recovered.calls.slice(1).map(call => call.endpoint)).size, 1)

  const disconnected = harness(index => index === 1 ? submitted : offline())
  await assert.rejects(disconnected.run(), /muse-task 已提交，查询中断/)
  assert.deepEqual(disconnected.calls.map(call => call.method), ['POST', 'GET', 'GET', 'GET', 'GET'])

  const denied = harness([submitted, Response.json({ error: { message: 'unauthorized' } }, { status: 401 })])
  await assert.rejects(denied.run(), error => error.statusCode === 401 && /muse-task/.test(error.message))
  assert.deepEqual(denied.calls.map(call => call.method), ['POST', 'GET'])
})

test('running server picks up enabled, changed and disabled proxies and drains the old connections', () => {
  let now = 1000
  let setting
  const closed = []
  const context = contextFrom('../vite.config.ts', [
    'upstreamProxyDispatcher', 'upstreamProxyUrl', 'nextProxyCheckAt', 'getUpstreamProxyDispatcher',
  ], {
    Date: { now: () => now },
    configuredProxyUrl: () => setting,
    ProxyAgent: class {
      constructor(url) { this.url = url }
      async close() { closed.push(this.url) }
    },
  })
  assert.equal(context.getUpstreamProxyDispatcher(), undefined)
  for (const port of [10001, 10002]) {
    setting = `http://localhost:${port}`
    now += 5000
    const active = context.getUpstreamProxyDispatcher()
    assert.equal(active.url, setting)
    now += 5000
    assert.equal(context.getUpstreamProxyDispatcher(), active)
  }
  setting = undefined
  now += 5000
  assert.equal(context.getUpstreamProxyDispatcher(), undefined)
  assert.deepEqual(closed, ['http://localhost:10001', 'http://localhost:10002'])
})

test('Seedance and MiniMax retain their original upload and request protocols', async () => {
  for (const model of ['seedance-2.5', 'seedance-2.0', 'MiniMax-H3']) {
    const h = harness()
    await h.run({ videoModel: model }, ['/local.png'])
    const request = h.calls[0]
    assert.equal(request.payload.model, model)
    assert.equal(request.payload[model === 'MiniMax-H3' ? 'aspect_ratio' : 'size'], '16:9')
    assert.equal(request.payload.generate_audio, model === 'MiniMax-H3' ? undefined : true)
    assert.equal(request.payload.duration, 5)
    assert.equal(request.headers['Idempotency-Key'], undefined)
    assert.equal(h.uploads.length, 1)
    assert.deepEqual(h.waits, [3000])
  }
})

const ui = contextFrom('../src/App.tsx', [
  'findApiMartVideoModel', 'imageInputHandlePrefix', 'videoInputHandlePrefix',
  'imageInputHandleIndex', 'isImageInputHandle', 'videoInputHandleIndex', 'isVideoInputHandle',
  'referenceInputSlots', 'videoInputLimitError', 'limitVideoInputEdges', 'normalizeImageInputEdges',
], { apiMartVideoModels })
const muse = ui.findApiMartVideoModel('muse-video-ext')

test('HappyWan Prime submits a text task with native fields and waits for the final output', async () => {
  const preview = { data: { status: 'processing', result: { videos: [{ url: 'https://example.com/preview.mp4' }] } } }
  const h = harness([submitted, preview, completed])
  const output = await h.run({ videoModel: 'happywan-prime', size: 'auto' })
  assert.deepEqual(h.calls[0].payload, {
    model: 'happywan-prime', prompt: '镜头缓慢推进', duration: 5, resolution: '1080P', aspect_ratio: 'adaptive', audio: true,
  })
  assert.equal(h.calls[0].endpoint, 'https://api.apimart.ai/v1/videos/generations')
  assert.deepEqual(h.calls.map(call => call.method), ['POST', 'GET', 'GET'])
  assert.equal(output.data[0].url, 'https://example.com/result.mp4')
})

test('HappyWan Prime treats image-only and mixed input as ordered references and accepts media without text', async () => {
  const images = ['/a.png', '/b.png', '/c.png']
  const modelConfig = { ...config, videoModel: 'happywan-prime', size: '2016x864', videoResolution: '480p', videoDuration: 45 }
  const imageOnly = harness([completed])
  await imageOnly.context.proxyVideoGeneration({ config: modelConfig, referenceImageUrls: images })
  assert.deepEqual(imageOnly.uploads.map(args => [args[2], args[4]]), images.map(url => [url, false]))
  assert.deepEqual(imageOnly.calls[0].payload, {
    model: 'happywan-prime', duration: 45, resolution: '480P', aspect_ratio: '21:9', audio: true,
    omni_reference_task_type: 'reference', generation_type: 'reference', image_urls: Array(3).fill('https://example.com/upload.png'),
  })
  const videoUrl = 'https://cdn.example/reference.mp4'
  const mixed = harness([{ url: videoUrl }, completed])
  await mixed.run({ ...modelConfig, videoResolution: '720p', videoDuration: 2 }, images, ['data:video/mp4;base64,Y2xpcA=='], '让图3跟随视频1运动')
  const [upload, generate] = mixed.calls
  assert.equal(upload.endpoint, 'https://api.apimart.ai/v1/uploads/videos')
  assert.equal(generate.payload.prompt, '让图3跟随视频1运动')
  assert.deepEqual(generate.payload.video_urls, [videoUrl])
  assert.equal(generate.payload.image_urls.length, 3)
  assert.equal(generate.payload.omni_reference_task_type, 'reference')
  assert.equal(generate.payload.generation_type, 'reference')
  assert.equal(generate.payload.resolution, '720P')
  assert.equal(generate.payload.duration, 2)
})

test('HappyWan Prime canvas ports and API agree at the 50-image and 10-video boundaries', async () => {
  const model = ui.findApiMartVideoModel('happywan-prime')
  assert.equal(model.label, 'HappyWan Prime')
  assert.deepEqual([model.minDuration, model.maxDuration, model.defaultDuration], [2, 45, 5])
  for (const [prefix, max] of [['image-', 50], ['video-', 10]]) {
    const limit = prefix === 'image-' ? model.maxReferenceImages : model.maxReferenceVideos
    const indexes = new Set(Array.from({ length: max }, (_, i) => i + 1))
    assert.equal(ui.referenceInputSlots(indexes, prefix, limit).length, max)
    assert.equal(ui.videoInputLimitError('node', prefix + max, [], model), null)
    assert.match(ui.videoInputLimitError('node', prefix + (max + 1), [], model), new RegExp(String(max)))
  }
  const refs = count => Array.from({ length: count }, (_, i) => 'https://cdn.example/' + i)
  const h = harness([completed])
  await h.run({ videoModel: model.id }, refs(50), refs(10))
  assert.deepEqual(h.uploads.map(args => args[2]), refs(50))
  assert.deepEqual(h.calls[0].payload.video_urls, refs(10))
  for (const [size, images, videos, prompt, message] of [
    ['auto', [], [], '', /提示词或至少一个参考素材/],
    ['1536x1024', [], [], 'test', /暂不支持/],
    ['1024x1536', [], [], 'test', /暂不支持/],
    ['auto', refs(51), [], 'test', /50 张/],
    ['auto', [], refs(11), 'test', /10 个/],
    ['auto', [], ['asset://private'], 'test', /公网视频网址/],
  ]) {
    const invalid = harness()
    await assert.rejects(invalid.run({ videoModel: model.id, size }, images, videos, prompt), message)
    assert.equal(invalid.calls.length + invalid.uploads.length, 0)
  }
  const privateUpload = harness([{ data: { url: 'asset://not-public' } }])
  await assert.rejects(privateUpload.run({ videoModel: model.id }, [], ['data:video/mp4;base64,Y2xpcA==']), /公网 HTTP/)
  assert.equal(privateUpload.calls.length, 1)
  assert.equal(videoCanvasSize(model.id, '1536x1024'), 'auto')
  assert.equal(videoCanvasSize(model.id, '21:9'), '2016x864')
  assert.equal(videoCanvasSize('seedance-2.5', '2016x864'), '1536x864')
  assert.equal(videoCanvasSize('muse-video-ext', 'auto'), 'auto')
})

test('Muse node grows to Image 9 but never Image 10, and exposes no video input', () => {
  for (let count = 0; count <= 9; count++) {
    const indexes = new Set(Array.from({ length: count }, (_, i) => i + 1))
    const slots = plain(ui.referenceInputSlots(indexes, 'image-', muse.maxReferenceImages))
    assert.equal(slots.length, Math.min(9, count + 1))
    assert.equal(slots.filter(slot => slot.connected).length, count)
  }
  assert.deepEqual(plain(ui.referenceInputSlots(new Set(), 'video-', muse.maxReferenceVideos)), [])
  const edges = Array.from({ length: 9 }, (_, i) => ({ target: 'muse', targetHandle: `image-${i + 1}` }))
  assert.match(ui.videoInputLimitError('muse', 'image-10', edges, muse), /9.*参考图/)
  assert.match(ui.videoInputLimitError('muse', 'video-1', [], muse), /0.*参考视频/)
  assert.equal(ui.videoInputLimitError('muse', 'image-9', edges.slice(0, 8), muse), null)
  assert.equal(muse.id, 'muse-video-ext')
})

test('switching to Muse keeps first nine images, preserves source nodes and removes unsupported video links', () => {
  const nodes = [{ id: 'out', data: { kind: 'video' } }, { id: 'clip', data: { kind: 'video-reference' } }, ...Array.from({ length: 12 }, (_, i) => ({ id: `ref-${i}`, data: { kind: 'reference' } }))]
  const edges = [...nodes.slice(2).map((node, i) => ({ source: node.id, target: 'out', targetHandle: `image-${i + 1}` })), { source: 'clip', target: 'out' }, { source: 'ref-0', target: 'elsewhere', targetHandle: 'image-1' }]
  const original = JSON.stringify({ nodes, edges })
  const result = plain(ui.limitVideoInputEdges(edges, nodes, 'out', muse))
  assert.equal(result.length, 10)
  assert.deepEqual(result.slice(0, 9).map(edge => edge.source), nodes.slice(2, 11).map(node => node.id))
  assert.equal(result.at(-1).target, 'elsewhere')
  assert.equal(JSON.stringify({ nodes, edges }), original)
})
