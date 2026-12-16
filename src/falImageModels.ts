import { openAIModelIds } from './openAIImages.ts'

export const nanoDecompositionModel = 'google/nano-banana-3/layer-decomposition'
export const nanoBanana3Model = {
  id: 'google/nano-banana-3',
  label: 'Nano Banana 3',
  resolutions: ['1K', '2K', '4K'],
  ratios: ['1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4', '21:9', '5:4', '4:5', '4:1', '1:4', '8:1', '1:8'],
  defaultResolution: '2K',
  maxReferenceImages: 14,
} as const

export const apiMartNanoBanana3Model = {
  ...nanoBanana3Model,
  id: 'gemini-nano-banana-3',
  resolutions: [...nanoBanana3Model.resolutions, '8K'],
} as const

export function supportsTransparentPng(provider: string | undefined, model: string) {
  if (provider === 'openai') return openAIModelIds.some(id => id === model)
  if (provider !== 'fal' && provider !== 'apimart') return false
  return model === 'gpt-image-2.6-flare' || model === 'gpt-image-2.6-sunburst' ||
    model === (provider === 'fal' ? nanoBanana3Model.id : apiMartNanoBanana3Model.id)
}

export function imageModelForProvider(id: string, provider: string) {
  if (id === 'gpt-image-2.6') return 'gpt-image-2.6-flare'
  if (provider === 'fal' && id === apiMartNanoBanana3Model.id) return nanoBanana3Model.id
  if (provider === 'apimart' && id === nanoBanana3Model.id) return apiMartNanoBanana3Model.id
  return id
}

export function nearestFalAspectRatio(width: number, height: number, ratios: readonly string[]) {
  const distance = (option: string) => {
    const [w, h] = option.split(':').map(Number)
    return Math.abs(Math.log((width / height) / (w / h)))
  }
  return ratios.reduce((best, option) => distance(option) < distance(best) ? option : best)
}

// Keys are the canvas model IDs so switching providers can preserve the selected model.
const textEndpoints: Readonly<Record<string, string>> = {
  [nanoBanana3Model.id]: nanoBanana3Model.id,
  'gemini-3-pro-image-preview': 'fal-ai/nano-banana-pro',
  'gemini-3.1-flash-image-preview': 'fal-ai/nano-banana-2',
  'gemini-nano-banana-2.1': 'google/nano-banana-2.1',
  'gpt-image-2.5-flare': 'openai/gpt-image-2.5/flare/text-to-image',
  'gpt-image-2.5-sunburst': 'openai/gpt-image-2.5/sunburst/text-to-image',
  'gpt-image-2.6-sunburst': 'openai/gpt-image-2.6/sunburst/text-to-image',
  'gpt-image-2.6-flare': 'openai/gpt-image-2.6/flare/text-to-image',
  'seedream-5-5': 'bytedance/seedream/v5.5/text-to-image',
  'seedream-5-0-pro': 'bytedance/seedream/v5/pro/text-to-image',
  'seedream-5-0-lite': 'bytedance/seedream/v5/lite/text-to-image',
}

export function falImageEndpoint(model: string, edit = false) {
  if (!Object.hasOwn(textEndpoints, model)) return undefined
  const endpoint = textEndpoints[model]
  return edit ? endpoint.replace(/\/text-to-image$/, '') + '/edit' : endpoint
}

export function falImageReferenceLimit(model: string) {
  if (!falImageEndpoint(model)) return 0
  if (model === nanoBanana3Model.id) return nanoBanana3Model.maxReferenceImages
  if (model.startsWith('gpt-')) return 16
  return model.startsWith('seedream-') ? 10 : 14
}
