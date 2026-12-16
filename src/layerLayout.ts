import type { LayerDocument, RasterLayer } from './layerDocument.ts'

export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
export type LayerTransform = Point & { scale: number }
export type Corner = 'nw' | 'ne' | 'se' | 'sw'
export type AlphaInfo = { width: number; height: number; bounds: Rect | null; hits?: Uint8Array }

export const identityTransform: LayerTransform = { x: 0, y: 0, scale: 1 }
export const layerPixelLimit = 16_777_216
const maxScaledSide = 8192
// Outward pixel rounding can add up to two rows and columns to a transformed bitmap.
export const layerRasterBudget = layerPixelLimit + 4 * maxScaledSide

export function layerFrame(layer: RasterLayer, transform = layer.transform ?? identityTransform): Rect {
  return { x: layer.x * transform.scale + transform.x, y: layer.y * transform.scale + transform.y,
    width: layer.width * transform.scale, height: layer.height * transform.scale }
}

export function withLayerLocks(doc: LayerDocument): LayerDocument {
  if (doc.layers.every(layer => layer.locked !== undefined)) return doc
  return { ...doc, layers: doc.layers.map((layer, index) => ({ ...layer, locked: layer.locked ?? index === 0 })) }
}

// Read strips to keep the temporary RGBA buffer small. Retain one bit per pixel for picking.
export function readLayerAlpha(image: HTMLImageElement, collectHits = true): AlphaInfo {
  const width = image.naturalWidth, height = image.naturalHeight
  if (!width || !height || width * height > layerPixelLimit) throw new Error('无法读取图层像素，图层图片需在 1600 万像素以内。')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.min(128, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const hits = collectHits ? new Uint8Array(Math.ceil(width * height / 8)) : undefined
  let left = width, right = -1, top = height, bottom = -1
  try {
    for (let row = 0; row < height; row += canvas.height) {
      const rows = Math.min(canvas.height, height - row)
      ctx.clearRect(0, 0, width, rows)
      ctx.drawImage(image, 0, row, width, rows, 0, 0, width, rows)
      const { data } = ctx.getImageData(0, 0, width, rows)
      for (let y = 0; y < rows; y++) {
        let rowLeft = width, rowRight = -1
        for (let x = 0, i = y * width * 4 + 3; x < width; x++, i += 4) {
          if (!data[i]) continue
          if (x < rowLeft) rowLeft = x
          rowRight = x
          if (hits) {
            const pixel = (row + y) * width + x
            hits[pixel >>> 3] |= 1 << (pixel & 7)
          }
        }
        if (rowRight < 0) continue
        left = Math.min(left, rowLeft); right = Math.max(right, rowRight)
        top = Math.min(top, row + y); bottom = row + y
      }
    }
  } finally { canvas.width = canvas.height = 1 }
  const bounds = right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
  return { width, height, bounds, hits }
}

export function contentFrame(frame: Rect, alpha: AlphaInfo, padding = 0): Rect | null {
  if (!alpha.bounds) return null
  const { x, y, width, height } = alpha.bounds
  const left = Math.max(0, x - padding), top = Math.max(0, y - padding)
  const right = Math.min(alpha.width, x + width + padding), bottom = Math.min(alpha.height, y + height + padding)
  return { x: frame.x + left * frame.width / alpha.width, y: frame.y + top * frame.height / alpha.height,
    width: (right - left) * frame.width / alpha.width, height: (bottom - top) * frame.height / alpha.height }
}

export function hitLayer(point: Point, frame: Rect, alpha: AlphaInfo) {
  const x = Math.floor((point.x - frame.x) * alpha.width / frame.width)
  const y = Math.floor((point.y - frame.y) * alpha.height / frame.height)
  if (x < 0 || y < 0 || x >= alpha.width || y >= alpha.height || !alpha.hits) return false
  const index = y * alpha.width + x
  return Boolean(alpha.hits[index >>> 3] & (1 << (index & 7)))
}

export function moveLayerContent(start: LayerTransform, bounds: Rect, delta: Point, paper: {width: number; height: number}, tolerance: Point) {
  const centerX = (paper.width - bounds.width) / 2 - bounds.x
  const centerY = (paper.height - bounds.height) / 2 - bounds.y
  const guideX = Math.abs(centerX - delta.x) <= tolerance.x, guideY = Math.abs(centerY - delta.y) <= tolerance.y
  return { transform: { ...start, x: start.x + (guideX ? centerX : delta.x), y: start.y + (guideY ? centerY : delta.y) }, guideX, guideY }
}

export function resizeLayerContent(start: LayerTransform, bounds: Rect, corner: Corner, delta: Point, sampledBounds = bounds): LayerTransform {
  const diagonal = { x: corner.endsWith('e') ? bounds.width : -bounds.width, y: corner.startsWith('s') ? bounds.height : -bounds.height }
  const anchor = { x: bounds.x + (diagonal.x < 0 ? bounds.width : 0), y: bounds.y + (diagonal.y < 0 ? bounds.height : 0) }
  const requested = 1 + (delta.x * diagonal.x + delta.y * diagonal.y) / (diagonal.x ** 2 + diagonal.y ** 2)
  const limit = Math.min(maxScaledSide / Math.max(sampledBounds.width, sampledBounds.height), Math.sqrt(layerPixelLimit / (sampledBounds.width * sampledBounds.height)))
  const ratio = Math.max(Math.min(1, 1 / Math.min(bounds.width, bounds.height)), Math.min(Math.max(1, limit), requested))
  return { scale: start.scale * ratio, x: anchor.x + (start.x - anchor.x) * ratio, y: anchor.y + (start.y - anchor.y) * ratio }
}
