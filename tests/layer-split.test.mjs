import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { createCanvas, Image, ImageData } from '@napi-rs/canvas'
import { initializeCanvas, writePsd, readPsd } from 'ag-psd'
import { createLayerSplitService, pngDimensions } from '../server/layerSplitPlugin.ts'
import { createLayerDocument, renderLayerDocument, buildLayerPsd, moveRasterLayer, validateLayerDocument, loadLayerImage, rasterizeLayer } from '../src/layerDocument.ts'
import { contentFrame, hitLayer, identityTransform, layerFrame, moveLayerContent, readLayerAlpha, resizeLayerContent, withLayerLocks } from '../src/layerLayout.ts'
import { layerHorizon, layerStackCamera, unprojectLayerPoint } from '../src/layerPerspective.ts'

import { apiMartNanoBanana3Model, nanoBanana3Model, nanoDecompositionModel } from '../src/falImageModels.ts'
import { prepareNanoLayerInput, collectLayerSplit, submitNanoLayerSplit } from '../src/layerSplitClient.ts'
import { readFalApiKey, saveFalApiKey } from '../src/falConfig.ts'

initializeCanvas(createCanvas, (width, height) => new ImageData(width, height))
const plain = value => JSON.parse(JSON.stringify(value))
const job = { requestId: 'layer-task-1234', numLayers: 4, width: 300, height: 180, caption: '' }
function image(width = 30, height = 18, color = '#d6d6d6', shape = false) {
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = color
  context.fillRect(shape ? width / 4 : 0, shape ? height / 4 : 0, shape ? width / 2 : width, shape ? height / 2 : height)
  return canvas
}
const png = image().toBuffer('image/png')
const pngUrl = `data:image/png;base64,${png.toString('base64')}`
const images = [image(30, 18), image(30, 18, '#ff000080', true)]
function sampleDoc() {
  return createLayerDocument(job, images.map(canvas => ({ imageUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height })))
}
async function serviceHarness(responses, dependencies = {}) {
  const calls = []
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'canvas-layer-api-'))
  const service = createLayerSplitService({
    cacheDir,
    ...dependencies,
    loadImageBuffer: async url => ({ buffer: Buffer.from(url.split(',')[1], 'base64'), mediaType: 'image/png' }),
    fetchUpstream: async (url, init) => {
      calls.push({ url, ...init, body: init.body ? JSON.parse(init.body) : undefined })
      const value = responses[calls.length - 1]
      assert.ok(value, `unexpected request ${calls.length}`)
      return value instanceof Response ? value : new Response(JSON.stringify(value))
    },
  })
  return { service, calls, cacheDir }
}

test('automatic layer submission uses the fixed Nano Banana endpoint and fal credential', async () => {
  const h = await serviceHarness([{ request_id: job.requestId, status_url: 'https://attacker.example/steal' }])
  assert.deepEqual(await h.service.submit({ apiKey: ' fal-test-key ', model: nanoDecompositionModel, imageUrl: pngUrl, numLayers: 4, caption: ' 产品与背景 ' }), { requestId: job.requestId })
  assert.equal(h.calls[0].url, 'https://queue.fal.run/' + nanoDecompositionModel)
  assert.equal(h.calls[0].headers.Authorization, 'Key fal-test-key')
  assert.equal(h.calls[0].redirect, 'error')
  assert.deepEqual(h.calls[0].body, { image_url: pngUrl, num_layers: 4, resolution: '2K', aspect_ratio: 'auto', prompt: '产品与背景' })
})

