import { realpath, unlink } from 'node:fs/promises'
import path from 'node:path'

/** Only unlink a regular media path within its own extracted project or runtime cache. */
export async function deleteProjectMedia(cacheRoot: string, assetPath: string) {
  const [sessionId, ...parts] = assetPath.replace(/^\//, '').split('?')[0].split('/').map(decodeURIComponent)
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sessionId)
    || !parts.length || parts.some(part => !part || part === '.' || part === '..' || /[\\/:\p{Cc}]/u.test(part))
    || !/\.(?:png|jpe?g|webp|gif|bmp|avif|svg|tiff?|mp4|mov|webm|m4v)$/i.test(parts.at(-1)!)) {
    throw new Error('项目素材路径无效。')
  }
  try {
    const root = await realpath(cacheRoot)
    const file = path.join(root, sessionId, ...parts)
    const actual = await realpath(file)
    if (path.relative(file, actual) !== '') throw new Error('素材路径指向了其他文件。')
    await unlink(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
