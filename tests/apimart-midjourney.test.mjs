import test from 'node:test'
import { openAIModelIds, openAIReferenceLimit, openAIResolutions } from '../src/openAIImages.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { apiMartNanoBanana3Model, falImageEndpoint, falImageReferenceLimit, imageModelForProvider, nanoBanana3Model, supportsTransparentPng } from '../src/falImageModels.ts'
import { apiMartVideoModels } from '../src/apiMartVideoModels.ts'

const serverSource = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const plain = (value) => JSON.parse(JSON.stringify(value))
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText

function declarations(source, names, kind = ts.ScriptKind.TS) {
  const ast = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, kind)
  const selected = ast.statements.filter((statement) => {
    if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) return names.includes(statement.name?.text)
    if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.some((value) => names.includes(value.name.getText(ast)))
    return false
  })
  assert.equal(selected.length, names.length, 'all tested declarations must exist in the implementation')
  return selected.map((value) => value.getText(ast)).join('\n')
}

const serverNames = [
  'UpstreamHttpError', 'apiMartModelConfigs', 'stringValue', 'knownErrorText', 'httpFailureMessage', 'compactJson',
  'parseJsonLikeResponse', 'postJson', 'getJson', 'aspectRatioFromSize', 'apiMartSiblingEndpoint', 'apiMartTaskEndpoint',
  'apiMartTaskData', 'apiMartTaskId', 'apiMartImageFileUrl', 'apiMartImageUrl', 'apiMartMidjourneyImageUrl', 'apiMartMidjourneySize',
  'proxyImageGeneration', 'proxyImageStatus', 'referenceImageUrlsFromBody',
  'apiMartTaskStatus', 'apiMartTaskError', 'apiMartResolution', 'readApiMartImageTask', 'requestApiMartImage',
  'prepareReferenceImages', 'shouldInlineReferenceImage', 'validateReferenceImage', 'parseDataUrl',
  'extensionFromMediaType', 'dataUrlFromImage', 'supportedReferenceMediaTypes', 'maxReferenceImageBytes', 'maxTotalReferenceImageBytes',
]
const serverCode = compile(declarations(serverSource, serverNames))
const modelDisplayCode = compile(declarations(appSource, ['apiMartModels', 'findCanvasImageModel', 'apiModelDisplayName', 'versionModelLabel'], ts.ScriptKind.TSX))
const config = {
  mode: 'apimart', endpoint: 'https://api.apimart.ai/v1/images/generations', apiKey: ' test-key ',
  model: 'midjourney-v8.2', imageSize: '1K', size: '864x1536',
}
const submitted = { code: 200, data: [{ status: 'submitted', task_id: 'task_mj_82' }] }

test('ordinary image tasks return receipts immediately; status never calls a submission endpoint', async () => {
  const h = harness([submitted, { data: { status: 'processing' } }, { data: { status: 'failed', fail_reason: 'declined' } }])
  const result = await h.context.proxyImageGeneration({ config, prompt: 'poster', submitOnly: true })
  assert.deepEqual(plain(result), { requestId: 'task_mj_82' })
  assert.equal(h.calls.length, 1)
  assert.equal(h.waits.length, 0)
  const check = requestId => h.context.proxyImageStatus({ config, requestId })
  await assert.rejects(check('../invalid'), /任务编号/)
  await assert.rejects(check(''), /任务编号/)
  assert.equal((await check(result.requestId)).status, 'pending')
  assert.match((await check(result.requestId)).error, /declined/)
  assert.deepEqual(h.calls.map(call => call.method), ['POST', 'GET', 'GET'])
  assert.ok(h.calls.slice(1).every(call => call.endpoint.endsWith('/v1/midjourney/task_mj_82')))
})

test('non-Midjourney status uses the task API and returns only the requested output', async () => {
  const imageUrl = 'https://cdn.example/finished.png'
  const h = harness([{ data: { status: 'completed', result: { images: [{ url: [imageUrl] }] } } }])
  const status = await h.context.proxyImageStatus({ config: { ...config, model: 'gemini-nano-banana-3' }, requestId: 'task_88' })
  assert.deepEqual(plain(status), { status: 'completed', imageUrl })
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].method, 'GET')
  assert.ok(h.calls[0].endpoint.includes('/v1/tasks/task_88'))
})

