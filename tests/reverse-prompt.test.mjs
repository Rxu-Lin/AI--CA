import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { createServer as createViteServer } from 'vite'
import { indexResultVersions, nodeResultVersions, versionCopyFields, withoutVersionRecord, withVersionReversePrompt } from '../src/resultVersions.ts'
import { createCanvasMediaClipboard, parseCanvasMediaClipboard, serializeCanvasMediaClipboard } from '../src/canvasMediaClipboard.ts'

test('reverse prompts belong to individual image versions, including duplicate assets and legacy node-only outputs', () => {
  const node = { id: 'render', position: { x: 0, y: 0 }, data: { kind: 'image', status: 'done', title: '生成图像', imageUrl: '/same.png', prompt: '新草稿' } }
  const version = { id: node.id, status: '成功', model: 'image-model', createdAt: 'same', size: '1024x1024', imageUrl: '/same.png' }
  const old = [{ ...version, prompt: '第二版原文' }, { ...version, prompt: '第一版原文' }]
  const saved = withVersionReversePrompt(old, node, 0, '/same.png', '修改后的反推词')
  assert.equal(saved[0], old[0])
  assert.equal(saved[1].prompt, '第一版原文')
  const reopened = nodeResultVersions(node, indexResultVersions(JSON.parse(JSON.stringify(saved))), { index: 0, count: 2 })
  assert.equal(reopened.items[reopened.viewedIndex].reversePrompt, '修改后的反推词')
  assert.equal(reopened.items[reopened.outputIndex].reversePrompt, undefined)
  const data = { ...node.data, ...versionCopyFields(reopened.items[0]) }
  const copy = parseCanvasMediaClipboard(serializeCanvasMediaClipboard(createCanvasMediaClipboard([{ ...node, data }])))
  assert.equal(copy.items[0].data.reversePrompt, '修改后的反推词')
  assert.equal(copy.items[0].data.generationPrompt, '第一版原文')
  assert.deepEqual(withoutVersionRecord(saved, node.id, 'image', 0), [old[0]])
  assert.equal(withVersionReversePrompt(saved, node, 0, '/removed.png', 'wrong image'), saved)

  const legacy = withVersionReversePrompt([], node, 0, node.data.imageUrl, '补存旧项目图片')
  assert.equal(legacy.length, 1)
  assert.equal(legacy[0].reversePrompt, '补存旧项目图片')
})

test('the image analysis route sends a single fixed Terra chat request and preserves upstream errors', async t => {
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const calls = []
  let status = 200
  let reply = { choices: [{ message: { content: '  柔光下的静物  ' } }] }
  const upstream = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push({ path: req.url, authorization: req.headers.authorization, body: JSON.parse(body) })
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply))
  })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => upstream.close(resolve)))
  const vite = await createViteServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, logLevel: 'error' })
  const app = createServer(vite.middlewares)
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  t.after(async () => { await new Promise(resolve => app.close(resolve)); await vite.close() })
  const endpoint = `http://127.0.0.1:${upstream.address().port}/proxy/v1/images/generations`
  const run = (key = 'fixture-key', source = image) => fetch(`http://127.0.0.1:${app.address().port}/api/images/reverse-prompt`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ endpoint, image: source, model: 'another-model' }),
  })
  assert.equal((await run('')).status, 400)
  assert.equal((await run('fixture-key', '/not-an-image')).status, 400)
  assert.equal(calls.length, 0)
  const result = await run()
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { prompt: '柔光下的静物' })
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.path, '/proxy/v1/chat/completions')
  assert.equal(call.authorization, 'Bearer fixture-key')
  assert.equal(call.body.model, 'gpt-6.1-terra')
  assert.equal(call.body.stream, false)
  assert.equal(call.body.messages[1].content[1].image_url.url, image)
  reply = { data: { choices: [{ message: { content: [{ type: 'text', text: '白色背景' }] } }] } }
  assert.deepEqual(await (await run()).json(), { prompt: '白色背景' })
  reply = { choices: [{ message: { content: '' } }] }
  assert.equal((await run()).status, 502)
  status = 401
  reply = { error: { message: 'invalid key' } }
  const denied = await run()
  assert.equal(denied.status, 401)
  assert.match((await denied.json()).error, /401/)
})
