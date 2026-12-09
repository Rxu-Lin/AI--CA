export type VideoResolutionTier = '480p' | '720p' | '768P' | '1080p' | '2K' | '4k'

export type ApiMartVideoModelOption = {
  id: string
  label: string
  resolutions: VideoResolutionTier[]
  defaultResolution: VideoResolutionTier
  minDuration: number
  maxDuration: number
  defaultDuration: number
  maxReferenceImages: number
  maxReferenceVideos: number
}

export const apiMartVideoModels: ApiMartVideoModelOption[] = [
  {
    id: 'seedance-2.5',
    label: 'Seedance 2.5',
    resolutions: ['480p', '720p', '1080p'],
    defaultResolution: '720p',
    minDuration: 4,
    maxDuration: 30,
    defaultDuration: 5,
    maxReferenceImages: 30,
    maxReferenceVideos: 10,
  },
  {
    id: 'seedance-2.0',
    label: 'Seedance 2.0',
    resolutions: ['480p', '720p', '1080p', '4k'],
    defaultResolution: '720p',
    minDuration: 4,
    maxDuration: 15,
    defaultDuration: 5,
    maxReferenceImages: 9,
    maxReferenceVideos: 3,
  },
  {
    id: 'MiniMax-H3',
    label: 'MiniMax H3',
    resolutions: ['768P', '2K'],
    defaultResolution: '2K',
    minDuration: 4,
    maxDuration: 15,
    defaultDuration: 5,
    maxReferenceImages: 9,
    maxReferenceVideos: 0,
  },
  {
    id: 'muse-video-ext',
    label: 'Muse Video',
    resolutions: ['720p'],
    defaultResolution: '720p',
    minDuration: 10,
    maxDuration: 10,
    defaultDuration: 10,
    maxReferenceImages: 9,
    maxReferenceVideos: 0,
  },
  {
    id: 'happywan-prime',
    label: 'HappyWan Prime',
    resolutions: ['480p', '720p', '1080p'],
    defaultResolution: '1080p',
    minDuration: 2,
    maxDuration: 45,
    defaultDuration: 5,
    maxReferenceImages: 50,
    maxReferenceVideos: 10,
  },
]

export const happyWanAspectRatios = [
  { size: 'auto', ratio: 'adaptive' },
  { size: '2016x864', ratio: '21:9' },
  { size: '1536x864', ratio: '16:9' },
  { size: '1344x1024', ratio: '4:3' },
  { size: '1024x1024', ratio: '1:1' },
  { size: '1024x1344', ratio: '3:4' },
  { size: '864x1536', ratio: '9:16' },
]

export function happyWanAspectRatio(value?: string) {
  return happyWanAspectRatios.find(({ size, ratio }) => value === size || value === ratio)
}

export function videoCanvasSize(modelId: string, size: string) {
  if (modelId === 'happywan-prime') return happyWanAspectRatio(size)?.size ?? 'auto'
  if (size === '2016x864' || (size === 'auto' && modelId !== 'muse-video-ext')) return '1536x864'
  return size
}
