import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, Image } from '@napi-rs/canvas'
import { alignDecomposedLayers } from '../src/decompositionOrder.ts'
import { createLayerDocument, renderLayerDocument } from '../src/layerDocument.ts'
import { cutoutDocument, markedCutoutImage } from '../src/subjectCutout.ts'
import { emptyFineDraft } from '../src/fineLayerDocument.ts'
import { createLayerSplitService } from '../server/layerSplitPlugin.ts'

globalThis.document = { createElement: () => createCanvas(1, 1) }
globalThis.Image = Image

function raster(color, x, y, width, height) {
  const canvas = createCanvas(30, 20)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = color
  ctx.fillRect(x, y, width, height)
  return { imageUrl: canvas.toDataURL('image/png'), width: 30, height: 20 }
}
const background = raster('#f6e9cc', 0, 0, 30, 20)
const product = raster('#004466', 4, 3, 17, 12)
const label = raster('#eddd00', 8, 4, 14, 8)
const source = { url: background.imageUrl, width: 30, height: 20 }
const job = { requestId: 'demo', numLayers: 3, width: 30, height: 20, caption: '' }

test('opaque background returned last is restored under the subject and its overlapping label', async () => {
  const order = [background, product, label]
  const composite = await renderLayerDocument(createLayerDocument(job, order))
  const url = composite.toDataURL('image/png')
  assert.deepEqual(await alignDecomposedLayers(url, [label, product, background]), order)
  assert.deepEqual(await alignDecomposedLayers(url, order), order)
})

test('transparent cutouts retain alpha, reject blank or opaque returns, and support original or centered dimensions', async () => {
  const large = { ...source, width: 60, height: 40 }
  const original = await cutoutDocument(product.imageUrl, large, 'original', '产品')
  assert.deepEqual([original.width, original.height, original.layers[0].name], [60, 40, '产品'])
  const ctx = (await renderLayerDocument(original)).getContext('2d')
  assert.equal(ctx.getImageData(0, 0, 1, 1).data[3], 0)
  assert.equal(ctx.getImageData(24, 18, 1, 1).data[3], 255)
  const centered = await cutoutDocument(product.imageUrl, large, 'centered', '')
  assert.deepEqual([centered.width, centered.height], [30, 20])
  await assert.rejects(cutoutDocument(background.imageUrl, source, 'original', '背景'), /透明主体/)
  await assert.rejects(cutoutDocument(raster('#000', 0, 0, 0, 0).imageUrl, source, 'centered', '空'), /透明主体/)
  await assert.rejects(cutoutDocument(product.imageUrl, { ...source, width: 20 }, 'original', '主体'), /比例/)
})

test('cutout queue sends the clean source and a separate marked copy, and rejects empty or mismatched guidance', async () => {
  const draft = emptyFineDraft()
  assert.equal(await markedCutoutImage(source, draft), undefined)
  draft.points = [{ x: 12, y: 9, label: 1 }]
  const markedImageUrl = await markedCutoutImage(source, draft)
  assert.notEqual(markedImageUrl, source.url)
  const calls = []
  const service = createLayerSplitService({
    loadImageBuffer: async url => ({ buffer: Buffer.from(url.split(',')[1], 'base64'), mediaType: 'image/png' }),
    fetchUpstream: async (url, init) => {
      calls.push([url, JSON.parse(init.body)])
      return Response.json({ request_id: 'test-cutout-receipt' })
    },
  })
  const body = { apiKey: 'test-key', imageUrl: source.url, placement: 'original' }
  await assert.rejects(service.cutoutSubmit(body), /描述/)
  await assert.rejects(service.cutoutSubmit({ ...body, description: '产品', placement: 'unsupported' }), /位置/)
  await assert.rejects(service.cutoutSubmit({ ...body, markedImageUrl: createCanvas(4, 4).toDataURL('image/png') }), /尺寸/)
  assert.equal(calls.length, 0)
  const received = await service.cutoutSubmit({ ...body, description: '产品', markedImageUrl })
  assert.equal(received.model, 'google/nano-banana-3/segment')
  const [url, payload] = calls[0]
  assert.equal(url, 'https://queue.fal.run/google/nano-banana-3/segment')
  assert.equal(payload.image_url, source.url)
  assert.equal(payload.marked_image_url, markedImageUrl)
  assert.equal(payload.placement, 'original')
  assert.deepEqual(payload.objects, ['产品'])
})

test('original-position cutout removes model padding and preserves pixel coordinates in a nonstandard aspect ratio', async () => {
  const padded = createCanvas(111, 74)
  const ctx = padded.getContext('2d')
  ctx.fillStyle = '#822244'
  ctx.fillRect(20, 17, 42, 32)
  const frame = { width: 111, height: 74, x: 0, y: 2, contentWidth: 110, contentHeight: 70 }
  const doc = await cutoutDocument(padded.toDataURL('image/png'), { ...source, width: 110, height: 70 }, 'original', '产品', frame)
  const result = (await renderLayerDocument(doc)).getContext('2d')
  assert.deepEqual([doc.width, doc.height], [110, 70])
  assert.deepEqual([...result.getImageData(20, 15, 1, 1).data], [130, 34, 68, 255])
  assert.equal(result.getImageData(20, 14, 1, 1).data[3], 0)
})
