import test from 'node:test'
import assert from 'node:assert/strict'
import { createFalImageService } from '../server/falImagePlugin.ts'
import { falImageEndpoint, falImageReferenceLimit, nanoBanana3Model } from '../src/falImageModels.ts'
import { requestFalImage } from '../src/falImageClient.ts'
import { saveFalApiKey } from '../src/falConfig.ts'

const pairs = [
  [nanoBanana3Model.id, 'google/nano-banana-3', 'google/nano-banana-3/edit', nanoBanana3Model.maxReferenceImages],
  ['gemini-3-pro-image-preview', 'fal-ai/nano-banana-pro', 'fal-ai/nano-banana-pro/edit', 14],
  ['gemini-3.1-flash-image-preview', 'fal-ai/nano-banana-2', 'fal-ai/nano-banana-2/edit', 14],
  ['gemini-nano-banana-2.1', 'google/nano-banana-2.1', 'google/nano-banana-2.1/edit', 14],
  ['gpt-image-2.5-flare', 'openai/gpt-image-2.5/flare/text-to-image', 'openai/gpt-image-2.5/flare/edit', 16],
  ['gpt-image-2.5-sunburst', 'openai/gpt-image-2.5/sunburst/text-to-image', 'openai/gpt-image-2.5/sunburst/edit', 16],
  ['gpt-image-2.6-flare', 'openai/gpt-image-2.6/flare/text-to-image', 'openai/gpt-image-2.6/flare/edit', 16],
  ['gpt-image-2.6-sunburst', 'openai/gpt-image-2.6/sunburst/text-to-image', 'openai/gpt-image-2.6/sunburst/edit', 16],
  ['seedream-5-5', 'bytedance/seedream/v5.5/text-to-image', 'bytedance/seedream/v5.5/edit', 10],
  ['seedream-5-0-pro', 'bytedance/seedream/v5/pro/text-to-image', 'bytedance/seedream/v5/pro/edit', 10],
  ['seedream-5-0-lite', 'bytedance/seedream/v5/lite/text-to-image', 'bytedance/seedream/v5/lite/edit', 10],
]
const models = Object.fromEntries(pairs.map(([id]) => [id, { resolutions: ['2K'], defaultResolution: '2K' }]))
const requestId = 'fal-test-task-123'
const imageUrl = 'https://v3b.fal.media/files/example.png'
const input = { model: 'gpt-image-2.6-flare', prompt: ' 产品摄影 ', size: '16:9', imageSize: '2K', apiKey: 'fal-test' }
const refs = ['https://images.example/one.png', 'https://images.example/two.png']

test('masked outpainting forwards exact work pixels and rejects an invalid size before submitting', async () => {
  const { service, calls } = harness()
  const workSize = { width: 2400, height: 1360 }
  const values = { ...input, referenceImageUrls: [refs[0]], maskUrl: refs[1], workSize }
  await service('submit', values)
  assert.deepEqual(calls[0].body.image_size, workSize)
  assert.equal(calls[0].body.mask_url, refs[1])
  await assert.rejects(service('submit', { ...values, workSize: { width: 2400, height: 1350 } }), /工作尺寸/)
  assert.equal(calls.length, 1)
})

function harness(replies = []) {
  const calls = []
  const service = createFalImageService({
    models, aspectRatioFromSize: size => size, prepareReferences: async values => [...values],
    fetchUpstream: async (url, init) => {
      calls.push({ url, ...init, body: init.body ? JSON.parse(init.body) : undefined })
      const reply = replies.shift() ?? { request_id: requestId }
      return reply instanceof Response ? reply : Response.json(reply)
    },
  })
  return { calls, service }
}

