import { loadLayerImage, validateLayerDocument, type LayerDocument, type RasterLayer } from './layerDocument.ts'
import { layerFrame, identityTransform } from './layerLayout.ts'
import { fillFrame, usesNativeFillMask, type FillFrame, type FillProvider, type FillSelection } from './layerFill.ts'
import { nanoBanana3Model, nearestFalAspectRatio } from './falImageModels.ts'

export type MaskPoint = { x: number; y: number; label: 0 | 1 }
export type MaskBox = { x: number; y: number; width: number; height: number }
export type FineElement = { id: string; name: string; imageUrl: string; maskUrl: string }
export type FineTask = {
  requestId?: string
  provider?: FillProvider
  model: string
  frame?: FillFrame
  kind: 'segment' | 'background' | 'layer' | 'cutout'
  cutoutPlacement?: 'original' | 'centered'
  imageUrl: string
  maskUrl?: string
  resultImageUrl?: string
  document?: LayerDocument
  targetLayerId?: string
}
export type FineLayerDraft = {
  cutoutPlacement?: 'original' | 'centered'
  version: 1
  targetLayerId?: string
  name: string
  prompt: string
  fillPrompt: string
  provider?: FillProvider
  model: string
  points: MaskPoint[]
  box?: MaskBox
  maskUrl?: string
  elements: FineElement[]
  pending?: FineTask
  resultDocument?: LayerDocument
}

// Generated images can have several independent selections and paid jobs.
// References and editable PSD results still own a single draft.
export type FineLayerDraftStore = FineLayerDraft | { version: 2; byVersion: Record<number, FineLayerDraft> }

export function fineDraftForVersion(store?: FineLayerDraftStore, version?: number) {
  return store?.version === 2 ? (version ? store.byVersion[version] : undefined) : store
}

export function withFineDraft(store: FineLayerDraftStore | undefined, version?: number, draft?: FineLayerDraft): FineLayerDraftStore | undefined {
  if (!version) return draft
  const byVersion = store?.version === 2 ? { ...store.byVersion } : {}
  if (draft) byVersion[version] = draft
  else delete byVersion[version]
  return Object.keys(byVersion).length ? { version: 2, byVersion } : undefined
}

export function withoutFineDraftVersion(store: Extract<FineLayerDraftStore, { version: 2 }>, version: number): FineLayerDraftStore | undefined {
  const byVersion: Record<number, FineLayerDraft> = {}
  for (const [key, draft] of Object.entries(store.byVersion)) {
    const number = Number(key)
    if (number !== version) byVersion[number > version ? number - 1 : number] = draft
  }
  return Object.keys(byVersion).length ? { version: 2, byVersion } : undefined
}

export function emptyFineDraft(targetLayerId?: string, fill: FillSelection = { provider: 'fal', model: 'gpt-image-2.5-flare' }): FineLayerDraft {
  return { version: 1, targetLayerId, name: '主体', prompt: '', fillPrompt: '', ...fill, points: [], elements: [] }
}
export function layerCanvas(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 16_777_216) throw new Error('原图最多支持 1600 万像素。')
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  return canvas
}
export async function imageCanvas(url: string, width: number, height: number, mask = false) {
  const canvas = layerCanvas(width, height)
  const image = await loadLayerImage(url)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = !mask
  ctx.drawImage(image, 0, 0, width, height)
  return canvas
}
export function canvasPixels(canvas: HTMLCanvasElement) { return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height) }
export function hasTransparentPixels(canvas: HTMLCanvasElement) {
  const pixels = canvasPixels(canvas).data
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true
  return false
}