test('native outpaint passes the alpha mask and exact work size and returns the submission receipt immediately', async () => {
  const h = harness([submitted])
  const maskUrl = 'data:image/png;base64,bWFzaw=='
  const result = await h.context.requestApiMartImage({ ...config, model: 'gpt-image-2.6-flare' }, '扩展右侧', ['https://cdn.example/source.png'],
    { maskUrl, workSize: { width: 2400, height: 1360 }, submitOnly: true })
  assert.equal(result.requestId, 'task_mj_82')
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].payload.mask_url, maskUrl)
  assert.equal(h.calls[0].payload.size, '2400x1360')
  assert.equal(h.calls[0].payload.resolution, undefined)
  assert.equal(h.calls[0].payload.image_urls.length, 1)
})
const success = {
  id: 'task_mj_82', status: 'SUCCESS', action: 'IMAGINE', progress: '100%',
  grid_image_url: 'https://cdn.example/grid.png',
  image_urls: ['https://cdn.example/single-0.png', 'https://cdn.example/single-1.png', 'https://cdn.example/single-2.png', 'https://cdn.example/single-3.png'],
}

function harness(responses = [submitted, success]) {
  const calls = [], waits = [], localImages = [], uploads = []
  const context = vm.createContext({
    URL, Buffer, Error, apiMartNanoBanana3Model, supportsTransparentPng,
    setTimeout: (callback, delay) => { waits.push(delay); callback() },
    fetchUpstream: async (endpoint, options) => {
      calls.push({ endpoint, method: options.method, headers: plain(options.headers), payload: options.body ? JSON.parse(options.body) : undefined })
      const next = typeof responses === 'function' ? responses(calls.length) : responses[calls.length - 1]
      assert.ok(next, `unexpected upstream request ${calls.length}`)
      return new Response(JSON.stringify(next.body ?? next), { status: next.httpStatus ?? 200 })
    },
    formatUpstreamFetchError: (error) => error.message,
    loadImageBuffer: async (url) => { localImages.push(url); return { buffer: Buffer.from('local-image'), mediaType: 'image/png' } },
    uploadApiMartReferenceImage: async (...args) => { uploads.push(args); return 'https://cdn.example/upload.png' },
  })
  vm.runInContext(serverCode, context)
  return { context, calls, waits, localImages, uploads, run: (overrides = {}, refs = [], prompt = '产品海报') => context.requestApiMartImage({ ...config, ...overrides }, prompt, refs) }
}

function modelDisplayContext() {
  const context = vm.createContext({ apiMartVideoModels, apiMartNanoBanana3Model, falImageModels: [nanoBanana3Model] })
  vm.runInContext(modelDisplayCode, context)
  return context
}

test('generation versions label the recorded image or video model without guessing missing or legacy variants', () => {
  const { versionModelLabel } = modelDisplayContext()
  for (const [model, name] of [
    ['gemini-3-pro-image-preview', 'Nano Banana Pro'], [nanoBanana3Model.id, 'Nano Banana 3'],
    ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst'], ['gpt-image-2.6', 'GPT Image 2.6'],
    ['seedance-2.5', 'Seedance 2.5'], ['muse-video-ext', 'Muse Video'], ['happywan-prime', 'HappyWan Prime'],
    ['local-simulated', '本地模拟'], ['archived-model', 'archived-model'], [undefined, '未记录模型'],
  ]) assert.equal(versionModelLabel({ model }), name)
  assert.equal(versionModelLabel({ seedance: { draft: true } }), 'Seedance 2.5')
})

