export type PixelSize = { width: number; height: number }
export type OutpaintSide = 'top' | 'right' | 'bottom' | 'left'
export type OutpaintInsets = Record<OutpaintSide, number>
export type OutpaintProvider = 'apimart' | 'fal' | 'openai' | 'mock'
export type OutpaintSettings = {
  insets: OutpaintInsets
  preset: string
  prompt: string
  provider: OutpaintProvider
  model: string
  side?: OutpaintSide
}
export type OutpaintJob = { requestId: string; provider: 'apimart' | 'fal'; model: string; side?: OutpaintSide }
export type Rect = PixelSize & { x: number; y: number }
export class OutpaintGeometryError extends Error {}
export const flareModel = 'gpt-image-2.6-flare'
export const outpaintSides: OutpaintSide[] = ['top', 'right', 'bottom', 'left']
export const sideLabels: Record<OutpaintSide, string> = { top: '上', right: '右', bottom: '下', left: '左' }
export const outpaintMaxSide = 16384
export const outpaintMaxPixels = 64_000_000
export const outpaintPresets = ['free', '1:1', '4:5', '3:4', '4:3', '2:3', '3:2', '9:16', '16:9', '21:9']

export function outpaintTargetSize(w: number, h: number, m: OutpaintInsets): PixelSize {
  return { width: w + m.left + m.right, height: h + m.top + m.bottom }
}

export function anchoredInsets(source: PixelSize, target: PixelSize, ax = .5, ay = .5): OutpaintInsets {
  const dx = Math.max(0, Math.round(target.width - source.width))
  const dy = Math.max(0, Math.round(target.height - source.height))
  const left = Math.round(dx * ax), top = Math.round(dy * ay)
  return { left, top, right: dx - left, bottom: dy - top }
}

export function outpaintAnchor(m: OutpaintInsets, fallback = { x: .5, y: .5 }) {
  return { x: m.left + m.right ? m.left / (m.left + m.right) : fallback.x,
    y: m.top + m.bottom ? m.top / (m.top + m.bottom) : fallback.y }
}

// Older projects recorded the source on a reduced working canvas.
export function restoreInsets(m: OutpaintInsets | undefined, recorded: PixelSize, source: PixelSize) {
  if (!m || !outpaintSides.every(s => Number.isFinite(m[s]) && m[s] >= 0) || !recorded.width || !recorded.height) return
  const dx = source.width / recorded.width, dy = source.height / recorded.height
  if (Math.abs(dx / dy - 1) > .005) return
  return { left: Math.round(m.left * dx), right: Math.round(m.right * dx), top: Math.round(m.top * dy), bottom: Math.round(m.bottom * dy) }
}

export function defaultOutpaintInsets(width: number, height: number): OutpaintInsets {
  const scale = Math.max(1, Math.min(1.36, outpaintMaxSide / Math.max(width, height), Math.sqrt(outpaintMaxPixels / (width * height))))
  return anchoredInsets({ width, height }, { width: Math.floor(width * scale), height: Math.floor(height * scale) })
}

export function presetSize(source: PixelSize, preset: string): PixelSize {
  const [rw, rh] = preset.split(':').map(Number)
  // Use integer units so a portrait fitted into 16:9 is actually 16:9 on export.
  let unit = Math.ceil(Math.max(source.width / rw, source.height / rh))
  if (rw * unit === source.width && rh * unit === source.height) unit = Math.ceil(unit * 1.2)
  return { width: rw * unit, height: rh * unit }
}

export function geometryError(source: PixelSize, m: OutpaintInsets) {
  const { width, height } = outpaintTargetSize(source.width, source.height, m)
  if (![source.width, source.height].every(v => Number.isInteger(v) && v > 0) ||
      !outpaintSides.every(s => Number.isInteger(m[s]) && m[s] >= 0)) return '尺寸须为有效的整像素。'
  if (Math.max(width, height) > outpaintMaxSide || width * height > outpaintMaxPixels) return '输出尺寸最多为 6400 万像素，最长边 16384 px。'
  if (width === source.width && height === source.height) return '请至少扩展一个方向。'
  return ''
}

export function workSizeAllowed(size: PixelSize) {
  const { width: w, height: h } = size
  return [w, h].every(v => Number.isInteger(v) && v > 0 && v <= 3840 && v % 16 === 0)
    && Math.max(w, h) <= Math.min(w, h) * 3 && w * h >= 655_360 && w * h <= 8_294_400
}

// Uniform fit with a small optional gutter. The same transform is inverted on export.
export function outpaintWorkFrame(target: PixelSize, compatibleRatio?: number) {
  const aspect = compatibleRatio ?? Math.max(1 / 3, Math.min(3, target.width / target.height))
  const h = Math.max(target.height, target.width / aspect), w = h * aspect
  const factor = Math.min(3840 / Math.max(w, h), Math.sqrt(8_294_400 / (w * h)), Math.max(1, Math.sqrt(1_048_576 / (w * h))))
  let width = Math.ceil(w * factor / 16 - 1e-7) * 16, height = Math.ceil(h * factor / 16 - 1e-7) * 16
  if (width * height > 8_294_400) {
    width = Math.floor(w * factor / 16 + 1e-7) * 16
    height = Math.floor(h * factor / 16 + 1e-7) * 16
  }
  width = Math.min(width, height * 3)
  height = Math.min(height, width * 3)
  const scale = Math.min(factor, width / target.width, height / target.height)
  return { width, height, scale, x: (width - target.width * scale) / 2, y: (height - target.height * scale) / 2 }
}

export function protectedRect(source: PixelSize, m: OutpaintInsets, side?: OutpaintSide): Rect {
  const t = outpaintTargetSize(source.width, source.height, m)
  switch (side) {
    case 'top': return { x: 0, y: m.top, width: t.width, height: t.height - m.top }
    case 'bottom': return { x: 0, y: 0, width: t.width, height: t.height - m.bottom }
    case 'left': return { x: m.left, y: 0, width: t.width - m.left, height: t.height }
    case 'right': return { x: 0, y: 0, width: t.width - m.right, height: t.height }
    default: return { x: m.left, y: m.top, ...source }
  }
}

export const naturalExtensionPrompt = '自然延续原图边缘的场景与背景。沿用透视、构图、光照方向、材质、反射、阴影和颗粒，衔接穿过边缘的轮廓与直线。保留原有主体、文字和标志，避免在新增区域复制它们。'
export function outpaintPrompt(source: PixelSize, settings: OutpaintSettings) {
  const m = settings.insets, size = outpaintTargetSize(source.width, source.height, m)
  const area = settings.side ? '只重做' + sideLabels[settings.side] + '侧的扩展区域' : '只补全新增区域'
  return [naturalExtensionPrompt, area + '。原图 ' + source.width + '×' + source.height + '，最终画布 ' + size.width + '×' + size.height + '。' +
    outpaintSides.map(side => sideLabels[side] + '侧 ' + m[side] + ' px').join('，') + '。', settings.prompt.trim()].filter(Boolean).join('\n\n')
}
