import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import {
  deleteCanvasDraft, isDraftAssetInUse, isDraftSceneInUse, listCanvasDrafts, readCanvasDraft, saveCanvasDraft,
} from '../src/canvasDraftStore.ts'

test.beforeEach(() => { globalThis.indexedDB = new IDBFactory() })

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function inspect(storeName, action) {
  const db = await request(indexedDB.open('juc-canvas-drafts'))
  try { return await request(action(db.transaction(storeName, 'readwrite').objectStore(storeName))) }
  finally { db.close() }
}
const mediaCount = () => inspect('media', store => store.count())
const image = 'data:image/png;base64,' + 'A'.repeat(2048)
const video = 'data:video/mp4;base64,' + 'B'.repeat(5 * 1024 * 1024)
const project = (name, url = image) => ({
  projectName: name, version: 3, viewport: { x: -415, y: 276, zoom: 0.73 },
  nodes: [{ id: 'a', data: { imageUrl: url, prompt: '色卡', promptMentions: [{ token: '@图1' }] } }],
  edges: [{ id: 'a-b', source: 'a', target: 'b' }],
  history: [{ imageUrl: url, prompt: '\u00000' }, { prompt: '\u0000\u0000' }],
})

test('round-trips full snapshots including user strings, nested media and future fields without credentials', async () => {
  const p = { ...project('测试'), layers: [{ preview: image, nested: { video } }] }
  const dirty = structuredClone(p)
  dirty.nodes[0].data.apiKey = 'private-value'
  dirty.layers[0].nested.Authorization = 'private-value'
  dirty.headers = { 'x-api-key': 'private-value', refresh_token: 'private-value', falApiKey: 'private-value' }
  await saveCanvasDraft('tab-a', dirty)
  assert.equal(dirty.nodes[0].data.apiKey, 'private-value')
  const stored = await inspect('drafts', store => store.get('tab-a'))
  assert.ok(!stored.json.includes('private-value'))
  assert.ok(!stored.json.includes('data:'))
  assert.equal(await mediaCount(), 2)
  assert.deepEqual(await readCanvasDraft('tab-a'), { ...p, headers: {} })
})

test('metadata lists newest first without loading project or media contents', async t => {
  const older = await saveCanvasDraft('a', project('设计 A'))
  t.mock.method(Date, 'now', () => older.updatedAt + 100)
  const newer = await saveCanvasDraft('b', project('设计 B'))
  assert.deepEqual(newer, { draftId: 'b', projectName: '设计 B', nodeCount: 1, updatedAt: older.updatedAt + 100 })
  const get = t.mock.method(IDBObjectStore.prototype, 'get')
  const getAll = t.mock.method(IDBObjectStore.prototype, 'getAll')
  assert.deepEqual(await listCanvasDrafts(), [newer, older])
  assert.equal(get.mock.callCount(), 0)
  assert.deepEqual(getAll.mock.calls.map(call => call.this.name), ['catalog'])
})

test('layout changes do not rewrite large media and garbage collection respects other tabs', async t => {
  const original = project('初稿', video)
  await saveCanvasDraft('a', original)
  const add = t.mock.method(IDBObjectStore.prototype, 'add')
  const put = t.mock.method(IDBObjectStore.prototype, 'put')
  await saveCanvasDraft('a', { ...original, viewport: { x: 42, y: -5, zoom: 0.4 } })
  await saveCanvasDraft('b', project('副本', video))
  assert.equal(add.mock.callCount(), 0)
  assert.ok(put.mock.calls.every(call => call.this.name !== 'media'))
  await saveCanvasDraft('a', project('改稿'))
  assert.equal(await mediaCount(), 2)
  await deleteCanvasDraft('a')
  assert.equal(await mediaCount(), 1)
  assert.equal(await readCanvasDraft('a'), undefined)
  assert.deepEqual(await readCanvasDraft('b'), project('副本', video))
  await deleteCanvasDraft('b')
  await deleteCanvasDraft('b')
  assert.equal(await mediaCount(), 0)
  assert.deepEqual(await listCanvasDrafts(), [])
})

