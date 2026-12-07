export async function imageAsDataUrl(imageUrl: string, signal?: AbortSignal) {
  if (imageUrl.startsWith('data:image/')) return imageUrl
  const response = await fetch('/api/images/to-data-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageUrl }),
    signal,
  })
  const payload = (await response.json().catch(() => null)) as { dataUrl?: string; error?: string } | null
  if (!response.ok || !payload?.dataUrl) throw new Error(payload?.error || '无法读取图像')
  return payload.dataUrl
}

export function isLocalCanvas() {
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
}

type ImageFile = { blob: Blob; extension: string }

const imageExtensions: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp',
}

async function previewAsPng(image: HTMLImageElement): Promise<ImageFile> {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法读取图片像素。')
  context.drawImage(image, 0, 0)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('无法保存图片像素。')), 'image/png')
  })
  return { blob, extension: 'png' }
}

/** Keep the original bytes whenever the source provides an identifiable image format. */
async function readImageFile(source: URL): Promise<ImageFile> {
  const remote = /^https?:$/.test(source.protocol) && source.origin !== window.location.origin
  const response = remote ? await fetch('/api/media/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaUrl: source.href }),
  }) : await fetch(source)
  if (!response.ok) {
    if (response.status === 404 || response.status === 410) throw new Error('原图文件已失效或不存在。')
    throw new Error(`读取原图失败（HTTP ${response.status}）。`)
  }

  const blob = await response.blob()
  const type = blob.type.split(';')[0]
  if (!blob.size || (type && !type.startsWith('image/') && type !== 'application/octet-stream')) {
    throw new Error('下载地址没有返回有效图片。')
  }

  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => { throw new Error('图片文件不完整或无法解码。') })
    const extension = imageExtensions[type]
    return extension ? { blob, extension } : await previewAsPng(image)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function readCanvasImageFile(imageUrl: string, preview?: HTMLImageElement | null): Promise<ImageFile> {
  const source = new URL(imageUrl, document.baseURI)
  if (!['http:', 'https:', 'data:', 'blob:'].includes(source.protocol)) throw new Error('图片地址无效。')
  try {
    return await readImageFile(source)
  } catch (error) {
    // A loaded node can still hold all the original pixels after its server cache is gone.
    if (preview?.currentSrc === source.href && preview.complete && preview.naturalWidth && preview.naturalHeight) {
      try { return await previewAsPng(preview) } catch { /* Cross-origin previews can disallow pixel access. */ }
    }
    const detail = error instanceof Error && !(error instanceof TypeError) ? error.message : '无法连接图片服务。'
    throw new Error(`${detail} 如有包含原图的项目 ZIP，可重新导入后下载。`)
  }
}