test('API Mart Nano Banana 3 uses the PNG background switch for text and reference generation only when requested', async () => {
  const model = 'gemini-nano-banana-3'
  const ui = modelDisplayContext()
  assert.equal(ui.findCanvasImageModel(model).id, model)
  assert.equal(ui.apiModelDisplayName(model), 'Nano Banana 3')
  assert.equal(vm.runInContext("apiMartModels[apiMartModels.findIndex(m => m.id === 'gemini-nano-banana-2.1') + 1].id", ui), model)
  const done = { data: { status: 'completed', result: { images: [{ url: ['https://cdn.example/alpha.png'] }] } } }
  const input = { ...config, model, imageSize: '8K' }
  const refs = Array.from({ length: 14 }, (_, i) => `https://cdn.example/${i}.png`)
  for (const references of [[], refs]) {
    const h = harness([submitted, done])
    const output = await h.context.proxyImageGeneration({ config: input, prompt: '透明商品', referenceImageUrls: references, background: 'transparent' })
    assert.equal(output.data[0].url, done.data.result.images[0].url[0])
    assert.deepEqual(h.calls[0].payload, {
      model, prompt: '透明商品', size: '9:16', resolution: '8K', n: 1, background: 'transparent', output_format: 'png',
      ...(references.length && { image_urls: references }),
    })
  }
  const regular = harness([submitted, done])
  await regular.run({ model, imageSize: '2K' })
  assert.deepEqual(regular.calls[0].payload, { model, prompt: '产品海报', size: '9:16', resolution: '2K', n: 1 })
  const invalid = harness([])
  await assert.rejects(invalid.run(input, [...refs, refs[0]]), /14 张/)
  await assert.rejects(invalid.context.proxyImageGeneration({ config, prompt: 'test', background: 'transparent' }), /透明背景/)
  assert.equal(invalid.calls.length, 0)
})

test('API Mart decomposition sends a dedicated PNG task and waits for all ordered result images', async () => {
  const layers = Array.from({ length: 7 }, (_, i) => ({ url: [`https://cdn.example/layer-${i}.png`] }))
  const task = (status, images) => ({ data: { status, result: { images } } })
  const h = harness([submitted, task('processing', layers.slice(0, 1)), task('completed', layers),
    task('completed', [layers[0], {}]), { data: { status: 'failed', error: { message: 'render failed' } } }])
  const input = { ...config, model: 'gemini-nano-banana-3', size: '5:4' }
  const refs = ['https://cdn.example/ref.png']
  const receipt = await h.context.requestApiMartImage(input, '拆分海报', refs, { layerDecomposition: true, submitOnly: true })
  assert.deepEqual(h.calls[0].payload, { model: input.model, size: '5:4', resolution: '2K', prompt: '拆分海报',
    image_urls: refs, layer_decomposition: true, output_format: 'png', n: 1 })
  const poll = () => h.context.readApiMartImageTask(input, receipt.requestId, true)
  assert.equal((await poll()).status, 'pending')
  assert.deepEqual(plain((await poll()).layerUrls), layers.map(item => item.url[0]))
  assert.equal((await poll()).status, 'failed')
  assert.match((await poll()).error, /render failed/)
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 1)
  assert.ok(h.calls.every(call => call.headers.Authorization === 'Bearer test-key'))
})

test('Midjourney v8.2 is selectable and frontend/server capabilities match', () => {
  const context = modelDisplayContext()
  const option = plain(context.findCanvasImageModel('midjourney-v8.2'))
  assert.equal(option.id, 'midjourney-v8.2')
  assert.equal(context.apiModelDisplayName(option.id), 'Midjourney v8.2')
  const server = harness().context
  const capabilities = plain(vm.runInContext("apiMartModelConfigs['midjourney-v8.2']", server))
  for (const key of ['label', 'resolutions', 'defaultResolution', 'maxReferenceImages']) assert.deepEqual(option[key], capabilities[key])
  assert.deepEqual(option.resolutions, ['1K', '2K'])
  assert.equal(capabilities.midjourneyVersion, '8.2')
})

test('Run submits the dedicated Imagine protocol and returns a cropped image, not the grid', async () => {
  const h = harness([submitted, { ...success, status: 'IN_PROGRESS' }, success])
  const result = await h.run()
  assert.deepEqual(h.calls[0], {
    endpoint: 'https://api.apimart.ai/v1/midjourney/generations', method: 'POST',
    headers: { Authorization: 'Bearer test-key', 'Content-Type': 'application/json' },
    payload: { model: 'midjourney', version: '8.2', prompt: '产品海报', size: '9:16', hd: false },
  })
  assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/midjourney/task_mj_82')
  assert.equal(h.calls[1].method, 'GET')
  assert.equal(h.calls.length, 3, 'partial images must not end a Midjourney task early')
  assert.deepEqual(h.waits, [3000, 3000])
  assert.equal(result.data[0].url, success.image_urls[0])
  assert.equal(result.apimart.image_urls.length, 4)
})

