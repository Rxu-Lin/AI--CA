import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { anchoredInsets, geometryError, outpaintTargetSize, outpaintWorkFrame, presetSize, protectedRect, restoreInsets, workSizeAllowed } from '../src/outpaint.ts'
import { compositeOutpaint, outpaintInputs } from '../src/outpaintCanvas.ts'
import { collectOutpaint, FinishedOutpaintError } from '../src/outpaintClient.ts'
import { IDBFactory } from 'fake-indexeddb'
import { forgetOutpaint, keepOutpaint, pendingOutpaintCount, readPendingOutpaints } from '../src/outpaintRecovery.ts'

globalThis.document = { createElement: () => createCanvas(1, 1) }
const pixel = (ctx, x, y) => [...ctx.getImageData(x, y, 1, 1).data]
const ctxOf = canvas => canvas.getContext('2d')
const pixels = (canvas, x, y, w, h) => Buffer.from(ctxOf(canvas).getImageData(x, y, w, h).data)
const solid = (size, fill) => {
  const canvas = createCanvas(size.width, size.height), ctx = ctxOf(canvas)
  ctx.fillStyle = fill
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}

test('left anchor extends a 1080×1350 portrait to 2400×1350 exactly', () => {
  const source = { width: 1080, height: 1350 }, target = presetSize(source, '16:9')
  const insets = anchoredInsets(source, target, 0, .5)
  assert.deepEqual(target, { width: 2400, height: 1350 })
  assert.deepEqual(insets, { left: 0, right: 1320, top: 0, bottom: 0 })
  assert.deepEqual(outpaintTargetSize(source.width, source.height, insets), target)
  const work = outpaintWorkFrame(target)
  assert.equal(work.scale, 1)
  assert.deepEqual([work.width, work.height, work.x, work.y], [2400, 1360, 0, 5])
})

test('model dimensions are legal at tiny, full-size and panoramic output sizes', () => {
  for (const width of [1, 17, 257, 1080, 3087, 4097, 10000, 16384]) for (const height of [11, 64, 281, 1111, 3057, 16384]) {
    const work = outpaintWorkFrame({ width, height })
    assert.ok(workSizeAllowed(work))
    assert.ok(work.x >= -1e-8 && work.y >= -1e-8)
    assert.ok(Math.abs(work.x * 2 + width * work.scale - work.width) < 1e-7)
    assert.ok(Math.abs(work.y * 2 + height * work.scale - work.height) < 1e-7)
  }
  assert.match(geometryError({ width: 8192, height: 8192 }, { top: 1, right: 0, bottom: 0, left: 0 }), /6400/)
})

test('old 3072px work-canvas margins migrate to the original pixel grid', () => {
  const margins = { top: 50, right: 300, bottom: 0, left: 150 }
  assert.deepEqual(restoreInsets(margins, { width: 3072, height: 1536 }, { width: 6144, height: 3072 }),
    { top: 100, right: 600, bottom: 0, left: 300 })
  assert.equal(restoreInsets(margins, { width: 3072, height: 1536 }, { width: 1536, height: 3072 }), undefined)
})

test('APIMart and fal masks edit identical regions with their respective channel conventions', async () => {
  const source = solid({ width: 45, height: 61 }, '#b17269')
  const m = { left: 9, right: 32, top: 13, bottom: 22 }, size = { width: 45, height: 61 }
  const frame = outpaintWorkFrame(outpaintTargetSize(45, 61, m)), rect = protectedRect(size, m)
  for (const fal of [false, true]) {
    const { referenceImageUrl, maskUrl } = outpaintInputs(source, rect, undefined, frame, fal)
    const ref = await loadImage(referenceImageUrl), mask = await loadImage(maskUrl)
    assert.deepEqual([ref.width, ref.height, mask.width, mask.height], [frame.width, frame.height, frame.width, frame.height])
    const canvas = createCanvas(frame.width, frame.height), ctx = ctxOf(canvas)
    ctx.drawImage(mask, 0, 0)
    assert.deepEqual(pixel(ctx, Math.floor(frame.width / 2), Math.floor(frame.height / 2)), [0, 0, 0, 255])
    assert.deepEqual(pixel(ctx, 8, 8), fal ? [255, 255, 255, 255] : [0, 0, 0, 0])
  }
})