test('another module uses stable keys, then reuses loaded media without hashing it again', async t => {
  const original = project('跨标签页', video)
  await saveCanvasDraft('a', original)
  const secondTab = await import('../src/canvasDraftStore.ts?another-tab')
  await secondTab.saveCanvasDraft('b', original)
  assert.equal(await mediaCount(), 1)
  await secondTab.saveCanvasDraft('b', project('小图'))
  const restored = await secondTab.readCanvasDraft('a')
  const digest = t.mock.method(crypto.subtle, 'digest')
  await secondTab.saveCanvasDraft('a', { ...restored, projectName: '仅改名称' })
  assert.equal(digest.mock.callCount(), 0)
})

test('aborting the last write rolls back catalog, body and old media, then allows another save', async t => {
  const original = project('旧版本')
  const meta = await saveCanvasDraft('tab', original)
  const put = IDBObjectStore.prototype.put
  const stub = t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    const req = put.apply(this, args)
    if (this.name === 'catalog') req.addEventListener('success', () => this.transaction.abort())
    return req
  })
  await assert.rejects(saveCanvasDraft('tab', project('新版本', video)))
  assert.deepEqual(await listCanvasDrafts(), [meta])
  assert.deepEqual(await readCanvasDraft('tab'), original)
  assert.equal(await mediaCount(), 1)
  stub.mock.restore()
  await saveCanvasDraft('tab', project('再次保存', video))
  assert.equal(await mediaCount(), 1)
  assert.deepEqual(await readCanvasDraft('tab'), project('再次保存', video))
})

test('rapid writes capture their input and cannot resurrect a draft deleted during an earlier save', async () => {
  const old = project('早', video), fresh = project('晚')
  const first = saveCanvasDraft('a', old)
  const second = saveCanvasDraft('a', fresh)
  fresh.nodes.length = 0
  await Promise.all([first, second])
  assert.deepEqual(await readCanvasDraft('a'), project('晚'))
  await Promise.all([saveCanvasDraft('a', old), deleteCanvasDraft('a')])
  assert.deepEqual(await listCanvasDrafts(), [])
  assert.equal(await mediaCount(), 0)
})

test('asset and scene indexes track nested references and ignore just the requested owner', async () => {
  const asset = '/api/projects/assets/A/Images/%E5%9B%BE.png'
  await saveCanvasDraft('a', {
    ...project('a'), nodes: [{ data: { model3DSceneId: 'main', sketch: { layers: [{ sceneId: 'sketch' }] } } }],
    history: [{ imageUrl: asset + '?version=3' }],
  })
  assert.equal(await isDraftAssetInUse('a/images/图.PNG'), true)
  assert.equal(await isDraftAssetInUse(asset, 'a'), false)
  assert.equal(await isDraftSceneInUse('sketch'), true)
  assert.equal(await isDraftSceneInUse('main', 'a'), false)
  await saveCanvasDraft('b', { ...project('b', 'https://example.com' + asset), sceneId: 'main' })
  assert.equal(await isDraftAssetInUse(asset, 'a'), true)
  assert.equal(await isDraftSceneInUse('main', 'a'), true)
  assert.equal(await isDraftSceneInUse('sketch', 'a'), false)
  await saveCanvasDraft('a', project('去除引用'))
  assert.equal(await isDraftSceneInUse('sketch'), false)
  await deleteCanvasDraft('b')
  assert.equal(await isDraftAssetInUse(asset), false)
  assert.equal(await isDraftSceneInUse('main'), false)
})

test('missing media and blocked storage fail explicitly rather than claiming the draft is complete', async () => {
  await saveCanvasDraft('a', project('a'))
  await inspect('media', store => store.clear())
  await assert.rejects(readCanvasDraft('a'), /素材不完整/)
  delete globalThis.indexedDB
  await assert.rejects(saveCanvasDraft('a', project('b')), /INDEXED_DB_UNAVAILABLE/)
  await assert.rejects(isDraftAssetInUse('id/a.png'), /INDEXED_DB_UNAVAILABLE/)
})

test('storage quota errors remain distinguishable and do not lose the previous version', async t => {
  const previous = project('原稿')
  await saveCanvasDraft('a', previous)
  t.mock.method(IDBObjectStore.prototype, 'add', () => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  await assert.rejects(saveCanvasDraft('a', project('修改', video)), { name: 'QuotaExceededError' })
  assert.deepEqual(await readCanvasDraft('a'), previous)
  assert.equal(await mediaCount(), 1)
})