for (const [model, textPath, editPath, limit] of pairs) {
  test(`fal ${model} dispatches text and ordered references to the correct endpoints`, async () => {
    const { service, calls } = harness()
    assert.equal(falImageReferenceLimit(model), limit)
    assert.deepEqual(await service('submit', { ...input, model }), { requestId })
    await service('submit', { ...input, model, referenceImageUrls: refs })
    assert.deepEqual(calls.map(call => call.url), [textPath, editPath].map(path => 'https://queue.fal.run/' + path))
    assert.deepEqual(calls[1].body.image_urls, refs)
    assert.equal(calls[0].body.image_urls, undefined)
    for (const { body, headers, method } of calls) {
      assert.equal(method, 'POST')
      assert.equal(headers.Authorization, 'Key fal-test')
      assert.equal(body.prompt, '产品摄影')
      assert.equal(body.output_format, 'png')
      assert.equal(body.num_images, 1)
      assert.equal(body.background, undefined)
      assert.equal(body.apiKey, undefined)
      if (model.startsWith('gemini-') || model === nanoBanana3Model.id) {
        assert.equal(body.aspect_ratio, '16:9')
        assert.equal(body.resolution, '2K')
      } else {
        const { width, height } = body.image_size
        assert.ok(Math.abs(width / height - 16 / 9) < 0.02)
        assert.equal(width % 16 + height % 16, 0)
        assert.ok(width * height <= 2048 ** 2 && width * height > 2000 ** 2)
      }
    }
    await assert.rejects(service('submit', { ...input, model, referenceImageUrls: Array(limit + 1).fill(refs[0]) }), new RegExp(String(limit)))
    assert.equal(calls.length, 2)
  })
}

test('fal GPT Image 2.6 sends transparent PNG to both text and reference endpoints', async () => {
  for (const variant of ['flare', 'sunburst']) {
    const { calls, service } = harness()
    const values = { ...input, model: 'gpt-image-2.6-' + variant, background: 'transparent' }
    await service('submit', values)
    await service('submit', { ...values, referenceImageUrls: refs })
    assert.deepEqual(calls.map(c => c.url), ['text-to-image', 'edit'].map(op => 'https://queue.fal.run/openai/gpt-image-2.6/' + variant + '/' + op))
    for (const { body } of calls) {
      assert.equal(body.background, 'transparent')
      assert.equal(body.output_format, 'png')
      assert.equal(body.output_compression, undefined)
    }
    assert.deepEqual(calls[1].body.image_urls, refs)
    await assert.rejects(service('submit', { ...values, background: 'invalid' }), /背景模式/)
    assert.equal(calls.length, 2)
  }
})

test('Nano Banana 3 transparent PNG and mask use native schema and retain the default background otherwise', async () => {
  const { calls, service } = harness()
  const base = { ...input, model: nanoBanana3Model.id, imageSize: undefined }
  await service('submit', { ...base, size: 'auto', background: 'transparent' })
  await service('submit', { ...base, size: '2500x1000', referenceImageUrls: [refs[0]], maskUrl: refs[1], background: 'transparent' })
  await service('submit', base)
  assert.deepEqual(calls[0].body, { prompt: '产品摄影', aspect_ratio: 'auto', resolution: '2K', output_format: 'png', num_images: 1, background: 'transparent' })
  assert.deepEqual(calls[1].body, { ...calls[0].body, aspect_ratio: '21:9', image_urls: [refs[0]], mask_url: refs[1] })
  assert.equal(calls[2].body.background, undefined)
  assert.equal(calls[2].body.mask_url, undefined)
  await assert.rejects(service('submit', { ...input, model: 'seedream-5-5', background: 'transparent' }), /背景模式/)
  await assert.rejects(service('submit', { ...base, maskUrl: refs[1] }), /原图/)
  assert.equal(calls.length, 3)
})

test('Nano Banana 3 edit can read a task using its nested route after a root queue miss', async () => {
  const { service, calls } = harness([new Response(null, { status: 404 }), { status: 'COMPLETED' }])
  const task = { ...input, model: nanoBanana3Model.id, requestId, edit: true }
  assert.deepEqual(await service('status', task), { status: 'COMPLETED' })
  assert.deepEqual(calls.map(call => call.url), [nanoBanana3Model.id, nanoBanana3Model.id + '/edit'].map(
    path => 'https://queue.fal.run/' + path + '/requests/' + requestId + '/status'))
  assert.ok(calls.every(call => call.method === 'GET'))
})

test('fal results support the documented falserverless bucket only', async () => {
  const url = 'https://storage.googleapis.com/falserverless/result.png'
  const replies = [url, url.replace('/falserverless/', '/other/')]
  const { service } = harness(replies.map(link => ({ images: [{ url: link }] })))
  const task = { ...input, model: nanoBanana3Model.id, requestId }
  assert.deepEqual(await service('result', task), { imageUrl: url })
  await assert.rejects(service('result', task), /有效的结果/)
})

