import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, Image, loadImage } from '@napi-rs/canvas'
import { parseAssistantReply, prepareAssistantImage, streamAssistant } from '../src/assistantClient.ts'

const input = {
  provider: 'openai', message: '优化提示词', context: '当前节点', skill: '产品摄影',
  images: [{ label: '@图1', dataUrl: 'data:image/png;base64,AA==' }],
  history: [{ role: 'user', content: '开始' }],
}
const signal = new AbortController().signal

test('the assistant decodes split UTF-8, multiple NDJSON lines and a final event without a newline', async t => {
  const body = '{"delta":"产品"}\r\n\n{"delta":"图"}\n{"done":true}'
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/assistant/chat')
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers['X-Canvas-Request'], 'assistant')
    assert.deepEqual(JSON.parse(options.body), input)
    const bytes = new TextEncoder().encode(body)
    return new Response(new ReadableStream({
      start(stream) {
        stream.enqueue(bytes.slice(0, 11))
        stream.enqueue(bytes.slice(11))
        stream.close()
      },
    }))
  })
  const deltas = []
  await streamAssistant({ ...input, apiKey: 'unused' }, signal, delta => deltas.push(delta))
  assert.equal(fetchMock.mock.callCount(), 1)
  assert.deepEqual(deltas, ['产品', '图'])
})

test('API Mart uses its own key and does not echo input credentials on HTTP or streamed errors', async t => {
  const apiKey = 'test-mart-key'
  const replies = [
    Response.json({ error: '密钥无效 ' + apiKey }, { status: 401 }),
    new Response('{"delta":"第一行"}\n{"error":"请求失败 ' + apiKey + ' sk-abcdef123"}\n'),
    new Response('服务器异常 ' + apiKey, { status: 502 }),
    new Response('malformed ' + apiKey),
  ]
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.equal(JSON.parse(options.body).apiKey, apiKey)
    return replies.shift()
  })
  const deltas = []
  for (const pattern of [/密钥无效/, /请求失败/, /502/, /格式/]) {
    await assert.rejects(streamAssistant({ ...input, provider: 'apimart', apiKey }, signal, part => deltas.push(part)), error => {
      assert.match(error.message, pattern)
      assert.doesNotMatch(error.message, /test-mart-key|sk-abcdef123/)
      return true
    })
  }
  assert.deepEqual(deltas, ['第一行'])
  assert.equal(fetchMock.mock.callCount(), 4)
})

test('assistant rejects empty, malformed, interrupted and failed responses without retry', async t => {
  const replies = [new Response('{"done":true}'), new Response('null'), new Response('{"delta":"partial"}\n')]
  const request = t.mock.method(globalThis, 'fetch', async () => {
    if (!replies.length) throw new TypeError('Failed to fetch')
    return replies.shift()
  })
  for (const pattern of [/没有返回内容/, /格式/, /不完整/, /连接中断/]) {
    await assert.rejects(streamAssistant(input, signal, () => {}), pattern)
  }
  assert.equal(request.mock.callCount(), 4)
})

test('stopping before or during the response cancels the reader and prevents stale chunks', async t => {
  const ctl = new AbortController()
  let canceled = false
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(stream) { stream.enqueue(new TextEncoder().encode('{"delta":"保留"}\n{"delta":"忽略"}\n')) },
    cancel() { canceled = true },
  })))
  await assert.rejects(streamAssistant(input, AbortSignal.abort(), assert.fail), { name: 'AbortError' })
  assert.equal(request.mock.callCount(), 0)
  const deltas = []
  await assert.rejects(streamAssistant(input, ctl.signal, d => { deltas.push(d); ctl.abort() }), { name: 'AbortError' })
  assert.equal(canceled, true)
  assert.deepEqual(deltas, ['保留'])
})

test('assistant timeout during an idle stream releases the reader', async t => {
  const timeout = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => timeout.signal)
  let canceled = false
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start() { setImmediate(() => timeout.abort()) },
    cancel() { canceled = true },
  })))
  await assert.rejects(streamAssistant(input, signal, assert.fail), /超时/)
  assert.equal(canceled, true)
})

test('notes stay separate from the editable prompt, including partial tags and code fences', () => {
  assert.deepEqual(parseAssistantReply('仅说明'), { note: '仅说明', prompt: '' })
  assert.deepEqual(parseAssistantReply('说明\n<pro'), { note: '说明', prompt: '' })
  assert.deepEqual(parseAssistantReply('说明\n<prompt>调整 @图1\n布光</prom'), { note: '说明', prompt: '调整 @图1\n布光' })
  assert.deepEqual(parseAssistantReply('建议\n<prompt>\n```text\r\n@图1 保持\n原貌\r\n```\n</prompt>\n补充'),
    { note: '建议\n补充', prompt: '@图1 保持\n原貌' })
  assert.deepEqual(parseAssistantReply('前\n```xml\n<prompt>主体</prompt>\n```\n后'), { note: '前\n后', prompt: '主体' })
})

test('small images retain their bytes and resized images keep the aspect ratio and transparency', async t => {
  globalThis.Image = Image
  globalThis.document = { createElement: () => createCanvas(1, 1) }
  t.after(() => { delete globalThis.Image; delete globalThis.document })
  const small = createCanvas(24, 20).toDataURL()
  assert.equal(await prepareAssistantImage(small, signal), small)
  const source = createCanvas(2400, 1350)
  source.getContext('2d').fillRect(0, 0, 1200, 1350)
  const resized = await prepareAssistantImage(source.toDataURL(), signal)
  assert.match(resized, /^data:image\/(webp|png);base64,/)
  assert.ok(Buffer.from(resized.split(',')[1], 'base64').length <= 4 * 1024 * 1024)
  const bitmap = await loadImage(resized)
  assert.deepEqual([bitmap.width, bitmap.height], [1600, 900])
  const ctx = createCanvas(1600, 900).getContext('2d')
  ctx.drawImage(bitmap, 0, 0)
  assert.equal(ctx.getImageData(100, 100, 1, 1).data[3], 255)
  assert.equal(ctx.getImageData(1500, 100, 1, 1).data[3], 0)
  await assert.rejects(prepareAssistantImage('https://example.test/picture.png', signal), /格式/)
  await assert.rejects(prepareAssistantImage(small, AbortSignal.abort()), { name: 'AbortError' })
})
