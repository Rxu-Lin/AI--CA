import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readCanvasImageFile } from '../src/imageDownload.ts'

const base = 'https://canvas.example/'
const asset = '/api/projects/assets/test/images/result.png'
globalThis.window = { location: new URL(base) }
globalThis.document = { baseURI: base, createElement() { throw Error('unexpected canvas') } }
after(() => { delete globalThis.window; delete globalThis.document })

test('missing assets and HTML or JSON responses never become image downloads', async t => {
  const fetch = t.mock.method(globalThis, 'fetch')
  for (const [status, type, expected] of [
    [404, 'application/json', /不存在/],
    [200, 'application/json', /有效图片/],
    [200, 'text/html', /有效图片/],
  ]) {
    fetch.mock.mockImplementation(async () => new Response('error', { status, headers: { 'Content-Type': type } }))
    await assert.rejects(readCanvasImageFile(asset), expected)
  }
})

test('only the matching decoded version can rescue a missing file at its natural dimensions', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  const preview = { currentSrc: new URL(asset, base).href, complete: true, naturalWidth: 1200, naturalHeight: 2132 }
  const blob = new Blob(['pixels'], { type: 'image/png' })
  const canvas = {
    width: 0, height: 0,
    getContext: () => ({ drawImage(image, x, y) { assert.equal(image, preview); assert.deepEqual([x, y], [0, 0]) } }),
    toBlob(callback, type) { assert.equal(type, 'image/png'); callback(blob) },
  }
  const create = t.mock.method(document, 'createElement', () => canvas)
  await assert.rejects(readCanvasImageFile(asset, { ...preview, currentSrc: base + 'another-version.png' }), /不存在/)
  await assert.rejects(readCanvasImageFile(asset, { ...preview, naturalWidth: 0 }), /不存在/)
  assert.equal(create.mock.callCount(), 0)
  assert.deepEqual(await readCanvasImageFile(asset, preview), { blob, extension: 'png' })
  assert.deepEqual([canvas.width, canvas.height], [1200, 2132])
})