test('fal tracks nested models on owner/app, and validates failures and result origins', async () => {
  const { service, calls } = harness([{ status: 'IN_QUEUE' }, { images: [{ url: imageUrl }] }, { images: [{ url: 'https://example.org/image.png' }] }])
  const task = { ...input, requestId }
  assert.deepEqual(await service('status', task), { status: 'IN_QUEUE' })
  assert.deepEqual(await service('result', task), { imageUrl })
  assert.equal(calls[0].url, `https://queue.fal.run/openai/gpt-image-2.6/requests/${requestId}/status`)
  assert.equal(calls[1].url, `https://queue.fal.run/openai/gpt-image-2.6/requests/${requestId}`)
  await assert.rejects(service('result', task), /结果图片/)
  await assert.rejects(service('status', { ...task, requestId: '../elsewhere' }), /编号/)
  assert.ok(calls.every(call => call.method === 'GET'))
  const forbidden = harness([new Response(null, { status: 403 })])
  await assert.rejects(forbidden.service('submit', input), error => error.statusCode === 403)
  assert.equal(forbidden.calls.length, 1)
})

test('fal rejects unsupported models and invalid input before starting a paid task', async () => {
  const { service, calls } = harness()
  for (const model of ['gpt-image-2', 'midjourney-v8.2', '__proto__', 'https://example.org/model']) {
    assert.equal(falImageEndpoint(model), undefined)
    assert.equal(falImageEndpoint(model, true), undefined)
    await assert.rejects(service('submit', { ...input, model }), /未提供/)
  }
  await assert.rejects(service('submit', { ...input, imageSize: '12K' }), /清晰度/)
  await assert.rejects(service('submit', { ...input, size: 'invalid' }), /比例/)
  await assert.rejects(service('submit', { ...input, referenceImageUrls: ['/private/file'] }), /参考图/)
  assert.equal(calls.length, 0)
})

test('fal uses the server key without exposing it and keeps the edit mask separate from ordered references', async t => {
  const previous = process.env.FAL_KEY
  t.after(() => { if (previous === undefined) delete process.env.FAL_KEY; else process.env.FAL_KEY = previous })
  process.env.FAL_KEY = 'test-server-fal'
  const { service, calls } = harness()
  const response = await service('submit', { ...input, apiKey: undefined, referenceImageUrls: refs, maskUrl: 'https://img.example/mask.png' })
  assert.deepEqual(response, { requestId })
  assert.equal(calls[0].headers.Authorization, 'Key test-server-fal')
  assert.deepEqual(calls[0].body.image_urls, refs)
  assert.equal(calls[0].body.mask_url, 'https://img.example/mask.png')
  assert.ok(!JSON.stringify(calls[0].body).includes('test-server-fal'))
  delete process.env.FAL_KEY
  await assert.rejects(service('submit', { ...input, apiKey: undefined }), error => error.statusCode === 401)
  assert.equal(calls.length, 1)
})

test('fal browser client uses the shared key, retries only task reads and returns the result', async t => {
  const calls = []
  const replies = [Response.json({ requestId }), new Response(null, { status: 503 }), Response.json({ status: 'IN_PROGRESS' }), Response.json({ status: 'COMPLETED' }), Response.json({ imageUrl })]
  saveFalApiKey('browser-fal-only')
  t.after(() => saveFalApiKey(''))
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback) })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return replies.shift()
  })
  assert.equal(await requestFalImage({ prompt: '产品', model: input.model, size: '1:1', imageSize: '2K', referenceImageUrls: refs }), imageUrl)
  assert.deepEqual(calls.map(call => call.url.split('/').at(-1)), ['submit', 'status', 'status', 'status', 'result'])
  assert.deepEqual(calls[0].body.referenceImageUrls, refs)
  assert.ok(calls.every(call => call.body.apiKey === 'browser-fal-only'))
  assert.ok(calls.slice(1).every(call => call.body.requestId === requestId && call.body.model === input.model && call.body.edit === true && !call.body.prompt))
})
