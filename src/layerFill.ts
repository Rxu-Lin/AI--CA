import { nanoBanana3Model } from './falImageModels.ts'

export type SplitProvider = keyof typeof splitLayerLimits
export type FillProvider = SplitProvider | 'openai'
// Counts include the background plate.
export const splitLayerLimits = {
  apimart: { min: 2, max: 7 },
  fal: { min: 3, max: 6 },
} as const
export type FillSelection = { provider: FillProvider; model: string }
export type ApiMartAccess = { endpoint: string; apiKey: string }
export type LayerFillOptions = {
  initial: FillSelection
  services: { value: FillProvider; label: string; ready: boolean; models: { id: string; label: string }[] }[]
  apiMart: ApiMartAccess
  ratioFor: (width: number, height: number) => string
}

// Pixel coordinates of the original within the prepared reference, also used when resuming a saved job.
export type FillFrame = { width: number; height: number; x: number; y: number; contentWidth: number; contentHeight: number }

export function usesNativeFillMask(provider: FillProvider, model: string) {
  if (provider === 'openai') return true
  if (provider === 'fal') return model === nanoBanana3Model.id || model.startsWith('gpt-image-')
  return /^gpt-image-2\.6-(flare|sunburst)$/.test(model)
}

export function fillInstruction(kind: 'background' | 'layer', prompt: string, maskReference: boolean) {
  const task = kind === 'background'
    ? 'Remove the selected foreground objects and reconstruct the occluded background. Continue the surrounding perspective, lighting, textures and shadows.'
    : 'Repair the selected part of the isolated layer. Match the existing structure, perspective, material and lighting. Keep transparency outside the object.'
  const mask = maskReference ? ' Image 1 is the source. Image 2 is a selection guide: edit white areas, preserve black areas. Omit the guide from the output.' : ''
  return [task + mask + ' Preserve the exact framing, alignment and all unselected pixels.', prompt.trim().slice(0, 2000)].filter(Boolean).join('\n')
}

export function fillFrame(width: number, height: number, ratio: string): FillFrame {
  const [w, h] = ratio.split(':').map(Number)
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error('补全画面比例无效。')
  const units = Math.min(Math.ceil(Math.max(width / w, height / h)), Math.floor(4096 / Math.max(w, h)))
  const frameWidth = w * units, frameHeight = h * units
  const scale = Math.min(1, frameWidth / width, frameHeight / height)
  const contentWidth = Math.max(1, Math.round(width * scale)), contentHeight = Math.max(1, Math.round(height * scale))
  return { width: frameWidth, height: frameHeight, contentWidth, contentHeight,
    x: Math.floor((frameWidth - contentWidth) / 2), y: Math.floor((frameHeight - contentHeight) / 2) }
}
