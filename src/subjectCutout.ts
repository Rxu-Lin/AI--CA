import { canvasPixels, imageCanvas, layerCanvas, readMask, type FineLayerDraft } from './fineLayerDocument.ts'
import type { FillFrame } from './layerFill.ts'
import { loadLayerImage, validateLayerDocument, type LayerDocument } from './layerDocument.ts'

type Source = { url: string; width: number; height: number }

export async function markedCutoutImage(source: Source, draft: FineLayerDraft) {
  if (!draft.maskUrl && !draft.box && !draft.points.length) return
  const { width, height } = source
  const canvas = await imageCanvas(source.url, width, height)
  const ctx = canvas.getContext('2d')!
  const thickness = Math.max(2, Math.round(Math.min(width, height) / 200))
  if (draft.maskUrl) {
    const mask = await readMask(draft.maskUrl, width, height)
    if (!mask.some(Boolean) && !draft.box && !draft.points.length) return
    const overlay = canvasPixels(canvas)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (!mask[i]) continue
        if (x >= thickness && x < width - thickness && y >= thickness && y < height - thickness &&
            mask[i - thickness] && mask[i + thickness] && mask[i - thickness * width] && mask[i + thickness * width]) continue
        overlay.data.set([255, 0, 0, 255], i * 4)
      }
    }
    ctx.putImageData(overlay, 0, 0)
  }
  ctx.lineWidth = thickness
  ctx.strokeStyle = '#ff0000'
  if (draft.box) ctx.strokeRect(draft.box.x, draft.box.y, draft.box.width, draft.box.height)
  const radius = thickness * 3
  for (const { x, y, label } of draft.points) {
    ctx.beginPath()
    if (label) {
      ctx.strokeStyle = '#ff0000'
      ctx.arc(x, y, radius, 0, 2 * Math.PI)
    } else {
      ctx.strokeStyle = '#0080ff'
      ctx.moveTo(x - radius, y - radius); ctx.lineTo(x + radius, y + radius)
      ctx.moveTo(x - radius, y + radius); ctx.lineTo(x + radius, y - radius)
    }
    ctx.stroke()
  }
  return canvas.toDataURL('image/png')
}

export async function cutoutDocument(imageUrl: string, source: Source, placement: 'original' | 'centered', name: string, frame?: FillFrame): Promise<LayerDocument> {
  const image = await loadLayerImage(imageUrl)
  const nativeWidth = image.naturalWidth, nativeHeight = image.naturalHeight
  const width = placement === 'original' ? source.width : nativeWidth
  const height = placement === 'original' ? source.height : nativeHeight
  const expectedAspect = frame ? frame.width / frame.height : width / height
  if (Math.abs(nativeWidth / nativeHeight / expectedAspect - 1) > 0.03) {
    throw new Error('提取结果与原图比例不一致，无法按原位置放置。可以改用居中提取。')
  }
  const canvas = layerCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  if (frame) {
    const scaleX = nativeWidth / frame.width, scaleY = nativeHeight / frame.height
    ctx.drawImage(image, frame.x * scaleX, frame.y * scaleY, frame.contentWidth * scaleX, frame.contentHeight * scaleY, 0, 0, width, height)
    imageUrl = canvas.toDataURL('image/png')
  } else ctx.drawImage(image, 0, 0, width, height)
  const pixels = canvasPixels(canvas).data
  let visible = false, transparent = false
  for (let i = 3; i < pixels.length && !(visible && transparent); i += 4) {
    visible ||= pixels[i] > 0
    transparent ||= pixels[i] < 255
  }
  if (!visible || !transparent) throw new Error('模型未返回有效的透明主体，请调整描述或选区后重新提取。')
  const doc: LayerDocument = { version: 1, width, height, nativeWidth, nativeHeight, layers: [{
    id: crypto.randomUUID(), name: name.trim() || '透明主体', visible: true, opacity: 1, imageUrl, x: 0, y: 0, width, height,
  }] }
  validateLayerDocument(doc)
  return doc
}