test('2K maps to HD, retains custom proxy prefix and reference ordering', async () => {
  const h = harness()
  const inline = 'data:image/png;base64,aW1hZ2U='
  await h.run({ endpoint: 'https://proxy.example/apimart/v1/images/generations?old=1', imageSize: '2K', size: '1200x2132' }, [inline, '/api/assets/local.png', 'https://example.com/ref.png'], '产品 --stylize 50')
  const request = h.calls[0]
  assert.equal(request.endpoint, 'https://proxy.example/apimart/v1/midjourney/generations')
  assert.equal(request.payload.hd, true)
  assert.equal(request.payload.size, '300:533')
  assert.equal(request.payload.prompt, '产品 --stylize 50')
  assert.deepEqual(request.payload.image_urls, [inline, `data:image/png;base64,${Buffer.from('local-image').toString('base64')}`, 'https://example.com/ref.png'])
  assert.deepEqual(h.localImages, ['/api/assets/local.png'])
  assert.equal(h.uploads.length, 0, 'Midjourney accepts inline references without the GPT 2.5 upload path')
  assert.equal(h.calls[1].endpoint, 'https://proxy.example/apimart/v1/midjourney/task_mj_82')
  for (const key of ['resolution', 'n', 'quality', 'speed']) assert.equal(Object.hasOwn(request.payload, key), false)
})

test('an unsupported saved resolution falls back to standard mode', async () => {
  const h = harness()
  await h.run({ imageSize: '4K', size: '1024x1024' })
  assert.equal(h.calls[0].payload.hd, false)
  assert.equal(h.calls[0].payload.size, '1:1')
})

test('nested task IDs and unified completed results are accepted', async () => {
  const h = harness([{ code: 200, data: { task_id: 'nested/id' } }, { data: { status: 'completed', result: { images: [{ url: ['https://cdn.example/unified.png'] }] } } }])
  assert.equal((await h.run()).data[0].url, 'https://cdn.example/unified.png')
  assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/midjourney/nested%2Fid')
  assert.equal(h.context.apiMartTaskId({ id: 'root-id', data: { status: 'submitted' } }), 'root-id')
})

test('native failure reports fail_reason even when a grid exists', async () => {
  const h = harness([submitted, { ...success, status: 'FAILURE', fail_reason: 'prompt moderation rejected' }])
  await assert.rejects(h.run(), /prompt moderation rejected/)
  assert.equal(h.calls.length, 2)
})

test('completed grid-only output is rejected instead of displaying four images as one', async () => {
  const h = harness([submitted, { status: 'SUCCESS', grid_image_url: success.grid_image_url, imageUrl: success.grid_image_url }])
  await assert.rejects(h.run(), /没有找到图片地址/)
})

test('MODAL does not hang or resubmit a billed task', async () => {
  const h = harness([submitted, { status: 'MODAL' }])
  await assert.rejects(h.run(), /需要额外参数/)
  assert.equal(h.calls.filter((value) => value.method === 'POST').length, 1)
})

test('waiting is bounded and timeout warns against duplicate billing', async () => {
  const h = harness((index) => index === 1 ? submitted : { status: 'IN_PROGRESS' })
  await assert.rejects(h.run(), /task_mj_82.*避免重复提交扣费/)
  assert.equal(h.calls.length, 241)
  assert.equal(h.calls.filter((value) => value.method === 'POST').length, 1)
  assert.equal(h.waits.reduce((total, delay) => total + delay, 0), 12 * 60 * 1000)
})

test('invalid ratio, missing key and oversized reference count fail before upstream submission', async () => {
  for (const [overrides, refs, error] of [
    [{ apiKey: '' }, [], /API Key/],
    [{ model: 'unknown' }, [], /可选列表/],
    [{ model: 'gpt-image-2' }, ['/api/assets/fixture.png'], /可选列表/],
    [{ size: '0x1024' }, [], /有效宽高比/],
    [{ size: 'broken' }, [], /有效宽高比/],
    [{ size: '15:1' }, [], /14:1/],
    [{ size: '5:1', imageSize: '2K' }, [], /4:1/],
    [{}, Array(15).fill('https://example.com/image.png'), /在本网站.*14/],
  ]) {
    const h = harness()
    await assert.rejects(h.run(overrides, refs), error)
    assert.equal(h.calls.length, 0)
  }
})

