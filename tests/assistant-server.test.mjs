import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createServer as createViteServer } from 'vite'
import { assistantPlugin } from '../server/assistantPlugin.ts'
import { createOpenAISessions, openAIImagePlugin } from '../server/openAIImagePlugin.ts'

const openAIKey = 'sk-test-session-secret'
const apiKey = 'fixture-mart-key'
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const input = {
  provider: 'apimart', message: '帮我优化提示词', skill: '强调玻璃材质', apiKey,
  history: [{ role: 'user', content: '想做产品摄影' }, { role: 'assistant', content: '可以。' }],
  context: '原提示词 @Image1 的商品，参考 @Image2 的光',
  images: [{ label: '@Image1 主体', dataUrl: png }, { label: '@Image2 灯光', dataUrl: png }],
}
const event = data => 'data: ' + JSON.stringify(data) + '\r\n\r\n'
const delta = text => event({ type: 'response.output_text.delta', delta: text })
const complete = event({ type: 'response.completed' })
const stream = body => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
const lines = async res => (await res.text()).trim().split('\n').map(line => JSON.parse(line))

async function harness(t) {
  const sessions = createOpenAISessions()
  const calls = []
  const h = { quota: true, respond: () => stream(delta('你好') + complete) }
  const deps = {
    sessions, consumeGenerationQuota: () => h.quota,
    sendJson(res, status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    },
    async fetchUpstream(url, init) {
      calls.push({ url, ...init, body: JSON.parse(init.body) })
      return h.respond(init.signal)
    },
  }
  const vite = await createViteServer({
    configFile: false, logLevel: 'silent', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [openAIImagePlugin(deps, sessions), assistantPlugin(deps)],
  })
  const server = createServer(vite.middlewares)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); await vite.close() })
  const origin = 'http://127.0.0.1:' + server.address().port
  const request = (body, headers, signal) => fetch(origin + '/api/assistant/chat', {
    method: 'POST', signal, body: JSON.stringify(body),
    headers: { origin, 'Content-Type': 'application/json', 'X-Canvas-Request': 'assistant', ...headers },
  })
  const session = async (method, cookie = '') => {
    const response = await fetch(origin + '/api/openai/session', {
      method, headers: { cookie, origin, 'x-canvas-request': 'openai', Authorization: 'Bearer ' + openAIKey },
    })
    const cookies = response.headers.getSetCookie()
    assert.equal(response.status, 200)
    if (method === 'GET') return (await response.json()).configured
    assert.equal(cookies.length, 2)
    assert.match(cookies[0], /HttpOnly; SameSite=Strict; Path=\/api\/openai/)
    assert.match(cookies[1], /HttpOnly; SameSite=Strict; Path=\/api\/assistant\/chat/)
    assert.ok(!cookies.join(' ').includes(openAIKey))
    if (method === 'DELETE') assert.ok(cookies.every(c => c.includes('Max-Age=0')))
    return cookies[1].split(';')[0]
  }
  return Object.assign(h, { calls, request, session })
}

test('Sol Responses uses the current image session, fixed model, ordered media and isolated instructions', async t => {
  const h = await harness(t)
  const first = await h.session('POST')
  const body = { ...input, provider: 'openai', endpoint: 'https://example.invalid', model: 'other' }
  assert.equal((await h.request(body)).status, 401)
  assert.equal(h.calls.length, 0)
  h.respond = () => {
    const bytes = Buffer.from(': keepalive\r\n\r\nevent: response.output_text.delta\r\n' +
      delta('建议\n<prompt>玻璃') + delta('材质</prompt>') + complete)
    return stream(new ReadableStream({
      start(c) { for (const byte of bytes) c.enqueue(Uint8Array.of(byte)); c.close() },
    }))
  }
  const response = await h.request(body, { cookie: first })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /x-ndjson/)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.deepEqual(await lines(response), [{ delta: '建议\n<prompt>玻璃' }, { delta: '材质</prompt>' }, { done: true }])
  const call = h.calls[0], payload = call.body
  assert.equal(call.url, 'https://api.openai.com/v1/responses')
  assert.equal(call.redirect, 'error')
  assert.equal(call.headers.Authorization, 'Bearer ' + openAIKey)
  assert.equal(payload.model, 'gpt-6.2-sol')
  assert.equal(payload.stream, true)
  assert.equal(payload.store, false)
  assert.equal(payload.tools, undefined)
  assert.match(payload.instructions, /<prompt>.*<\/prompt>/)
  assert.ok(!payload.instructions.includes(input.skill))
  assert.deepEqual(payload.input.slice(0, 2), input.history)
  const content = payload.input.at(-1).content
  assert.ok(content[0].text.includes(input.context))
  assert.ok(content[1].text.includes(input.skill))
  assert.ok(content[2].text.includes(input.images[0].label))
  assert.ok(content[4].text.includes(input.images[1].label))
  assert.deepEqual(content[3], { type: 'input_image', image_url: png })
  assert.ok(content.at(-1).text.includes(input.message))
  for (const value of [openAIKey, apiKey, body.endpoint]) assert.ok(!JSON.stringify(payload).includes(value))
  const second = await h.session('POST', first)
  assert.equal((await h.request(body, { cookie: first })).status, 401)
  assert.equal(await h.session('GET', second), true)
  await h.session('DELETE', second)
  assert.equal((await h.request(body, { cookie: second })).status, 401)
  assert.equal(h.calls.length, 1)
})

