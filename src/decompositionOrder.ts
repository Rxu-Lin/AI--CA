import { loadLayerImage, type LayerImage } from './layerDocument.ts'

function canvasOfSize(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function* stackingOrders(indices: number[]): Generator<number[]> {
  if (!indices.length) { yield []; return }
  for (const index of indices) {
    for (const rest of stackingOrders(indices.filter(item => item !== index))) yield [index, ...rest]
  }
}

// Compare premultiplied RGB as well as alpha so transparent originals can be matched.
function pixelError(actual: Uint8ClampedArray, target: Uint8ClampedArray) {
  let total = 0
  for (let i = 0; i < actual.length; i += 4) {
    const a = actual[i + 3], b = target[i + 3]
    total += Math.abs(a - b)
    for (let c = 0; c < 3; c++) total += Math.abs(actual[i + c] * a - target[i + c] * b) / 255
  }
  return total / actual.length
}

export async function alignDecomposedLayers(sourceImageUrl: string, layers: LayerImage[], signal?: AbortSignal): Promise<LayerImage[]> {
  if (layers.length < 3 || layers.length > 6) throw new Error('Nano Banana 3 应返回 3–6 个图层。')
  const source = await loadLayerImage(sourceImageUrl)
  const scale = Math.min(1, 80 / Math.max(source.naturalWidth, source.naturalHeight))
  const width = Math.max(1, Math.round(source.naturalWidth * scale))
  const height = Math.max(1, Math.round(source.naturalHeight * scale))
  const ctx = canvasOfSize(width, height).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  const target = ctx.getImageData(0, 0, width, height).data

  const thumbnails: HTMLCanvasElement[] = []
  for (const layer of layers) {
    signal?.throwIfAborted()
    const thumb = canvasOfSize(width, height)
    thumb.getContext('2d')!.drawImage(await loadLayerImage(layer.imageUrl), 0, 0, width, height)
    thumbnails.push(thumb)
  }
  const indices = layers.map((_, index) => index)
  let best = indices, bestError = Infinity, originalError = Infinity, checked = 0
  // The endpoint specifies bottom-to-top order. Its public demo includes an opaque plate last.
  // Search only tiny previews, preserving the provider order when the evidence is inconclusive.
  for (const order of stackingOrders(indices)) {
    if (checked > 0 && checked % 60 === 0) await new Promise(resolve => setTimeout(resolve, 0))
    signal?.throwIfAborted()
    ctx.clearRect(0, 0, width, height)
    for (const i of order) ctx.drawImage(thumbnails[i], 0, 0)
    const error = pixelError(ctx.getImageData(0, 0, width, height).data, target)
    if (checked++ === 0) originalError = error
    if (error < bestError) { best = order; bestError = error }
    if (bestError === 0) break
  }
  return originalError - bestError > Math.max(0.5, originalError * 0.02) ? best.map(i => layers[i]) : layers
}
