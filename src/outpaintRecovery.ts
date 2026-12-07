import type { OutpaintJob, OutpaintSettings, OutpaintInsets, PixelSize } from './outpaint.ts'

/** Only accepted outpaint jobs are kept here. Credentials belong to the API settings. */
export type PendingOutpaint = {
  job: OutpaintJob
  nodeId: string
  ownerId?: string
  source: PixelSize
  sourceUrl: string
  sourceName?: string
  lastImageUrl?: string
  lastVersion?: { model: string; prompt: string; size: string; createdAt: string }
  committedInsets?: OutpaintInsets
  settings: OutpaintSettings
  createdAt: string
}
const storeName = 'pending'
async function transaction<T>(mode: IDBTransactionMode, start: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('canvas-outpaint-jobs', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(storeName)
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode), request = start(tx.objectStore(storeName))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error || request.error)
      tx.onerror = () => reject(tx.error)
    })
  } finally { db.close() }
}
const key = (job: OutpaintJob) => job.provider + ':' + job.requestId
export const keepOutpaint = (record: PendingOutpaint) => transaction('readwrite', store => store.put(record, key(record.job)))
export const forgetOutpaint = (job: OutpaintJob) => transaction('readwrite', store => store.delete(key(job)))
export const pendingOutpaintCount = () => transaction('readonly', store => store.count())
export const readPendingOutpaints = (): Promise<PendingOutpaint[]> => transaction('readonly', store => store.getAll())
