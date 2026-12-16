import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createCanvas, Image } from '@napi-rs/canvas'
import { generateOpenAIImage, openAIImagePlugin } from '../server/openAIImagePlugin.ts'
import { openAIModelIds, openAIResolutions } from '../src/openAIImages.ts'
import { workSizeAllowed } from '../src/outpaint.ts'
import { editMaskedElement, imageCanvas } from '../src/fineLayerDocument.ts'
import { submitFineFill } from '../src/layerSplitClient.ts'

const png = createCanvas(64, 64).toDataURL('image/png')
const key = 'sk-fixture-test-key'
const input = { model: 'gpt-image-2.6-flare', prompt: '商品摄影', size: '16:9', imageSize: '4K', referenceImageUrls: [] }
function harness() {
  const calls = []
  const deps = {
    async readBody(req) { let value = ''; for await (const chunk of req) value += chunk; return value },
    sendJson(res, code, data) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)) },
    consumeGenerationQuota: () => true,
    prepareReferences: async urls => urls.map(url => url.startsWith('/api/projects/') ? png : url),
    aspectRatioFromSize: size => size,
    fetchUpstream: async (url, init) => {
      calls.push({ url, ...init, body: JSON.parse(init.body) })
      return Response.json({ data: [{ b64_json: png.split(',')[1] }] })
    },
  }
  const issue = changes => generateOpenAIImage(deps, key, { ...input, ...changes }, new AbortController().signal)
  return { deps, calls, issue }
}

test('OpenAI sends exactly one official generation request and preserves the transparent PNG', async () => {
  const { calls, issue } = harness()
  const result = await issue({ endpoint: 'https://example.invalid', background: 'transparent', apiKey: 'other' })
  assert.equal(result.imageUrl, png)
  assert.equal(calls.length, 1)
  const call = calls[0]
  assert.equal(call.url, 'https://api.openai.com/v1/images/generations')
  assert.equal(call.headers.Authorization, 'Bearer ' + key)
  assert.equal(call.redirect, 'error')
  assert.deepEqual(call.body, { model: input.model, prompt: input.prompt, n: 1, size: '3840x2160', output_format: 'png', background: 'transparent' })
})

test('all official variants and tiers respect pixel, edge and aspect limits, including Reference Size', async () => {
  const { calls, issue } = harness()
  for (const model of openAIModelIds) for (const imageSize of openAIResolutions) {
    for (const size of ['1:1', '1536x1024', '4:3', '9:16', '1079:1706', '32:1', '3:49']) {
      await issue({ model, imageSize, size })
      const body = calls.at(-1).body
      const [width, height] = body.size.split('x').map(Number)
      assert.ok(workSizeAllowed({ width, height }))
      assert.equal(body.model, model)
      assert.equal(body.background, undefined)
      if (size === '9:16' && imageSize === '4K') assert.equal(body.size, '2160x3840')
    }
  }
})

test('OpenAI edits preserve ordered references, a separate mask and exact outpaint work frame', async () => {
  const { calls, issue } = harness()
  const references = ['/api/projects/assets/123/images/input.png', ...Array.from({ length: 15 }, (_, i) => 'https://example.org/' + i + '.png')]
  await issue({ referenceImageUrls: references, maskUrl: png, workSize: { width: 1440, height: 960 } })
  assert.equal(calls[0].url, 'https://api.openai.com/v1/images/edits')
  const { images, mask, size } = calls[0].body
  assert.equal(size, '1440x960')
  assert.deepEqual(images, [png, ...references.slice(1)].map(image_url => ({ image_url })))
  assert.deepEqual(mask, { image_url: png })
  await issue({ referenceImageUrls: [png] })
  assert.equal(calls[1].body.mask, undefined)
  assert.equal(calls[1].url, calls[0].url)
})

test('invalid official model, dimensions, references or masks do not submit any paid work', async () => {
  const { calls, issue } = harness()
  for (const changes of [
    { model: 'gpt-image-2' }, { model: 'gemini-nano-banana-3' }, { imageSize: '8K' }, { size: '0:0' },
    { prompt: ' ' }, { maskUrl: png }, { background: 'bad' }, { referenceImageUrls: Array(17).fill(png) },
    { referenceImageUrls: ['file:///img'] }, { referenceImageUrls: ['http://localhost/file.png'] },
    { referenceImageUrls: [png], maskUrl: png, workSize: { width: 100, height: 100 } },
  ]) await assert.rejects(issue(changes), e => e.status === 400)
  assert.equal(calls.length, 0)
})