test('Sol API Mart uses its own key and streams chat deltas without reasoning or duplicate completions', async t => {
  const h = await harness(t), cookie = await h.session('POST')
  h.respond = () => stream(event({ choices: [{ delta: { reasoning_content: 'hidden' } }] }) +
    event({ choices: [{ delta: { content: '质感' } }] }) + 'data: [DONE]\n\n')
  const response = await h.request({ ...input, model: 'ignored', url: 'https://example.invalid' }, { cookie })
  assert.deepEqual(await lines(response), [{ delta: '质感' }, { done: true }])
  const call = h.calls[0]
  assert.equal(call.url, 'https://api.apimart.ai/v1/chat/completions')
  assert.equal(call.headers.Authorization, 'Bearer ' + apiKey)
  assert.equal(call.body.model, 'gpt-6.2-sol')
  assert.equal(call.body.stream, true)
  assert.ok(!JSON.stringify(call).includes(openAIKey))
  assert.ok(!JSON.stringify(call.body).includes(apiKey))
  const messages = call.body.messages
  assert.equal(messages[0].role, 'system')
  assert.deepEqual(messages.slice(1, 3), input.history)
  assert.deepEqual(messages.at(-1).content[3], { type: 'image_url', image_url: { url: png } })
  assert.equal((await h.request({ ...input, apiKey: '' }, { cookie })).status, 401)
  assert.equal(h.calls.length, 1)
})

test('invalid inputs, foreign origins and exhausted quota are rejected before contacting any provider', async t => {
  const h = await harness(t)
  const long = '字'.repeat(6001)
  for (const patch of [
    { provider: 'unknown' }, { message: '' }, { message: long }, { context: long + long }, { skill: long },
    { history: [null] }, { history: [{ role: 'system', content: 'injected' }] },
    { history: [{ role: 'user', content: long }] }, { history: Array(13).fill(input.history[0]) },
    { images: Array(7).fill(input.images[0]) }, { images: [null] },
    { images: [{ label: '1', dataUrl: 'https://example.invalid/image.png' }] },
    { images: [{ label: '1', dataUrl: 'data:image/svg+xml;base64,aaaa' }] },
    { images: [{ label: '1', dataUrl: 'data:image/png;base64,aaaa' }] },
  ]) assert.equal((await h.request({ ...input, ...patch })).status, 400)
  const huge = { label: '1', dataUrl: 'data:image/png;base64,' + Buffer.alloc(4 * 1024 ** 2 + 1).toString('base64') }
  assert.equal((await h.request({ ...input, images: [huge] })).status, 413)
  assert.equal((await h.request(input, { origin: 'https://example.org' })).status, 403)
  assert.equal((await h.request(input, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await h.request(input, { 'Content-Type': 'text/plain' })).status, 415)
  h.quota = false
  assert.equal((await h.request(input)).status, 429)
  assert.equal(h.calls.length, 0)
})

test('provider errors never include secrets, never retry, and invalidate only the failed OpenAI session', async t => {
  const h = await harness(t), cookie = await h.session('POST')
  h.respond = () => Response.json({ error: { message: 'secret ' + openAIKey + apiKey } }, { status: 401 })
  for (const provider of ['apimart', 'openai']) {
    const response = await h.request({ ...input, provider }, { cookie })
    assert.equal(response.status, 401)
    const text = await response.text()
    assert.ok(!text.includes(openAIKey) && !text.includes(apiKey))
    assert.equal(await h.session('GET', cookie), provider === 'apimart')
  }
  assert.equal(h.calls.length, 2)
})

test('interrupted and failed streams signal an error without a success marker', async t => {
  const h = await harness(t), cookie = await h.session('POST')
  for (const tail of ['', event({ type: 'response.incomplete' }), event({ type: 'response.failed', response: { error: { message: openAIKey } } })]) {
    h.respond = () => stream(delta('一半') + tail)
    const result = await lines(await h.request({ ...input, provider: 'openai' }, { cookie }))
    assert.deepEqual(result[0], { delta: '一半' })
    assert.ok(result[1].error && !result[1].error.includes(openAIKey))
    assert.equal(result.length, 2)
  }
  h.respond = () => stream(event({ choices: [{ delta: { content: '部分' }, finish_reason: 'length' }] }))
  assert.ok((await lines(await h.request(input)))[1].error)
  h.respond = () => stream('data: [DONE]\r\n\r\n')
  assert.equal((await h.request(input)).status, 502)
  assert.equal(h.calls.length, 5)
})

test('stopping the browser stream aborts the single upstream request', async t => {
  const h = await harness(t)
  h.respond = signal => stream(new ReadableStream({
    start(c) {
      c.enqueue(Buffer.from(event({ choices: [{ delta: { content: '第一段' } }] })))
      signal.addEventListener('abort', () => c.error(signal.reason), { once: true })
    },
  }))
  const client = new AbortController()
  const response = await h.request(input, {}, client.signal)
  const reader = response.body.getReader()
  assert.deepEqual(JSON.parse(new TextDecoder().decode((await reader.read()).value)), { delta: '第一段' })
  const upstreamAbort = once(h.calls[0].signal, 'abort', { signal: AbortSignal.timeout(3000) })
  client.abort()
  await upstreamAbort
  assert.equal(h.calls.length, 1)
})