test('upstream HTTP errors preserve the selected model and HD context', async () => {
  const h = harness([{ httpStatus: 403, body: { error: { message: 'model access denied' } } }])
  await assert.rejects(h.run({ imageSize: '2K' }), (error) => error.statusCode === 403 && /model access denied.*Midjourney v8.2.*2K/.test(error.message))
})

test('immediate submission errors preserve the upstream message', async () => {
  const h = harness([{ code: 400, message: 'unsupported prompt' }])
  await assert.rejects(h.run(), /unsupported prompt/)
  assert.equal(h.calls.length, 1)
})

for (const model of ['gemini-3-pro-image-preview', 'gemini-3.1-flash-image-preview', 'gemini-nano-banana-2.1']) {
  test(`${model} submits references and retrieves images through the unified API`, async () => {
    const h = harness([submitted, { data: { status: 'completed', result: { images: [{ url: ['https://cdn.example/nano.png'] }] } } }])
    const refs = ['data:image/png;base64,aW1hZ2U=', 'https://example.com/ref.png']
    assert.equal((await h.run({ model, imageSize: '4K' }, refs)).data[0].url, 'https://cdn.example/nano.png')
    assert.equal(h.calls[0].endpoint, config.endpoint)
    assert.deepEqual(h.calls[0].payload, { model, prompt: '产品海报', size: '9:16', resolution: '4K', n: 1, image_urls: refs })
    assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/tasks/task_mj_82?language=zh')
    assert.deepEqual(h.waits, [1000])
    assert.equal(h.uploads.length, 0, 'Nano Banana references do not require public URL uploads')
  })
}

test('existing GPT Image 2.5 keeps public uploads, lowercase resolution and quality', async () => {
  const h = harness([{ data: [{ url: 'https://cdn.example/gpt.png' }] }])
  await h.run({ model: 'gpt-image-2.5-flare', imageSize: '2K' }, ['/api/assets/local.png'])
  assert.equal(h.calls[0].endpoint, config.endpoint)
  assert.deepEqual(h.calls[0].payload, { model: 'gpt-image-2.5-flare', prompt: '产品海报', size: '9:16', resolution: '2k', n: 1, quality: 'medium', image_urls: ['https://cdn.example/upload.png'] })
  assert.equal(h.uploads.length, 1)
  assert.equal(h.uploads[0][4], false)
})

const gpt26Variants = ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare']

