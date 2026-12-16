// Official Image API IDs. Keep the default first, independently of the other providers.
export const openAIModelIds = [
  'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst',
  'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst',
] as const
export const openAIReferenceLimit = 16
export const openAIResolutions = ['1K', '2K', '4K'] as const

export type OpenAIImageInput = {
  model: string
  prompt: string
  size: string
  imageSize: string
  referenceImageUrls: string[]
  maskUrl?: string
  background?: 'transparent' | 'opaque'
  workSize?: { width: number; height: number }
}
