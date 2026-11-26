import { useLayoutEffect, useRef } from 'react'

/** Return only media managed by this canvas. Signed remote URLs and data URLs have no local cache file. */
export function collectResultAssets(values: unknown, origin: string) {
  const assets = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      if (value.startsWith(`blob:${origin}/`)) assets.add(value)
      if (!value.startsWith('/api/projects/assets/') && !value.startsWith(`${origin}/api/projects/assets/`)) return
      try {
        const pathname = new URL(value, origin).pathname.split('/').map(part => encodeURIComponent(decodeURIComponent(part))).join('/')
        if (pathname.startsWith('/api/projects/assets/') && /\.(?:png|jpe?g|webp|gif|bmp|avif|svg|tiff?|mp4|mov|webm|m4v)$/i.test(pathname)) {
          assets.add(pathname)
        }
      } catch { /* A malformed legacy URL cannot identify a cache file. */ }
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(visit)
    }
  }
  visit(values)
  return assets
}

async function deleteResultAsset(asset: string) {
  if (asset.startsWith('blob:')) {
    URL.revokeObjectURL(asset)
    return
  }
  const response = await fetch(asset, { method: 'DELETE' })
  if (!response.ok) throw new Error(`清理缓存文件失败（${response.status}）`)
}

/** A pasted node in another open tab can refer to the very same local file. */
export function useResultAssetCleanup(nodes: readonly { data: object }[], history: readonly object[], clipboard: object | null) {
  const owners = useRef(new Map<string, { release: () => void; done: Promise<void> }>())
  const cached = useRef(new WeakMap<object, Set<string>>())
  useLayoutEffect(() => {
    if (!navigator.locks) return
    const used = new Set<string>()
    const include = (data: object) => {
      let assets = cached.current.get(data)
      if (!assets) {
        assets = collectResultAssets(data, location.origin)
        cached.current.set(data, assets)
      }
      for (const asset of assets) used.add(asset.toLowerCase())
    }
    nodes.forEach(node => include(node.data))
    history.forEach(include)
    if (clipboard) include(clipboard)
    for (const [asset, owner] of owners.current) {
      if (used.has(asset)) continue
      owners.current.delete(asset)
      owner.release()
    }
    for (const asset of used) {
      if (owners.current.has(asset)) continue
      let release!: () => void
      const lifetime = new Promise<void>(resolve => { release = resolve })
      const done = navigator.locks.request('canvas-media:' + asset, { mode: 'shared' }, () => lifetime)
      owners.current.set(asset, { release, done })
    }
  }, [nodes, history, clipboard])
  useLayoutEffect(() => {
    const held = owners.current
    return () => {
      for (const owner of held.values()) owner.release()
      held.clear()
    }
  }, [])

  return async (asset: string) => {
    if (!navigator.locks) return deleteResultAsset(asset)
    const key = asset.toLowerCase()
    const owner = owners.current.get(key)
    if (owner) {
      owners.current.delete(key)
      owner.release()
      await owner.done
    }
    await navigator.locks.request('canvas-media:' + key, { ifAvailable: true }, async lock => {
      if (lock) await deleteResultAsset(asset)
    })
  }
}