test('OpenAI browser sessions keep secrets server-side, isolate credentials and revoke them on clear or authentication failure', async t => {
  const { deps, calls } = harness()
  let handle
  const plugin = openAIImagePlugin(deps)
  plugin.configureServer({ middlewares: { use(path, fn) { assert.equal(path, '/api/openai'); handle = fn } } })
  const server = createServer(handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  function request(cookie, method, data, headers = {}) {
    return fetch(base + (data ? '/images' : '/session'), {
      method, headers: { cookie, origin: base, 'x-canvas-request': 'openai', ...headers },
      body: data ? JSON.stringify(data) : undefined,
    })
  }
  async function configure(value, previous = '') {
    const res = await request(previous, 'POST', null, { authorization: 'Bearer ' + value })
    const cookie = res.headers.get('set-cookie')
    assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\/api\/openai/)
    assert.ok(!cookie.includes(value))
    assert.deepEqual(await res.json(), { configured: true })
    return cookie.split(';')[0]
  }
  assert.equal((await request('', 'POST', input)).status, 401)
  assert.equal((await request('', 'POST', null, { authorization: 'Bearer not-valid' })).status, 400)
  const first = await configure(key)
  const second = await configure(key + '2')
  assert.notEqual(first, second)
  assert.deepEqual(await (await request('', 'GET')).json(), { configured: false })
  assert.equal((await request(first, 'POST', input, { origin: 'https://example.org' })).status, 403)
  assert.equal(calls.length, 0)
  for (const cookie of [first, second]) assert.deepEqual(await (await request(cookie, 'POST', input)).json(), { imageUrl: png })
  assert.deepEqual(calls.map(c => c.headers.Authorization), ['Bearer ' + key, 'Bearer ' + key + '2'])
  const changed = await configure(key + '3', first)
  assert.equal((await request(first, 'POST', input)).status, 401)
  assert.deepEqual(await (await request(second, 'DELETE')).json(), { configured: false })
  assert.equal((await request(second, 'POST', input)).status, 401)
  deps.fetchUpstream = async () => Response.json({ error: { message: 'secret ' + key } }, { status: 401 })
  const bad = await request(changed, 'POST', input)
  assert.equal(bad.status, 401)
  assert.ok(!(await bad.text()).includes(key))
  assert.deepEqual(await (await request(changed, 'GET')).json(), { configured: false })
})

test('OpenAI uses transparent pixels for edits, protects unselected pixels and does not send other credentials in layer fills', async t => {
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  globalThis.Image = Image
  const source = createCanvas(64, 64), ctx = source.getContext('2d')
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(0, 0, 64, 64)
  const selection = createCanvas(64, 64)
  selection.getContext('2d').fillRect(20, 20, 30, 30)
  const rgba = canvas => canvas.getContext('2d').getImageData(0, 0, 64, 64).data
  const choice = { provider: 'openai', model: input.model }
  const center = (32 * 64 + 32) * 4
  let mask
  const original = source.toDataURL('image/png')
  const output = await editMaskedElement(original, selection.toDataURL('image/png'), async (imageUrl, maskUrl, ratio) => {
    assert.equal(imageUrl, original)
    assert.equal(ratio, '64:64')
    mask = maskUrl
    const pixels = rgba(await imageCanvas(maskUrl, 64, 64))
    assert.equal(pixels[3], 255)
    assert.equal(pixels[center + 3], 0)
    return png
  }, choice)
  const result = rgba(await imageCanvas(output, 64, 64))
  assert.deepEqual([...result.slice(0, 4)], [255, 0, 0, 255])
  assert.equal(result[center + 3], 0)
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/openai/images')
    const body = JSON.parse(init.body)
    assert.equal(body.maskUrl, mask)
    assert.deepEqual(body.referenceImageUrls, [original])
    assert.equal(body.model, input.model)
    assert.equal(body.background, 'opaque')
    assert.match(body.prompt, /Remove the selected foreground/)
    assert.ok(!init.body.includes(key))
    return Response.json({ imageUrl: png })
  })
  const fill = await submitFineFill(choice, { endpoint: 'https://example.org', apiKey: key },
    { imageUrl: original, maskUrl: mask, size: '1:1', task: 'background', prompt: '' })
  assert.equal(fill.imageUrl, png)
})