test('Nano Banana 3 validates ordered layer prompts and tracks the existing decomposition task', async () => {
  const names = ['背景', '产品', '文字']
  const task = { requestId: job.requestId, apiKey: 'fal-test-key', model: nanoDecompositionModel }
  const input = { ...task, numLayers: 3, imageUrl: pngUrl, caption: '产品海报', layerDescriptions: names, aspectRatio: '3:2' }
  const h = await serviceHarness([
    { request_id: job.requestId }, new Response(null, { status: 404 }), { status: 'COMPLETED' },
    { layers: names.map((_, i) => ({ url: 'https://fal.media/layer-' + i + '.png' })) },
    ...names.map(() => new Response(png)),
  ])
  assert.deepEqual(await h.service.submit(input), { requestId: job.requestId })
  assert.ok(h.calls[0].url.endsWith(nanoDecompositionModel))
  assert.deepEqual(h.calls[0].body, { image_url: pngUrl, num_layers: 3, layers: names, resolution: '2K', aspect_ratio: '3:2', prompt: '产品海报' })
  assert.equal((await h.service.status(task)).status, 'COMPLETED')
  assert.equal(h.calls[1].url, 'https://queue.fal.run/google/nano-banana-3/requests/' + job.requestId + '/status')
  assert.equal(h.calls[2].url, 'https://queue.fal.run/' + nanoDecompositionModel + '/requests/' + job.requestId + '/status')
  assert.equal((await h.service.result(task)).images.length, 3)
  assert.equal(h.calls.filter(call => call.method === 'POST').length, 1)
  const invalid = await serviceHarness([])
  for (const patch of [{ layerDescriptions: ['', 'a', 'b'] }, { layerDescriptions: ['背景'] }, { numLayers: 7 }, { aspectRatio: '5:11' }]) {
    await assert.rejects(invalid.service.submit({ ...input, ...patch }), /3–6|比例/)
  }
  assert.equal(invalid.calls.length, 0)
  const wrongPayload = await serviceHarness([{ images: names.map(() => ({ url: 'https://fal.media/test.png' })) }])
  await assert.rejects(wrongPayload.service.result(task), /3–6/)
})

test('resumed Nano Banana decomposition restores source framing, Z order, names and transparent PNGs', async t => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    if (url === '/api/images/cache') return Response.json({ imageUrl: body.imageUrl })
    assert.deepEqual(body, { requestId: job.requestId, model: nanoDecompositionModel })
    if (url.endsWith('/status')) return Response.json({ status: 'COMPLETED' })
    assert.ok(url.endsWith('/result'))
    return Response.json({ images: outputs })
  })
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const base = image(10, 7, '#0099dd'), subject = image(10, 7, '#ff0000', true), detail = createCanvas(10, 7)
  const detailCtx = detail.getContext('2d')
  detailCtx.fillStyle = '#ffff00'; detailCtx.fillRect(4, 3, 1, 1)
  const source = createCanvas(10, 7)
  for (const canvas of [base, subject, detail]) source.getContext('2d').drawImage(canvas, 0, 0)
  const sourceUrl = source.toDataURL('image/png')
  const prepared = await prepareNanoLayerInput(sourceUrl, 10, 7)
  assert.equal(prepared.aspectRatio, '3:2')
  assert.deepEqual(prepared.frame, { width: 12, height: 8, x: 1, y: 0, contentWidth: 10, contentHeight: 7 })
  const outputs = await Promise.all([detail, subject, base].map(async canvas => ({
    imageUrl: (await prepareNanoLayerInput(canvas.toDataURL('image/png'), 10, 7)).imageUrl,
    width: prepared.frame.width, height: prepared.frame.height,
  })))
  const names = ['背景', '主体', '高光']
  const doc = await collectLayerSplit({ ...job, width: 10, height: 7, model: nanoDecompositionModel, frame: prepared.frame, layerDescriptions: names }, () => {}, undefined, sourceUrl)
  assert.deepEqual([doc.width, doc.height, doc.nativeWidth, doc.nativeHeight], [10, 7, 10, 7])
  assert.deepEqual(doc.layers.map(layer => layer.name), names)
  assert.deepEqual((await renderLayerDocument(doc)).toBuffer('image/png'), source.toBuffer('image/png'))
  for (const [index, canvas] of [base, subject, detail].entries()) {
    const actual = await loadLayerImage(doc.layers[index].imageUrl)
    const rgba = createCanvas(10, 7); rgba.getContext('2d').drawImage(actual, 0, 0)
    assert.deepEqual(rgba.toBuffer('image/png'), canvas.toBuffer('image/png'))
  }
})

