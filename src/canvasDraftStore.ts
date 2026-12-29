/** Per-tab canvas drafts. The ZIP archive remains independent of this browser store. */
export type CanvasDraftMeta = {
  draftId: string
  projectName: string
  nodeCount: number
  updatedAt: number
}

type DraftProject = { projectName: string; nodes: readonly unknown[] }
type PackedDraft = { json: string; media: string[]; assets: string[]; scenes: string[] }
const dbName = 'juc-canvas-drafts'
const stores = ['catalog', 'drafts', 'media']

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!globalThis.indexedDB) throw new Error('INDEXED_DB_UNAVAILABLE')
    const open = indexedDB.open(dbName, 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('catalog', { keyPath: 'draftId' })
      open.result.createObjectStore('media')
      const drafts = open.result.createObjectStore('drafts')
      for (const field of ['media', 'assets', 'scenes']) drafts.createIndex(field, field, { multiEntry: true })
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
}

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function transaction<T>(mode: IDBTransactionMode, run: (tx: IDBTransaction) => Promise<T>) {
  const db = await openDatabase()
  try {
    const tx = db.transaction(stores, mode)
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('草稿事务已中止。'))
    })
    try {
      const result = await run(tx)
      await committed
      return result
    } catch (error) {
      try { tx.abort() } catch { /* Already rolled back. */ }
      await committed.catch(() => {})
      throw error
    }
  } finally { db.close() }
}

// Preserve ordinary mention tokens and job IDs while filtering accidentally included settings.
const secretField = /(?:api[-_]?key|authorization|password|client[-_]?secret|(?:access|refresh|auth|bearer)[-_]?token|(?:fal|mart|openai)key)$/i
const cacheUrl = /^(?:https?:\/\/[^/]+)?\/api\/projects\/assets\//i
function assetKey(value: string) {
  const path = value.replace(cacheUrl, '').split(/[?#]/, 1)[0]
  try { return decodeURIComponent(path).toLowerCase() } catch { return path.toLowerCase() }
}

// Store each data URL once, even when repeated across node outputs, history and nested layers.
// A leading NUL marks the media slot. Double it in user strings so every string round-trips.
const marker = '\u0000'
function pack(project: DraftProject) {
  const slots = new Map<string, number>()
  const assets = new Set<string>(), scenes = new Set<string>()
  const json = JSON.stringify(project, (key, value) => {
    if (secretField.test(key)) return undefined
    if (typeof value !== 'string') return value
    if (/^data:/i.test(value)) {
      if (!slots.has(value)) slots.set(value, slots.size)
      return marker + slots.get(value)
    }
    if (cacheUrl.test(value)) assets.add(assetKey(value))
    if (key === 'model3DSceneId' || key === 'sceneId') scenes.add(value)
    return value.startsWith(marker) ? marker + value : value
  })
  return { json, urls: [...slots.keys()], assets: [...assets], scenes: [...scenes] }
}

// Hash outside the transaction. Bound the size of temporary buffers for large reference videos.
async function mediaId(url: string) {
  const hex = (bytes: Uint8Array) => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  if (!crypto.subtle) return 'local-' + hex(crypto.getRandomValues(new Uint8Array(16)))
  const encoder = new TextEncoder()
  const digest = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
  const chunk = 4 * 1024 * 1024
  if (url.length <= chunk) return digest(url)
  const hashes = []
  for (let offset = 0; offset < url.length; offset += chunk) {
    hashes.push(await digest(url.slice(offset, offset + chunk)))
  }
  return digest(hashes.join(''))
}

// A slow hash must never commit after a newer save or resurrect a deleted draft.
let writes = Promise.resolve()
function enqueue<T>(run: () => Promise<T>) {
  const result = writes.then(run)
  writes = result.then(() => {}, () => {})
  return result
}

// Only keep the latest snapshot's map. Unchanged media stays out of the hashing and write paths.
let recentMedia = new Map<string, string>()

async function replaceDraft(tx: IDBTransaction, draftId: string, draft?: PackedDraft, urls: string[] = []) {
  const drafts = tx.objectStore('drafts'), media = tx.objectStore('media')
  const previous: PackedDraft | undefined = await request(drafts.get(draftId))
  if (draft) {
    await Promise.all(draft.media.map(async (id, index) => {
      if (await request(media.getKey(id)) === undefined) await request(media.add(new Blob([urls[index]]), id))
    }))
    await request(drafts.put(draft, draftId))
  } else {
    await request(drafts.delete(draftId))
  }
  const kept = new Set(draft?.media)
  // The index already reflects this replacement, including references owned by other tabs.
  await Promise.all((previous?.media ?? []).filter(id => !kept.has(id)).map(async id => {
    if (!await request(drafts.index('media').count(id))) await request(media.delete(id))
  }))
}

export async function saveCanvasDraft<T extends DraftProject>(draftId: string, project: T): Promise<CanvasDraftMeta> {
  const { urls, ...document } = pack(project)
  const meta = { draftId, projectName: project.projectName, nodeCount: project.nodes.length, updatedAt: Date.now() }
  return enqueue(async () => {
    const ids = new Map<string, string>()
    for (const url of urls) ids.set(url, recentMedia.get(url) ?? await mediaId(url))
    await transaction('readwrite', async tx => {
      await replaceDraft(tx, draftId, { ...document, media: [...ids.values()] }, urls)
      await request(tx.objectStore('catalog').put(meta))
    })
    recentMedia = ids
    return meta
  })
}

export function deleteCanvasDraft(draftId: string): Promise<void> {
  return enqueue(async () => {
    await transaction('readwrite', async tx => {
      await replaceDraft(tx, draftId)
      await request(tx.objectStore('catalog').delete(draftId))
    })
    recentMedia.clear()
  })
}

export async function listCanvasDrafts(): Promise<CanvasDraftMeta[]> {
  await writes
  const entries = await transaction('readonly', tx => request(tx.objectStore('catalog').getAll()))
  return entries.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function readCanvasDraft<T>(draftId: string): Promise<T | undefined> {
  await writes
  const item = await transaction('readonly', async tx => {
    const draft: PackedDraft | undefined = await request(tx.objectStore('drafts').get(draftId))
    if (!draft) return
    const blobs = await Promise.all(draft.media.map(id => request<Blob>(tx.objectStore('media').get(id))))
    return { draft, blobs }
  })
  if (!item) return
  const { draft, blobs } = item
  if (blobs.some(blob => !blob)) throw new Error('草稿中的素材不完整，请改用项目包恢复。')
  const urls = await Promise.all(blobs.map(blob => blob.text()))
  const project = JSON.parse(draft.json, (_, value) => {
    if (typeof value !== 'string' || !value.startsWith(marker)) return value
    return value[1] === marker ? value.slice(1) : urls[Number(value.slice(1))]
  })
  recentMedia = new Map(urls.map((url, index) => [url, draft.media[index]]))
  return project
}

async function referencedByDraft(index: 'assets' | 'scenes', key: string, exceptDraftId?: string) {
  await writes
  const ids = await transaction('readonly', tx => request(tx.objectStore('drafts').index(index).getAllKeys(key)))
  return ids.some(id => id !== exceptDraftId)
}

export function isDraftAssetInUse(asset: string, exceptDraftId?: string) {
  return referencedByDraft('assets', assetKey(asset), exceptDraftId)
}

export function isDraftSceneInUse(sceneId: string, exceptDraftId?: string) {
  return referencedByDraft('scenes', sceneId, exceptDraftId)
}