test('retired image providers and their stored keys are removed without changing surviving credentials or video settings', () => {
  const values = new Map()
  const storage = {
    get length() { return values.size },
    key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  const context = vm.createContext({ window: { localStorage: storage }, openAIModelIds, openAIReferenceLimit, openAIResolutions, falImageEndpoint, falImageReferenceLimit, nanoBanana3Model, apiMartNanoBanana3Model, imageModelForProvider, apiMartVideoModels })
  vm.runInContext(compile(declarations(appSource, [
    'API_STORAGE_KEY', 'API_PROFILE_STORAGE_KEY_PREFIX', 'removedApiModes', 'apiModeOptions',
    'defaultApiConfig', 'apiMartApiConfig', 'apiMartModels', 'falImageModels', 'openAIModels', 'providerImageModels', 'apiModelDisplayName', 'findCanvasImageModel',
    'apiModePreset', 'apiProfileStorageKey', 'isApiMode', 'normalizeApiConfig', 'findApiMartVideoModel',
    'readApiStorage', 'readStoredApiProfile', 'readStoredApiConfig',
  ], ts.ScriptKind.TSX)), context)
  const active = 'node-banana-api-config', profiles = 'node-banana-api-profile:', families = 'node-banana-change2pro-profile:'
  const mart = { mode: 'apimart', apiKey: 'retained-fixture', endpoint: 'https://example.invalid/generate', model: 'gpt-image-2',
    imageSize: '2K', videoModel: 'MiniMax-H3', videoResolution: '2K', videoDuration: 10 }
  for (const retired of ['grsai', 'change2pro']) {
    storage.setItem(active, JSON.stringify({ mode: retired, apiKey: 'retired-fixture' }))
    for (const key of [profiles + 'grsai', profiles + 'change2pro', families + 'image2', families + 'nanoBanana', families + 'other']) storage.setItem(key, 'retired-fixture')
    storage.setItem(profiles + 'apimart', JSON.stringify({ ...mart, change2ProFamily: 'image2' }))
    storage.setItem(profiles + 'fal', JSON.stringify({ mode: 'fal', model: 'gpt-image-2', apiKey: 'stale-key' }))
    storage.setItem('unrelated', 'keep')
    assert.equal(context.readStoredApiConfig().mode, 'mock')
    assert.deepEqual([...values.keys()].sort(), [profiles + 'apimart', profiles + 'fal', 'unrelated'].sort())
    const migrated = JSON.parse(storage.getItem(profiles + 'apimart'))
    assert.equal(migrated.change2ProFamily, undefined)
    assert.equal(migrated.model, 'gemini-3-pro-image-preview')
    for (const field of ['endpoint', 'apiKey', 'imageSize', 'videoModel', 'videoResolution', 'videoDuration']) assert.equal(migrated[field], mart[field])
    assert.equal(context.readStoredApiProfile('fal').model, migrated.model)
    assert.equal(context.readStoredApiProfile('fal').apiKey, '')
    storage.setItem(active, JSON.stringify(mart))
    assert.deepEqual(plain(context.readStoredApiConfig()), migrated)
    assert.equal(storage.getItem(active), JSON.stringify(context.readStoredApiConfig()))
  }
  assert.deepEqual(plain(vm.runInContext('apiModeOptions.map(({ value }) => value)', context)), ['apimart', 'openai', 'fal', 'mock'])
  storage.setItem(profiles + 'openai', JSON.stringify({ ...mart, mode: 'openai' }))
  context.readStoredApiConfig()
  const official = context.readStoredApiProfile('openai')
  assert.equal(official.model, 'gpt-image-2.6-flare')
  assert.equal(official.apiKey, '')
  assert.equal(official.endpoint, '')
  assert.doesNotMatch(storage.getItem(profiles + 'openai'), /retained-fixture|example.invalid/)
  assert.equal(context.readStoredApiProfile('apimart').apiKey, mart.apiKey)
  assert.deepEqual(plain(context.providerImageModels('openai').map(m => m.id)), openAIModelIds)
  for (const mode of ['apimart', 'fal', 'openai']) {
    for (const version of ['2.5', '2.6']) for (const variant of ['flare', 'sunburst']) {
      const model = 'gpt-image-' + version + '-' + variant
      assert.equal(context.normalizeApiConfig(mode, { model }).model, model)
    }
  }
})

test('retired generation modes cannot submit an image request', async () => {
  const context = vm.createContext({ calls: 0, requestApiMartImage: () => { context.calls++ } })
  vm.runInContext(compile(declarations(serverSource, ['UpstreamHttpError', 'proxyImageGeneration'])), context)
  for (const mode of ['grsai', 'change2pro']) {
    await assert.rejects(context.proxyImageGeneration({ config: { ...config, mode }, prompt: 'test' }), err => err.statusCode === 400)
  }
  assert.equal(context.calls, 0)
})

test('Seedream 5.5 is selectable with matching image capabilities', () => {
  const context = modelDisplayContext()
  const option = plain(context.findCanvasImageModel('seedream-5-5'))
  assert.equal(option.id, 'seedream-5-5')
  assert.equal(context.apiModelDisplayName(option.id), 'Seedream 5.5')
  const capabilities = plain(vm.runInContext("apiMartModelConfigs['seedream-5-5']", harness().context))
  for (const key of ['label', 'resolutions', 'defaultResolution', 'maxReferenceImages']) assert.deepEqual(option[key], capabilities[key])
  assert.deepEqual(option.resolutions, ['1K', '1.5K', '2K'])
  assert.equal(option.defaultResolution, '2K')
  assert.equal(option.maxReferenceImages, 10)
})

for (const imageSize of ['1K', '1.5K', '2K']) {
  test(`Seedream 5.5 sends ${imageSize} and reads its native async result`, async () => {
    const h = harness([{ task_id: 'task_seedream55', status: 'submitted' },
      { status: 'PROCESSING' }, { status: 'SUCCESS', result: { images: [{ url: ['https://cdn.example/seedream55.png'] }] } }])
    assert.equal((await h.run({ model: 'seedream-5-5', imageSize })).data[0].url, 'https://cdn.example/seedream55.png')
    assert.equal(h.calls[0].endpoint, config.endpoint)
    assert.deepEqual(h.calls[0].payload, { model: 'seedream-5-5', prompt: '产品海报', size: '9:16', resolution: imageSize, n: 1 })
    assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/tasks/task_seedream55?language=zh')
    assert.equal(h.calls.filter(call => call.method === 'POST').length, 1)
  })
}

test('Seedream 5.5 keeps ten references in order and rejects eleven before reading or submitting', async () => {
  const refs = ['data:image/png;base64,aW1hZ2U=', '/api/assets/local.png',
    ...Array.from({ length: 8 }, (_, i) => `https://example.com/ref-${i}.png`)]
  const h = harness([{ data: [{ url: 'https://cdn.example/seedream55.png' }] }])
  await h.run({ model: 'seedream-5-5', imageSize: '4K' }, refs)
  assert.deepEqual(h.calls[0].payload.image_urls, [refs[0], `data:image/png;base64,${Buffer.from('local-image').toString('base64')}`, ...refs.slice(2)])
  assert.equal(h.calls[0].payload.resolution, '2K', 'unsupported saved resolutions use the model default')
  assert.equal(h.uploads.length, 0, 'Seedream accepts inline references directly')
  const excess = harness()
  await assert.rejects(excess.run({ model: 'seedream-5-5' }, [...refs, '/api/assets/extra.png']), /Seedream 5.5.*10 张参考图/)
  assert.equal(excess.calls.length, 0)
  assert.equal(excess.localImages.length, 0)
  assert.equal(excess.uploads.length, 0)
})

test('Seedream 5.5 reports rate limits and native task failure without retrying a paid submission', async () => {
  const limited = harness([{ httpStatus: 429, body: { error: { message: 'rate limit exceeded' } } }])
  await assert.rejects(limited.run({ model: 'seedream-5-5' }), /rate limit exceeded.*Seedream 5.5/)
  assert.equal(limited.calls.length, 1)
  const failed = harness([submitted, { status: 'FAILURE', fail_reason: 'generation rejected' }])
  await assert.rejects(failed.run({ model: 'seedream-5-5' }), /generation rejected/)
  assert.equal(failed.calls.filter(call => call.method === 'POST').length, 1)
})

for (const model of gpt26Variants) {
  test(`${model} is selectable with matching frontend/server limits`, () => {
    const context = modelDisplayContext()
    const option = plain(context.findCanvasImageModel(model))
    assert.equal(option.id, model)
    assert.equal(context.apiModelDisplayName(option.id), model.endsWith('sunburst') ? 'GPT Image 2.6 Sunburst' : 'GPT Image 2.6 Flare')
    const capabilities = plain(vm.runInContext(`apiMartModelConfigs['${model}']`, harness().context))
    for (const key of ['label', 'resolutions', 'defaultResolution', 'maxReferenceImages']) assert.deepEqual(option[key], capabilities[key])
    assert.deepEqual(option.resolutions, ['1K', '2K', '4K'])
    assert.equal(option.maxReferenceImages, 16)
  })

  for (const imageSize of ['1K', '2K', '4K']) {
    test(`${model} submits ${imageSize} with auto quality and polls the image result`, async () => {
      const h = harness([submitted, { data: { status: 'completed', result: { images: [{ url: ['https://cdn.example/gpt26.png'] }] } } }])
      assert.equal((await h.run({ model, imageSize })).data[0].url, 'https://cdn.example/gpt26.png')
      assert.equal(h.calls[0].endpoint, config.endpoint)
      assert.deepEqual(h.calls[0].payload, { model, prompt: '产品海报', size: '9:16', resolution: imageSize.toLowerCase(), quality: 'auto', n: 1 })
      assert.equal(h.calls[1].endpoint, 'https://api.apimart.ai/v1/tasks/task_mj_82?language=zh')
      assert.equal(h.uploads.length, 0)
    })
  }

  test(`${model} passes native transparent PNG settings for API Mart text, reference and layer requests`, async () => {
    const src = 'https://cdn.example/ref.png', mask = 'https://cdn.example/mask.png'
    for (const [refs, maskUrl] of [[[], undefined], [[src], undefined], [[src], mask]]) {
      const h = harness([{ data: [{ url: 'https://cdn.example/gpt26.png' }] }])
      await h.context.proxyImageGeneration({ config: { ...config, model, imageSize: '2K' },
        prompt: '贴纸', referenceImageUrls: refs, maskUrl, background: 'transparent' })
      assert.deepEqual(h.calls[0].payload, {
        model, prompt: '贴纸', size: '9:16', resolution: '2k', quality: 'auto', n: 1,
        background: 'transparent', output_format: 'png',
        ...(refs.length && { image_urls: ['https://cdn.example/upload.png'] }), ...(maskUrl && { mask_url: maskUrl }),
      })
    }
  })

  test(`${model} prepares up to 16 public references in input order and rejects 17 before uploading`, async () => {
    const refs = Array.from({ length: 16 }, (_, index) => `/api/assets/ref-${index}.png`)
    const h = harness([{ data: [{ url: 'https://cdn.example/gpt26.png' }] }])
    await h.run({ model, imageSize: '3K' }, refs)
    assert.deepEqual(h.uploads.map((args) => args[2]), refs)
    assert.deepEqual(h.uploads.map((args) => args[3]), refs.map((_, index) => index))
    assert.ok(h.uploads.every((args) => args[4] === false))
    assert.equal(h.calls[0].payload.image_urls.length, 16)
    assert.equal(h.calls[0].payload.resolution, '1k', 'unsupported saved resolutions use the model default')
    const excess = harness()
    await assert.rejects(excess.run({ model }, [...refs, '/api/assets/extra.png']), /GPT Image 2.6.*16 张参考图/)
    assert.equal(excess.uploads.length, 0)
    assert.equal(excess.calls.length, 0)
  })

  test(`${model} preserves upstream access and task failures without returning a different model`, async () => {
    const denied = harness([{ httpStatus: 403, body: { error: { message: 'model access denied' } } }])
    await assert.rejects(denied.run({ model }), /model access denied.*GPT Image 2.6/)
    assert.equal(denied.calls.length, 1)
    assert.equal(denied.calls[0].payload.model, model)
    const failed = harness([submitted, { data: { status: 'failed', error: { message: 'generation failed upstream' } } }])
    await assert.rejects(failed.run({ model }), /generation failed upstream/)
    assert.equal(failed.calls.filter((call) => call.method === 'POST').length, 1)
  })
}

test('legacy GPT Image 2.6 uses Flare without a third menu entry or mutating the saved request', async () => {
  const context = modelDisplayContext()
  assert.deepEqual(plain(vm.runInContext("apiMartModels.filter(option => option.id.startsWith('gpt-image-2.6')).map(option => option.id)", context)), gpt26Variants)
  assert.equal(context.findCanvasImageModel('gpt-image-2.6').id, 'gpt-image-2.6-flare')
  assert.equal(context.apiModelDisplayName('gpt-image-2.6'), 'GPT Image 2.6 Flare')
  const h = harness([{ data: [{ url: 'https://cdn.example/gpt26.png' }] }])
  const saved = Object.freeze({ ...config, model: 'gpt-image-2.6', imageSize: '4K' })
  await h.context.requestApiMartImage(saved, '保持原图主体', ['/api/assets/ref.png'])
  assert.equal(saved.model, 'gpt-image-2.6')
  assert.equal(h.calls[0].payload.model, 'gpt-image-2.6-flare')
  assert.equal(h.calls[0].payload.resolution, '4k')
  assert.equal(h.calls[0].payload.quality, 'auto')
  assert.equal(h.uploads.length, 1)
})