test('switching automatic split to fal never forwards the stored API Mart profile', async t => {
  const previous = readFalApiKey()
  t.after(() => saveFalApiKey(previous))
  saveFalApiKey('fal-test')
  const source = image(32, 18).toDataURL('image/png')
  const access = { apiKey: 'mart-test', endpoint: 'https://api.apimart.ai/v1/images/generations' }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/layers/submit')
    assert.deepEqual(JSON.parse(init.body), {
      model: nanoDecompositionModel, apiKey: 'fal-test', imageUrl: source, aspectRatio: '16:9', numLayers: 4, caption: '',
    })
    return Response.json({ requestId: job.requestId })
  })
  const receipt = await submitNanoLayerSplit({ provider: 'fal', imageUrl: source, width: 32, height: 18, numLayers: 4, caption: '' }, access)
  assert.equal(receipt.model, nanoDecompositionModel)
  assert.doesNotMatch(JSON.stringify(receipt), /apiKey|fal-test|mart-test|endpoint|base64/)
})

test('API Mart auto split builds a prompt, resumes with the current key and keeps every returned PNG in order', async t => {
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const model = apiMartNanoBanana3Model.id
  const access = { apiKey: 'mart-test', endpoint: 'https://api.apimart.ai/v1/images/generations' }
  const submissions = [], reads = []
  const outputs = [image(32, 18), image(32, 18, '#ff000080', true)]
  const h = await serviceHarness(outputs.map(canvas => new Response(canvas.toBuffer('image/png'))), {
    imageModels: { [model]: apiMartNanoBanana3Model },
    submitMart: async (config, prompt, refs) => {
      submissions.push({ config, prompt, refs })
      return { requestId: 'task_split_123' }
    },
    readMart: async (config, id) => {
      reads.push({ config, id })
      if (reads.length === 1) throw new Error('interrupted')
      return { status: 'completed', layerUrls: ['https://cdn.example/base.png', 'https://cdn.example/front.png'] }
    },
  })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.ok(url.startsWith('/api/layers/apimart/'))
    const body = JSON.parse(init.body)
    assert.equal(body.apiKey, undefined)
    assert.equal(body.task, 'decomposition')
    assert.equal(body.model, model)
    return Response.json(await (url.endsWith('/submit') ? h.service.martSubmit(body) : h.service.martStatus(body)))
  })
  const input = { provider: 'apimart', imageUrl: outputs[0].toDataURL('image/png'), width: 32, height: 18, numLayers: 3,
    layerDescriptions: ['背景', '产品', '文字'], caption: '保留反光' }
  const receipt = await submitNanoLayerSplit(input, access)
  assert.equal(receipt.model, model)
  assert.doesNotMatch(JSON.stringify(receipt), /apiKey|mart-test|endpoint|base64/)
  assert.equal(submissions[0].config.layerDecomposition, true)
  assert.match(submissions[0].prompt, /3 个.*背景[\s\S]*1. 背景\n2. 产品\n3. 文字\n保留反光/)
  assert.equal(submissions[0].refs.length, 1)
  await assert.rejects(collectLayerSplit(receipt, () => {}, undefined, input.imageUrl, access), /interrupted/)
  const resumed = { ...access, apiKey: 'updated' }
  const doc = await collectLayerSplit(plain(receipt), () => {}, undefined, input.imageUrl, resumed)
  assert.equal(submissions.length, 1)
  assert.deepEqual(reads.map(r => [r.id, r.config.apiKey]), [['task_split_123', 'mart-test'], ['task_split_123', 'updated']])
  assert.deepEqual(doc.layers.map(layer => [layer.name, layer.locked]), [['背景', true], ['图层 2', false]])
  for (const [i, layer] of doc.layers.entries()) {
    const bytes = await readFile(path.join(h.cacheDir, path.basename(layer.imageUrl)))
    assert.deepEqual(bytes, outputs[i].toBuffer('image/png'))
    assert.equal(h.calls[i].headers, undefined)
  }
})

test('API Mart split validates models, counts and credentials and can submit an empty user caption', async () => {
  const model = apiMartNanoBanana3Model.id
  const input = { model, task: 'decomposition', imageUrl: pngUrl, numLayers: 7,
    config: { apiKey: 'key', endpoint: 'https://api.apimart.ai/v1/images/generations' } }
  const requests = []
  const h = await serviceHarness([], {
    imageModels: { [model]: apiMartNanoBanana3Model, 'seedream-5-5': {} },
    submitMart: async (cfg, prompt) => { requests.push(prompt); return { requestId: job.requestId } },
    readMart: async () => ({ status: 'completed', layerUrls: ['https://cdn.example/bg.png', 'http://localhost/x.png'] }),
  })
  for (const patch of [{ config: {} }, { model: 'seedream-5-5' }, { numLayers: 8 }, { numLayers: 1 }, { layerDescriptions: ['主体'] }]) {
    await assert.rejects(h.service.martSubmit({ ...input, ...patch }), err => err.statusCode === 400)
  }
  await h.service.martSubmit(input)
  assert.equal(requests.length, 1)
  assert.match(requests[0], /7 个.*透明前景/)
  await assert.rejects(h.service.martStatus({ ...input, requestId: job.requestId }), /不受支持/)
  assert.equal(h.calls.length, 0)
})