test('native pixels survive PNG export and each side redo preserves all pixels outside its strip', async () => {
  const size = { width: 3201, height: 157 }, m = { top: 31, right: 230, bottom: 21, left: 72 }
  const source = solid(size, '#c2a795'), ctx = ctxOf(source)
  const glass = ctx.createLinearGradient(0, 0, 110, 0)
  glass.addColorStop(0, '#332e2d'); glass.addColorStop(.49, '#eddbbe'); glass.addColorStop(.54, '#fff'); glass.addColorStop(1, '#332e2d')
  ctx.fillStyle = glass; ctx.fillRect(23, 14, 110, 110)
  ctx.font = '11px sans-serif'; ctx.fillStyle = '#171613'; ctx.fillText('STUDIO / PURE  30 ml', 27, 94)
  ctx.beginPath(); ctx.moveTo(0, 81); ctx.lineTo(size.width, 127); ctx.stroke()
  ctx.clearRect(301, 22, 15, 15)
  const target = outpaintTargetSize(size.width, size.height, m), frame = outpaintWorkFrame(target)
  const generated = solid(frame, '#b8a08f'), originalPixels = pixels(source, 0, 0, size.width, size.height)
  const out = compositeOutpaint(source, generated, m, frame)
  assert.deepEqual([out.width, out.height], [target.width, target.height])
  const decoded = await loadImage(out.toBuffer('image/png'))
  const exported = createCanvas(decoded.width, decoded.height)
  ctxOf(exported).drawImage(decoded, 0, 0)
  assert.ok(pixels(exported, m.left, m.top, size.width, size.height).equals(originalPixels))
  assert.deepEqual(pixel(ctxOf(out), 0, 0), [184, 160, 143, 255])
  const near = pixel(ctxOf(out), m.left - 1, m.top + 4)
  assert.ok(near[0] > 184 && near[0] <= 194)
  assert.deepEqual(pixel(ctxOf(out), m.left - 25, m.top + 4), [184, 160, 143, 255])
  for (const side of ['top', 'right', 'bottom', 'left']) {
    const next = compositeOutpaint(source, solid(frame, '#3f485c'), m, frame, side, out)
    const r = protectedRect(size, m, side), args = [r.x, r.y, r.width, r.height]
    assert.ok(pixels(next, ...args).equals(pixels(out, ...args)), side)
    assert.ok(!pixels(next, 0, 0, next.width, next.height).equals(pixels(out, 0, 0, out.width, out.height)))
  }
  assert.throws(() => compositeOutpaint(source, createCanvas(512, 512), m, frame), /宽高比/)
})

test('pending jobs survive reopening storage and completing one leaves other providers and tasks intact', async () => {
  globalThis.indexedDB = new IDBFactory()
  const job = { requestId: 'existing', provider: 'apimart', model: 'gpt-image-2.6-flare' }
  const entry = { job, nodeId: 'outpaint-existing', ownerId: 'ref', source: { width: 300, height: 170 },
    sourceUrl: 'data:image/png;base64,fixture', createdAt: 'now', settings: { provider: job.provider, model: job.model,
      prompt: '', preset: 'free', insets: { top: 1, right: 2, bottom: 0, left: 0 } } }
  await keepOutpaint(entry)
  await keepOutpaint({ ...entry, job: { ...job, provider: 'fal' } })
  assert.equal(await pendingOutpaintCount(), 2)
  assert.deepEqual((await readPendingOutpaints()).find(row => row.job.provider === 'apimart'), entry)
  await forgetOutpaint(job)
  assert.equal(await pendingOutpaintCount(), 1)
  assert.equal((await readPendingOutpaints())[0].job.provider, 'fal')
})

test('recovering an accepted task only queries its original ID and surfaces terminal failure', async t => {
  const paths = [], job = { requestId: 'task_existing', provider: 'apimart', model: 'gpt-image-2.6-flare' }
  const config = { mode: 'apimart', model: job.model, endpoint: 'https://example.test', apiKey: 'test' }
  let response = { status: 'completed', imageUrl: 'https://example.test/result.png' }
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    paths.push(path)
    assert.equal(JSON.parse(init.body).requestId, job.requestId)
    return Response.json(response)
  })
  assert.equal(await collectOutpaint(job, config, new AbortController().signal), response.imageUrl)
  response = { status: 'failed', error: '服务拒绝任务' }
  await assert.rejects(collectOutpaint(job, config, new AbortController().signal), FinishedOutpaintError)
  assert.deepEqual(paths, ['/api/outpaint/apimart/status', '/api/outpaint/apimart/status'])
})

test('ZIP import remaps the side-redo base and preserves the accepted task and its pixel geometry', { skip: !process.env.SKETCH_TEST_API }, async () => {
  const base = new URL(process.env.SKETCH_TEST_API)
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname))
  const post = (path, body) => fetch(new URL(path, base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const { sessionId } = await (await post('/api/projects/package/start', {})).json()
  const source = solid({ width: 91, height: 100 }, '#978472'), last = solid({ width: 160, height: 100 }, '#594937')
  const asset = async (canvas, index) => (await (await post('/api/projects/package/add-image', { sessionId, index, imageUrl: canvas.toDataURL('image/png') })).json()).relativePath
  const original = await asset(source, 1), output = await asset(last, 2)
  const job = { requestId: 'zip-test-123', model: 'gpt-image-2.6-flare', provider: 'fal', side: 'right' }
  const data = { kind: 'outpaint', sourceImageUrl: original, imageUrl: output, outpaintBaseImageUrl: output, outpaintJob: job,
    sourceWidth: 91, sourceHeight: 100, outpaintInsets: { left: 0, right: 69, top: 0, bottom: 0 }, status: 'generating' }
  const zip = await post('/api/projects/package/finish?sessionId=' + sessionId + '&filename=qa.zip&download=1',
    { version: 3, projectName: 'outpaint-qa', nodes: [{ id: 'result', type: 'workflow', position: { x: 0, y: 0 }, data }], edges: [], history: [] })
  assert.equal(zip.status, 200)
  const restored = await fetch(new URL('/api/projects/import-package', base), {
    method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: await zip.arrayBuffer(),
  })
  assert.equal(restored.status, 200)
  const row = (await restored.json()).project.nodes[0].data
  assert.deepEqual(row.outpaintJob, job)
  assert.deepEqual(row.outpaintInsets, data.outpaintInsets)
  for (const [url, expected] of [[row.sourceImageUrl, source], [row.outpaintBaseImageUrl, last]]) {
    const bytes = Buffer.from(await (await fetch(new URL(url, base))).arrayBuffer())
    assert.ok(bytes.equals(expected.toBuffer('image/png')))
  }
})
