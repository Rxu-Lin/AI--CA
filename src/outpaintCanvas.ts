import { OutpaintGeometryError, outpaintTargetSize, protectedRect, type PixelSize, type OutpaintInsets, type OutpaintSide, type Rect, outpaintWorkFrame } from './outpaint.ts'

type Raster = HTMLImageElement | HTMLCanvasElement
type Frame = ReturnType<typeof outpaintWorkFrame>
function canvasAt(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('浏览器无法创建扩图画布。')
  ctx.imageSmoothingQuality = 'high'
  return { canvas, ctx }
}

export function rasterSize(image: Raster): PixelSize {
  return { width: 'naturalWidth' in image ? image.naturalWidth : image.width, height: 'naturalHeight' in image ? image.naturalHeight : image.height }
}

export function outpaintInputs(base: Raster, rect: Rect, side: OutpaintSide | undefined, frame: Frame, luminance: boolean) {
  const ref = canvasAt(frame.width, frame.height), mask = canvasAt(frame.width, frame.height)
  const x = frame.x + rect.x * frame.scale, y = frame.y + rect.y * frame.scale
  const w = rect.width * frame.scale, h = rect.height * frame.scale
  ref.ctx.drawImage(base, side ? rect.x : 0, side ? rect.y : 0, rect.width, rect.height, x, y, w, h)
  if (luminance) {
    mask.ctx.fillStyle = '#fff'
    mask.ctx.fillRect(0, 0, frame.width, frame.height)
  }
  mask.ctx.fillStyle = '#000'
  mask.ctx.fillRect(Math.round(x), Math.round(y), Math.round(x + w) - Math.round(x), Math.round(y + h) - Math.round(y))
  let referenceImageUrl = ref.canvas.toDataURL('image/png')
  // Busy photographic inputs may exceed the provider's per-reference upload limit.
  if (referenceImageUrl.length > 20 * 1024 * 1024 * 4 / 3) referenceImageUrl = ref.canvas.toDataURL('image/webp', .96)
  const maskUrl = mask.canvas.toDataURL('image/png')
  ref.canvas.width = mask.canvas.width = 0
  return { referenceImageUrl, maskUrl }
}

// Match only the low-frequency colour offset across the seam, leaving the new texture intact.
function blendOutside(ctx: CanvasRenderingContext2D, base: Raster, rect: Rect, sideRedo: boolean, side: OutpaintSide) {
  const vertical = side === 'left' || side === 'right'
  const leading = side === 'left' || side === 'top'
  const span = vertical ? rect.height : rect.width
  const edge = vertical ? rect.x + (leading ? 0 : rect.width) : rect.y + (leading ? 0 : rect.height)
  const depth = Math.min(24, leading ? edge : (vertical ? ctx.canvas.width : ctx.canvas.height) - edge)
  if (!depth) return
  const line = { x: vertical ? edge - Number(!leading) : rect.x, y: vertical ? rect.y : edge - Number(!leading), w: vertical ? 1 : span, h: vertical ? span : 1 }
  const start = leading ? edge - depth : edge
  const strip = ctx.getImageData(vertical ? start : rect.x, vertical ? rect.y : start, vertical ? depth : span, vertical ? span : depth)
  const oldEdge = ctx.getImageData(line.x, line.y, line.w, line.h).data
  const sample = canvasAt(line.w, line.h)
  sample.ctx.drawImage(base, line.x - (sideRedo ? 0 : rect.x), line.y - (sideRedo ? 0 : rect.y), line.w, line.h, 0, 0, line.w, line.h)
  const original = sample.ctx.getImageData(0, 0, line.w, line.h).data
  for (let i = 0; i < span; i++) {
    const delta = [0, 0, 0]
    let count = 0
    for (let j = Math.max(0, i - 2); j <= Math.min(span - 1, i + 2); j++) {
      const k = j * 4
      if (original[k + 3] < 240 || oldEdge[k + 3] < 240) continue
      for (let c = 0; c < 3; c++) delta[c] += original[k + c] - oldEdge[k + c]
      count++
    }
    if (!count) continue
    for (let c = 0; c < 3; c++) delta[c] = Math.max(-24, Math.min(24, delta[c] / count))
    for (let d = 0; d < depth; d++) {
      const offset = leading ? depth - 1 - d : d
      const k = 4 * (vertical ? i * depth + offset : offset * span + i)
      const weight = (1 - d / depth) ** 2
      for (let c = 0; c < 3; c++) strip.data[k + c] += delta[c] * weight
    }
  }
  ctx.putImageData(strip, vertical ? start : rect.x, vertical ? rect.y : start)
  sample.canvas.width = 0
}

export function compositeOutpaint(source: Raster, generated: Raster, m: OutpaintInsets, frame: Frame, side?: OutpaintSide, previous?: Raster) {
  const sourceSize = rasterSize(source), target = outpaintTargetSize(sourceSize.width, sourceSize.height, m)
  const rect = protectedRect(sourceSize, m, side)
  if (side && (!previous || rasterSize(previous).width !== target.width || rasterSize(previous).height !== target.height)) throw new OutpaintGeometryError('上次扩图的尺寸与此次画布不一致。')
  const base = previous && side ? previous : source
  const { width, height } = rasterSize(generated)
  // Never stretch an unexpected provider composition into a plausible-looking export.
  if (Math.abs(Math.log((width / height) / (frame.width / frame.height))) > .025) throw new OutpaintGeometryError('服务返回的宽高比与工作画布不符，无法准确对齐原图。')
  const returnedScale = Math.min(width / frame.width, height / frame.height)
  const x = (width - frame.width * returnedScale) / 2 + frame.x * returnedScale
  const y = (height - frame.height * returnedScale) / 2 + frame.y * returnedScale
  const scale = frame.scale * returnedScale
  const { canvas, ctx } = canvasAt(target.width, target.height)
  ctx.drawImage(generated, x, y, target.width * scale, target.height * scale, 0, 0, target.width, target.height)
  for (const direction of ['top', 'right', 'bottom', 'left'] as const) blendOutside(ctx, base, rect, Boolean(side), direction)
  ctx.clearRect(rect.x, rect.y, rect.width, rect.height)
  ctx.drawImage(base, side ? rect.x : 0, side ? rect.y : 0, rect.width, rect.height, rect.x, rect.y, rect.width, rect.height)
  return canvas
}