test('invalid inputs and missing key do not make paid requests', async () => {
  const h = await serviceHarness([])
  const input = { apiKey: 'test', model: nanoDecompositionModel, imageUrl: pngUrl, numLayers: 4 }
  await assert.rejects(h.service.submit({ ...input, apiKey: '' }), /fal API Key/)
  for (const model of [undefined, 'qwen', 'fal-ai/qwen-image-layered']) {
    await assert.rejects(h.service.submit({ ...input, model }), /Nano Banana 3/)
  }
  for (const count of [2, 7, 4.2, '4']) await assert.rejects(h.service.submit({ ...input, numLayers: count }), /3–6/)
  await assert.rejects(h.service.submit({ ...input, imageUrl: 'http://localhost/private' }), /重新打开/)
  await assert.rejects(h.service.status({ apiKey: 'test', requestId: '../anything' }), /编号无效/)
  assert.equal(h.calls.length, 0)
})

test('saved legacy jobs with or without a model resume on their original queue', async () => {
  const h = await serviceHarness([{ status: 'IN_QUEUE', queue_position: 2 }, { status: 'IN_PROGRESS' }, { status: 'COMPLETED' }])
  for (const [model, status] of [[undefined, 'IN_QUEUE'], ['qwen', 'IN_PROGRESS'], ['qwen', 'COMPLETED']]) {
    assert.equal((await h.service.status({ apiKey: 'test', requestId: job.requestId, model })).status, status)
  }
  assert.ok(h.calls.every(call => call.method === 'GET' && call.url === `https://queue.fal.run/fal-ai/qwen-image-layered/requests/${job.requestId}/status`))
  const failed = await serviceHarness([{ status: 'COMPLETED', error: 'fal-test-key rejected' }])
  await assert.rejects(failed.service.status({ apiKey: 'fal-test-key', requestId: job.requestId }), error => !error.message.includes('fal-test-key') && error.message.includes('[redacted]'))
  assert.equal(failed.calls.length, 1)
  const rejected = await serviceHarness([new Response(JSON.stringify({ detail: 'Insufficient balance' }), { status: 403 })])
  await assert.rejects(rejected.service.submit({ apiKey: 'test', model: nanoDecompositionModel, imageUrl: pngUrl, numLayers: 4 }), error => error.statusCode === 403)
  assert.equal(rejected.calls.length, 1)
})

