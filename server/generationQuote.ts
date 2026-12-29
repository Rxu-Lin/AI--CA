type Spec = { model: string; resolution: string; duration?: number; size?: string }
type ImageModel = { resolutions: readonly string[]; defaultQuality?: string; midjourneyVersion?: string }
type VideoModel = { id: string; resolutions: readonly string[]; minDuration: number; maxDuration: number }
type Fetcher = (url: string, init: RequestInit) => Promise<Response>

// Account-specific quotation only. Never proxy a client-supplied host or a generation payload.
export async function quoteGeneration(input: Spec, authorization: string, images: Record<string, ImageModel>,
  videos: readonly VideoModel[], fetchUpstream: Fetcher) {
  if (!/^Bearer \S+$/i.test(authorization)) throw new Error('NO_KEY')
  const { model, resolution, duration, size } = input
  const image = Object.hasOwn(images, model) ? images[model] : undefined
  const video = videos.find(v => v.id === model)
  if (typeof model !== 'string' || typeof resolution !== 'string' ||
    !(video ?? image)?.resolutions.includes(resolution) || image?.midjourneyVersion) throw new Error('SPEC')
  const url = new URL('https://api.apimart.ai/v1/pricing/model')
  url.searchParams.set('model', model)
  url.searchParams.set('resolution', resolution.toUpperCase())
  if (video) {
    if (duration === undefined || !Number.isInteger(duration) || duration < video.minDuration || duration > video.maxDuration) throw new Error('SPEC')
    url.searchParams.set('duration', String(duration))
  } else if (image) {
    if (size && /^\d{1,5}:\d{1,5}$/.test(size)) url.searchParams.set('size', size)
    if (image.defaultQuality) url.searchParams.set('quality', image.defaultQuality)
    url.searchParams.set('n', '1')
  }
  const response = await fetchUpstream(url.href, {
    method: 'GET', headers: { Authorization: authorization }, redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error([401, 403].includes(response.status) ? 'NO_KEY' : 'UNAVAILABLE')
  const result = await response.json() as {
    currency?: string; model?: string; canonical_model?: string; unit?: string; quantity?: number; total_usd?: number
    spec?: { resolution?: string; duration?: number }
  }
  if (result?.currency !== 'USD' || (result.model && result.model !== model && result.canonical_model !== model) ||
      (result.spec?.resolution && String(result.spec.resolution).toUpperCase() !== resolution.toUpperCase()) ||
      (video && result.spec?.duration != null && Number(result.spec.duration) !== duration)) throw new Error('MISMATCH')
  if (result.unit === 'per_million_tokens') return { variable: true }
  if (!result.unit || !['per_image','per_call','per_second'].includes(result.unit) ||
      (result.unit === 'per_second' && (!video || (result.quantity != null && Number(result.quantity) !== duration))) ||
      typeof result.total_usd !== 'number' || !Number.isFinite(result.total_usd) || result.total_usd < 0) throw new Error('NO_TOTAL')
  return { usd: result.total_usd }
}