// Masks are opaque black/white PNGs. Binarization makes complementary cutouts
// recompose to the exact source pixels, avoiding double-alpha edge darkening.
export async function readMask(url: string, width: number, height: number) {
  const pixels = canvasPixels(await imageCanvas(url, width, height, true)).data
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = (pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]) * pixels[i * 4 + 3] >= 128 * 3 * 255 ? 255 : 0
  return mask
}
export function maskCanvas(mask: Uint8Array, width: number, height: number) {
  const canvas = layerCanvas(width, height), ctx = canvas.getContext('2d')!, pixels = ctx.createImageData(width, height)
  for (let i = 0; i < mask.length; i++) {
    pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = mask[i]
    pixels.data[i * 4 + 3] = 255
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}
export async function prepareFillInputs(source: { url: string; width: number; height: number }, mask: Uint8Array, choice: FillSelection, ratio: string) {
  const { width, height } = source
  const binary = maskCanvas(mask, width, height)
  let imageUrl = source.url, maskImage = binary
  const native = usesNativeFillMask(choice.provider, choice.model)
  const autoSize = choice.provider === 'fal' && native && choice.model !== nanoBanana3Model.id
  if (choice.provider === 'openai') {
    // Preserve arbitrary source proportions. Add padding only outside the Image API's 3:1 limit.
    const scale = Math.min(1, 3840 / Math.max(width, height))
    const w = Math.round(width * scale), h = Math.round(height * scale)
    ratio = Math.max(w, Math.ceil(h / 3)) + ':' + Math.max(h, Math.ceil(w / 3))
  }
  const frame = autoSize ? undefined : fillFrame(width, height, ratio)
  if (frame && (frame.width !== width || frame.height !== height)) {
    const photo = layerCanvas(frame.width, frame.height)
    const ctx = photo.getContext('2d')!
    ctx.drawImage(await loadLayerImage(imageUrl), frame.x, frame.y, frame.contentWidth, frame.contentHeight)
    imageUrl = photo.toDataURL('image/png')
    maskImage = layerCanvas(frame.width, frame.height)
    const maskCtx = maskImage.getContext('2d')!
    maskCtx.fillStyle = '#000'; maskCtx.fillRect(0, 0, frame.width, frame.height)
    maskCtx.imageSmoothingEnabled = false
    maskCtx.drawImage(binary, frame.x, frame.y, frame.contentWidth, frame.contentHeight)
  }
  const originalMaskUrl = binary.toDataURL('image/png')
  if (native && choice.provider !== 'fal') {
    const ctx = maskImage.getContext('2d')!, pixels = canvasPixels(maskImage)
    for (let i = 0; i < pixels.data.length; i += 4) pixels.data[i + 3] = 255 - pixels.data[i]
    ctx.putImageData(pixels, 0, 0)
  }
  return { imageUrl, maskUrl: maskImage.toDataURL('image/png'), originalMaskUrl, size: autoSize ? 'auto' : ratio, frame }
}

export async function unionElementMasks(elements: FineElement[], width: number, height: number) {
  const union = new Uint8Array(width * height)
  for (const element of elements) {
    const mask = await readMask(element.maskUrl, width, height)
    for (let i = 0; i < union.length; i++) if (mask[i]) union[i] = 255
  }
  return union
}
export async function extractFineElement(sourceUrl: string, maskUrl: string, width: number, height: number, elements: FineElement[], name: string): Promise<FineElement> {
  if (elements.length >= 8) throw new Error('一次最多提取 8 个元素。')
  const mask = await readMask(maskUrl, width, height), used = await unionElementMasks(elements, width, height)
  let count = 0
  for (let i = 0; i < mask.length; i++) { if (used[i]) mask[i] = 0; if (mask[i]) count++ }
  if (!count) throw new Error('选区为空或已提取，请选择新的区域。')
  const canvas = await imageCanvas(sourceUrl, width, height), ctx = canvas.getContext('2d')!, pixels = canvasPixels(canvas)
  for (let i = 0; i < mask.length; i++) if (!mask[i]) pixels.data[i * 4 + 3] = 0
  ctx.putImageData(pixels, 0, 0)
  return { id: crypto.randomUUID(), name: name.trim().slice(0, 80) || `元素 ${elements.length + 1}`, imageUrl: canvas.toDataURL('image/png'), maskUrl: maskCanvas(mask, width, height).toDataURL('image/png') }
}
async function generatedCanvas(url: string, width: number, height: number, frame?: FillFrame) {
  const image = await loadLayerImage(url)
  const aspect = frame ? frame.width / frame.height : width / height
  if (Math.abs((image.naturalWidth / image.naturalHeight) / aspect - 1) > 0.05) throw new Error('模型输出比例与原图不同，未拉伸或覆盖原图。请重新补全。')
  const canvas = layerCanvas(width, height), ctx = canvas.getContext('2d')!
  if (frame) {
    const sx = image.naturalWidth / frame.width, sy = image.naturalHeight / frame.height
    ctx.drawImage(image, frame.x * sx, frame.y * sy, frame.contentWidth * sx, frame.contentHeight * sy, 0, 0, width, height)
  } else ctx.drawImage(image, 0, 0, width, height)
  return canvas
}
// Convert the binary selection to the provider's mask. Keep the feathered alpha for the final composite.
export async function editMaskedElement(sourceUrl: string, selectionUrl: string,
  generate: (imageUrl: string, maskUrl: string, ratio: string, transparent: boolean) => Promise<string>,
  choice: FillSelection = { provider: 'fal', model: nanoBanana3Model.id }) {
  const [sourceImage, selection] = await Promise.all([loadLayerImage(sourceUrl), loadLayerImage(selectionUrl)])
  const width = sourceImage.naturalWidth, height = sourceImage.naturalHeight
  const canvas = layerCanvas(width, height), ctx = canvas.getContext('2d')!
  // Large originals are annotated on a downscaled preview. Project its mask to the original coordinate space.
  ctx.drawImage(selection, 0, 0, width, height)
  const alpha = canvasPixels(canvas).data
  const binary = new Uint8Array(width * height)
  for (let i = 0; i < binary.length; i++) if (alpha[i * 4 + 3]) binary[i] = 255
  if (!binary.some(Boolean)) throw new Error('局部选区为空，请重新标记。')
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(sourceImage, 0, 0)
  const input = await prepareFillInputs({ url: canvas.toDataURL('image/png'), width, height }, binary,
    choice, nearestFalAspectRatio(width, height, nanoBanana3Model.ratios))
  const resultUrl = await generate(input.imageUrl, input.maskUrl, input.size, hasTransparentPixels(canvas))
  const patch = await generatedCanvas(resultUrl, width, height, input.frame)
  const patchCtx = patch.getContext('2d')!
  patchCtx.globalCompositeOperation = 'destination-in'
  patchCtx.drawImage(selection, 0, 0, width, height)
  // Sum complementary premultiplied pixels. Transparent edits can erase source pixels, including at feathered edges.
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(selection, 0, 0, width, height)
  ctx.globalCompositeOperation = 'lighter'
  ctx.drawImage(patch, 0, 0)
  return canvas.toDataURL('image/png')
}

export async function createFineDocument(sourceUrl: string, elements: FineElement[], width: number, height: number, filledUrl?: string, frame?: FillFrame): Promise<LayerDocument> {
  if (!elements.length) throw new Error('请先提取至少一个元素。')
  const mask = await unionElementMasks(elements, width, height)
  const background = await imageCanvas(sourceUrl, width, height), bgCtx = background.getContext('2d')!, bgPixels = canvasPixels(background)
  for (let i = 0; i < mask.length; i++) if (mask[i]) bgPixels.data[i * 4 + 3] = 0
  bgCtx.putImageData(bgPixels, 0, 0)
  const asLayer = (name: string, imageUrl: string, id: string = crypto.randomUUID()): RasterLayer => ({ id, name, imageUrl, visible: true, opacity: 1, x: 0, y: 0, width, height })
  const layers: RasterLayer[] = []
  if (filledUrl) {
    const patch = await generatedCanvas(filledUrl, width, height, frame), ctx = patch.getContext('2d')!, pixels = canvasPixels(patch)
    for (let i = 0; i < mask.length; i++) if (!mask[i]) pixels.data[i * 4 + 3] = 0
    ctx.putImageData(pixels, 0, 0)
    layers.push(asLayer('背景补全', patch.toDataURL('image/png')))
  }
  layers.push(asLayer('背景 · 原图像素', background.toDataURL('image/png')))
  for (const element of elements) layers.push(asLayer(element.name, element.imageUrl, element.id))
  const doc: LayerDocument = { version: 1, method: 'precision', width, height, nativeWidth: width, nativeHeight: height, layers }
  validateLayerDocument(doc)
  return doc
}
export async function rasterLayerCanvas(doc: LayerDocument, layerId: string) {
  validateLayerDocument(doc)
  const layer = doc.layers.find(item => item.id === layerId)
  if (!layer) throw new Error('图层已不存在。')
  const canvas = layerCanvas(doc.width, doc.height)
  const frame = layerFrame(layer)
  canvas.getContext('2d')!.drawImage(await loadLayerImage(layer.imageUrl), frame.x, frame.y, frame.width, frame.height)
  return canvas
}
export async function patchRasterLayer(doc: LayerDocument, layerId: string, maskUrl: string, generatedUrl: string, frame?: FillFrame): Promise<LayerDocument> {
  const canvas = await rasterLayerCanvas(doc, layerId), ctx = canvas.getContext('2d')!, pixels = canvasPixels(canvas)
  const generated = canvasPixels(await generatedCanvas(generatedUrl, doc.width, doc.height, frame)).data
  const mask = await readMask(maskUrl, doc.width, doc.height)
  if (!mask.some(Boolean)) throw new Error('补全选区为空。')
  // Copy only selected pixels, regardless of what the model changed elsewhere.
  for (let i = 0; i < mask.length; i++) if (mask[i]) for (let c = 0; c < 4; c++) pixels.data[i * 4 + c] = generated[i * 4 + c]
  ctx.putImageData(pixels, 0, 0)
  return { ...doc, fillUndo: { ...doc.layers.find(layer => layer.id === layerId)! }, layers: doc.layers.map(layer => layer.id === layerId ? { ...layer, imageUrl: canvas.toDataURL('image/png'), transform: undefined, x: 0, y: 0, width: doc.width, height: doc.height } : layer) }
}
export function undoLayerFill(doc: LayerDocument): LayerDocument {
  const previous = doc.fillUndo
  if (!previous) return doc
  return { ...doc, fillUndo: undefined, layers: doc.layers.map(layer => {
    if (layer.id !== previous.id) return layer
    const before = previous.transform ?? identityTransform
    const after = layer.transform
    const transform = after ? { scale: before.scale * after.scale, x: before.x * after.scale + after.x, y: before.y * after.scale + after.y } : previous.transform
    return { ...layer, imageUrl: previous.imageUrl, x: previous.x, y: previous.y, width: previous.width, height: previous.height, transform }
  }) }
}

// Used by project packaging; no task credentials are stored in drafts.
export async function mapFineDraftImages(draft: FineLayerDraftStore, map: (url: string) => Promise<string>): Promise<FineLayerDraftStore> {
  if (draft.version === 2) {
    const byVersion: Record<number, FineLayerDraft> = {}
    for (const [key, item] of Object.entries(draft.byVersion)) byVersion[Number(key)] = await mapSingleDraftImages(item, map)
    return { version: 2, byVersion }
  }
  return mapSingleDraftImages(draft, map)
}

async function mapSingleDraftImages(draft: FineLayerDraft, map: (url: string) => Promise<string>): Promise<FineLayerDraft> {
  const mapDoc = async (doc?: LayerDocument) => doc ? { ...doc, layers: await Promise.all(doc.layers.map(async layer => ({ ...layer, imageUrl: await map(layer.imageUrl) }))), fillUndo: doc.fillUndo ? { ...doc.fillUndo, imageUrl: await map(doc.fillUndo.imageUrl) } : undefined } : undefined
  return {
    ...draft, maskUrl: draft.maskUrl ? await map(draft.maskUrl) : undefined,
    elements: await Promise.all(draft.elements.map(async element => ({ ...element, imageUrl: await map(element.imageUrl), maskUrl: await map(element.maskUrl) }))),
    pending: draft.pending ? { ...draft.pending, imageUrl: await map(draft.pending.imageUrl), maskUrl: draft.pending.maskUrl ? await map(draft.pending.maskUrl) : undefined, resultImageUrl: draft.pending.resultImageUrl ? await map(draft.pending.resultImageUrl) : undefined, document: await mapDoc(draft.pending.document) } : undefined,
    resultDocument: await mapDoc(draft.resultDocument),
  }
}