test('all returned layers are cached without credentials; PNG alpha and order remain intact', async () => {
  const h = await serviceHarness([
    { images: [{ url: 'https://v3b.fal.media/base.png' }, { url: 'https://v3b.fal.media/object.png' }] },
    new Response(images[0].toBuffer('image/png')), new Response(images[1].toBuffer('image/png')),
  ])
  const result = await h.service.result({ apiKey: 'test', requestId: job.requestId })
  assert.equal(result.images.length, 2)
  for (const [index, layer] of result.images.entries()) {
    assert.deepEqual({ width: layer.width, height: layer.height }, { width: 30, height: 18 })
    const bytes = await readFile(path.join(h.cacheDir, path.basename(layer.imageUrl)))
    assert.deepEqual(bytes, images[index].toBuffer('image/png'))
    assert.equal(h.calls[index + 1].headers, undefined, 'credentials never go to asset CDN')
  }
  assert.match(result.images[0].imageUrl, /^\/api\/projects\/assets\//)
})

test('unsafe asset locations, inconsistent sizes and non-PNG responses fail without partial success', async () => {
  for (const url of ['http://v3b.fal.media/a.png', 'https://example.com/a.png', 'https://fal.media.attacker.com/a.png', 'https://user:pass@fal.media/a.png']) {
    const h = await serviceHarness([{ images: [{ url }, { url: 'https://fal.media/b.png' }] }])
    await assert.rejects(h.service.result({ apiKey: 'test', requestId: job.requestId }), /地址/)
    assert.equal(h.calls.length, 1)
  }
  const mismatch = await serviceHarness([{ images: [{ url: 'https://fal.media/a.png' }, { url: 'https://fal.media/b.png' }] }, new Response(png), new Response(image(40, 10).toBuffer('image/png'))])
  await assert.rejects(mismatch.service.result({ apiKey: 'test', requestId: job.requestId }), /尺寸不一致/)
  assert.throws(() => pngDimensions(Buffer.from('<html>bad</html>')), /PNG/)
})

test('safety checker failure does not cache or expose blocked images', async () => {
  const h = await serviceHarness([{ has_nsfw_concepts: [true], images: [{ url: 'https://fal.media/a.png' }] }])
  await assert.rejects(h.service.result({ apiKey: 'test', requestId: job.requestId }), /内容检查/)
  assert.equal(h.calls.length, 1)
})

test('PSD round trip preserves original dimensions, bottom-to-top order, opacity, names, hidden flags and alpha', async () => {
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const doc = sampleDoc()
  doc.layers[0].name = '原始背景'
  doc.layers[1].name = '透明红色主体'
  doc.layers[1].opacity = 0.6
  const hidden = { ...doc.layers[1], id: 'hidden', name: '隐藏备用', visible: false, opacity: 0.25, x: 9, y: 12 }
  doc.layers.push(hidden)
  const bitmaps = new Map()
  for (const layer of doc.layers) {
    const canvas = createCanvas(doc.width, doc.height)
    const img = await loadLayerImage(layer.imageUrl)
    canvas.getContext('2d').drawImage(img, 0, 0, doc.width, doc.height)
    bitmaps.set(layer.id, canvas)
  }
  const composite = await renderLayerDocument(doc)
  const output = writePsd(buildLayerPsd(doc, composite, bitmaps))
  const restored = readPsd(output, { useImageData: true })
  assert.equal(restored.width, 300); assert.equal(restored.height, 180)
  assert.deepEqual(restored.children.map(layer => layer.name), ['原始背景', '透明红色主体', '隐藏备用'])
  assert.equal(restored.children[2].hidden, true)
  assert.equal(restored.children[2].left, 9); assert.equal(restored.children[2].top, 12)
  assert.ok(Math.abs(restored.children[1].opacity - 0.6) < 1 / 255)
  const alpha = restored.children[1].imageData
  assert.equal(alpha.data[3], 0)
  assert.ok(alpha.data[(90 * 300 + 150) * 4 + 3] > 120)
  const actual = Array.from(restored.imageData.data.slice((90 * 300 + 150) * 4, (90 * 300 + 150) * 4 + 4))
  const expected = Array.from(composite.getContext('2d').getImageData(150, 90, 1, 1).data)
  assert.deepEqual(actual, expected)
  // A correct embedded preview can hide a background that covers the editable foreground.
  const rebuilt = createCanvas(doc.width, doc.height).getContext('2d')
  for (const layer of restored.children) {
    if (layer.hidden) continue
    const bitmap = createCanvas(layer.imageData.width, layer.imageData.height)
    bitmap.getContext('2d').putImageData(layer.imageData, 0, 0)
    rebuilt.globalAlpha = layer.opacity
    rebuilt.drawImage(bitmap, layer.left, layer.top)
  }
  assert.deepEqual(Array.from(rebuilt.getImageData(150, 90, 1, 1).data), expected)
})

test('exploded sheets have a tall near-left edge, recede in depth and fit the viewport', () => {
  for (const [width, height, count, gap] of [[960, 540, 5, 0], [960, 540, 6, 48], [300, 475, 16, 100]]) {
    const paper = { width, height }, viewport = { width: width + 48, height: height + 20 }
    const camera = layerStackCamera(paper, viewport, count, gap, true)
    const yaw = camera.yaw * Math.PI / 180
    function project(x, y, index) {
      const z = (index + 1 - count) * camera.spacing
      const w = 1 - (z * Math.cos(yaw) - x * Math.sin(yaw)) / camera.distance
      assert.ok(w > 0)
      return { x: viewport.width / 2 + camera.x + camera.scale * (x * Math.cos(yaw) + z * Math.sin(yaw)) / w,
        y: viewport.height / 2 + height * (layerHorizon - .5) + camera.y + camera.scale * y / w }
    }
    const left = -width / 2, right = width / 2, top = -height * layerHorizon, bottom = top + height
    const edgeHeight = (x, index) => project(x, bottom, index).y - project(x, top, index).y
    for (let index = 0; index < count; index++) {
      for (const x of [left, right]) for (const y of [top, bottom]) {
        const p = project(x, y, index)
        assert.ok(p.x >= 0 && p.x <= viewport.width && p.y >= 0 && p.y <= viewport.height)
      }
      assert.ok(project(left, top, index).y < project(right, top, index).y)
      assert.ok(project(left, bottom, index).y > project(right, bottom, index).y)
    }
    const ratio = edgeHeight(left, count - 1) / edgeHeight(right, count - 1)
    assert.ok(ratio > 1.9 && ratio < 2.1)
    if (gap) assert.ok(edgeHeight(0, count - 1) > edgeHeight(0, 0))
    else assert.deepEqual(project(left, top, 0), project(left, top, count - 1))
    const flat = layerStackCamera(paper, viewport, count, gap, false)
    assert.deepEqual([flat.yaw, flat.scale, flat.x, flat.y, flat.spacing], [0, 1, 0, 0, 0])
  }
})

test('perspective picking reconstructs source points on both sides of a translated sheet', () => {
  const matrix = { m11: .66, m12: -.025, m14: 1 / 900, m22: .78, m41: -34, m42: 12, m44: 1.18 }
  for (const [x, y] of [[-320, -170], [-265, 155], [0, 0], [285, -151], [320, 170]]) {
    const w = matrix.m14 * x + matrix.m44
    const screen = { x: (matrix.m11 * x + matrix.m41) / w, y: (matrix.m12 * x + matrix.m22 * y + matrix.m42) / w }
    const point = unprojectLayerPoint(matrix, screen)
    assert.ok(Math.abs(point.x - x) < 1e-8 && Math.abs(point.y - y) < 1e-8)
  }
  assert.equal(unprojectLayerPoint(matrix, { x: matrix.m11 / matrix.m14, y: 0 }), undefined)
  assert.equal(unprojectLayerPoint(matrix, { x: 1200, y: 0 }), undefined)
})

test('picking follows raster alpha across scan strips and resizing anchors the opposite content corner', async () => {
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const canvas = createCanvas(21, 200), ctx = canvas.getContext('2d')
  ctx.fillRect(4, 110, 13, 80); ctx.clearRect(5, 120, 9, 40)
  const alpha = readLayerAlpha(await loadLayerImage(canvas.toDataURL('image/png')))
  assert.deepEqual(alpha.bounds, { x: 4, y: 110, width: 13, height: 80 })
  const layer = { x: 10, y: -10, width: 42, height: 400 }
  const frame = layerFrame(layer), bounds = contentFrame(frame, alpha)
  assert.deepEqual(bounds, { x: 18, y: 210, width: 26, height: 160 })
  assert.equal(hitLayer({ x: 30, y: 250 }, frame, alpha), false)
  assert.equal(hitLayer({ x: 18, y: 280 }, frame, alpha), true)
  const transform = resizeLayerContent(identityTransform, bounds, 'nw', { x: -13, y: -80 })
  const resized = contentFrame(layerFrame(layer, transform), alpha)
  assert.equal(transform.scale, 1.5)
  assert.equal(resized.x + resized.width, bounds.x + bounds.width)
  assert.equal(resized.y + resized.height, bounds.y + bounds.height)
  const move = moveLayerContent(identityTransform, bounds, { x: 70, y: -89 }, { width: 200, height: 400 }, { x: 3, y: 3 })
  assert.deepEqual(move, { transform: { x: 69, y: -90, scale: 1 }, guideX: true, guideY: true })
  const legacy = sampleDoc()
  for (const item of legacy.layers) delete item.locked
  const upgraded = withLayerLocks(legacy), reordered = moveRasterLayer(upgraded, upgraded.layers[0].id, 1)
  assert.deepEqual(withLayerLocks(reordered).layers.map(l => l.locked), [false, true])
  assert.ok(legacy.layers.every(item => item.locked === undefined))
})

test('transformed layer PNG placement and reopened PSD reproduce 2D pixels including off-canvas bounds', async () => {
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const canvas = createCanvas(40, 30), ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ff550080'; ctx.fillRect(5, 7, 19, 11); ctx.clearRect(7, 9, 4, 4)
  const doc = createLayerDocument({ ...job, width: 80, height: 60 }, [{ width: 40, height: 30, imageUrl: canvas.toDataURL('image/png') }])
  const layer = { ...doc.layers[0], transform: { x: -23.5, y: 3.75, scale: 1.5 } }
  doc.layers = [layer]
  const bitmap = await rasterizeLayer(layer)
  assert.ok(bitmap.left < 0 && bitmap.canvas.width < layerFrame(layer).width)
  const composite = await renderLayerDocument(doc)
  const pasted = createCanvas(doc.width, doc.height)
  pasted.getContext('2d').drawImage(bitmap.canvas, bitmap.left, bitmap.top)
  const pixels = surface => surface.getContext('2d').getImageData(0, 0, doc.width, doc.height).data
  assert.deepEqual(pixels(pasted), pixels(composite))
  const psd = readPsd(writePsd(buildLayerPsd(doc, composite, new Map([[layer.id, bitmap]])), { noBackground: true }), { useImageData: true })
  const restored = psd.children[0]
  assert.deepEqual([restored.left, restored.top], [bitmap.left, bitmap.top])
  assert.equal(restored.protected.position, true)
  assert.deepEqual(restored.imageData.data, bitmap.canvas.getContext('2d').getImageData(0, 0, bitmap.canvas.width, bitmap.canvas.height).data)
})

test('layer edits keep source document immutable and exported sizes are bounded', () => {
  const doc = sampleDoc()
  const before = JSON.stringify(doc)
  const moved = moveRasterLayer(doc, doc.layers[0].id, 1)
  assert.equal(moved.layers.at(-1).id, doc.layers[0].id)
  assert.equal(JSON.stringify(doc), before)
  assert.throws(() => validateLayerDocument({ ...doc, width: 20000, height: 20000 }), /尺寸/)
  assert.throws(() => validateLayerDocument({ ...doc, layers: [{ ...doc.layers[0], opacity: NaN }] }), /属性/)
  assert.throws(() => validateLayerDocument({ ...doc, layers: [{ ...doc.layers[0], transform: { x: 0, y: 0, scale: -1 } }] }), /位置或缩放/)
})

function functionsFrom(file, names, dependencies = {}) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const functions = []
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) functions.push(node.getText(ast))
    ts.forEachChild(node, visit)
  }
  visit(ast)
  assert.equal(functions.length, names.length)
  const context = vm.createContext({ ...dependencies })
  vm.runInContext(ts.transpileModule(functions.join('\n'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context)
  return context
}

test('project package includes every raster layer and restores edited order without exporting API credentials', async () => {
  const doc = sampleDoc()
  doc.layers[0].visible = false
  doc.layers[1].opacity = 0.5
  const context = functionsFrom('src/App.tsx', ['cleanNode', 'cleanEdge', 'buildPackageProject'], {
    sketchSceneIds: () => [], readModel3DScenes: async () => ({}),
    addImageToProjectPackage: async (_session, _url, index) => `images/${index}.png`,
  })
  const source = { id: 'layers', data: { kind: 'image', status: 'done', imageUrl: '/composite.png', sourceImageUrl: '/source.png', layerDocument: doc, layerSplitJob: job, onOpenLayerSplit() {} } }
  const result = await context.buildPackageProject('qa', '分层测试', [source], [], [])
  assert.equal(result.nodes[0].data.layerDocument.layers[0].imageUrl, 'images/3.png')
  assert.equal(result.nodes[0].data.layerDocument.layers[1].imageUrl, 'images/4.png')
  assert.equal(result.nodes[0].data.onOpenLayerSplit, undefined)
  assert.equal(JSON.stringify(result).includes('apiKey'), false)
  const importer = functionsFrom('vite.config.ts', ['isJsonRecord', 'transformProjectImageValues'])
  const restored = plain(result)
  await importer.transformProjectImageValues(restored, value => `/cache/${value}`)
  assert.equal(restored.nodes[0].data.layerDocument.layers[1].imageUrl, '/cache/images/4.png')
  assert.equal(restored.nodes[0].data.layerDocument.layers[0].visible, false)
  assert.equal(restored.nodes[0].data.layerDocument.layers[1].opacity, 0.5)
})

test('Run creates a connected result with exact source dimensions; failures retain request id for resume', async () => {
  let index = 0
  const submissions = []
  const context = functionsFrom('src/App.tsx', ['submitLayerSplit', 'finishLayerSplit'], {
    AbortController, Map, apiMartNanoBanana3Model, nanoBanana3Model, layerSplitSession: { nodeId: 'original' },
    nodes: [{ id: 'original', position: { x: 0, y: 0 }, data: { imageUrl: '/original.png', title: '原图' } }], edges: [],
    cacheCanvasImage: async () => '/cache.png',
    submitNanoLayerSplit: async (input, access) => {
      submissions.push([input.provider, access])
      return { ...job, model: nanoDecompositionModel, width: input.width, height: input.height }
    },
    findImageResultPosition: node => node.position,
    id: prefix => `${prefix}-${++index}`, MarkerType: { ArrowClosed: 'arrow' }, workflowEdgeColor: '#aaa', imageInputHandlePrefix: 'image-',
    activeLayerRunsRef: { current: new Map() },
    collectLayerSplit: async () => { throw new Error('Network failed; resume request') },
    setToast() {}, markDirty() {}, setSelectedNodeId() {}, setLayerJobProgress() {},
  })
  context.setNodes = updater => { context.nodes = updater(context.nodes) }
  context.setEdges = updater => { context.edges = updater(context.edges) }
  context.setLayerSplitSession = value => { context.layerSplitSession = value }
  await context.submitLayerSplit({ provider: 'fal', imageUrl: pngUrl, width: 1200, height: 2132, numLayers: 4, caption: 'test' })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(submissions, [['fal', undefined]])
  assert.equal(context.nodes.length, 2)
  const node = context.nodes[1]
  assert.equal(node.data.layerSplitJob.model, nanoDecompositionModel)
  assert.equal(node.data.model, nanoBanana3Model.id)
  assert.equal(node.data.size, '1200x2132')
  assert.equal(node.data.layerSplitJob.requestId, job.requestId)
  assert.equal(node.data.status, 'error')
  assert.equal(context.edges[0].source, 'original')
  assert.equal(context.edges[0].target, node.id)
  assert.equal(context.edges[0].targetHandle, 'image-1')
  assert.equal(context.nodes[0].data.imageUrl, '/original.png')
})

test('local ZIP round trip includes all transparent layer assets', { skip: !process.env.SKETCH_TEST_API }, async () => {
  const base = new URL(process.env.SKETCH_TEST_API)
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname))
  const localFetch = (url, options) => fetch(new URL(url, base), options)
  const context = functionsFrom('src/App.tsx', ['readPackageResponse', 'startProjectPackage', 'addImageToProjectPackage', 'cleanNode', 'cleanEdge', 'buildPackageProject'], {
    fetch: localFetch, sketchSceneIds: () => [], readModel3DScenes: async () => ({}), addVideoToProjectPackage: async () => { throw Error('unexpected') },
  })
  const doc = sampleDoc()
  const session = await context.startProjectPackage()
  doc.layers[1].transform = { x: -17.5, y: 14, scale: 1.25 }
  doc.layers[1].locked = true
  const packaged = await context.buildPackageProject(session, 'Layer test', [{ id: 'layers', data: { kind: 'image', imageUrl: pngUrl, sourceImageUrl: pngUrl, layerDocument: doc } }], [], [])
  const zip = await localFetch(`/api/projects/package/finish?sessionId=${session}&filename=layer-qa.zip&download=1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packaged) })
  assert.equal(zip.status, 200)
  const bytes = Buffer.from(await zip.arrayBuffer())
  const restored = await localFetch('/api/projects/import-package', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: bytes })
  const data = await restored.json()
  assert.equal(restored.status, 200, data.error)
  for (const [index, layer] of data.project.nodes[0].data.layerDocument.layers.entries()) {
    assert.deepEqual(layer.transform, doc.layers[index].transform)
    assert.equal(layer.locked, doc.layers[index].locked)
    const asset = await localFetch(layer.imageUrl)
    assert.deepEqual(Buffer.from(await asset.arrayBuffer()), images[index].toBuffer('image/png'))
  }
})
