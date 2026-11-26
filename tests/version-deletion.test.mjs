import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer as createViteServer } from 'vite'
import { indexResultVersions, nodeResultVersions, versionsAfterDeletion, withoutVersionRecord } from '../src/resultVersions.ts'
import { collectResultAssets } from '../src/resultAssets.ts'
import { deleteProjectMedia } from '../server/deleteProjectMedia.ts'

test('deleting a duplicate run shifts selection and removes only that record', () => {
  const record = { id: 'n', status: '成功', imageUrl: '/same', createdAt: 'same' }
  const history = [{ ...record, prompt: 'third' }, { ...record, id: 'other' }, { ...record, status: '失败' },
    { ...record, prompt: 'second' }, { ...record, prompt: 'first' }]
  const node = { id: 'n', data: { kind: 'image', imageUrl: '/same', outputVersion: 3 } }
  const versions = nodeResultVersions(node, indexResultVersions(history), { index: 1, count: 3 })
  const remaining = versionsAfterDeletion(versions, 0)
  assert.equal(remaining.outputIndex, 1)
  assert.equal(remaining.viewedIndex, 0)
  assert.deepEqual(remaining.items.map(item => item.prompt), ['second', 'third'])
  assert.deepEqual(withoutVersionRecord(history, 'n', 'image', 0), history.slice(0, -1))
  assert.deepEqual(withoutVersionRecord(history, 'n', 'image', 1), [history[0], history[1], history[2], history[4]])
  assert.equal(versionsAfterDeletion(versions, 2).outputIndex, 1)
})

test('single unarchived video and cleared outpaint have a valid selection through their last deletion', () => {
  const video = { id: 'v', data: { kind: 'video', status: 'done', videoUrl: '/clip' } }
  const only = nodeResultVersions(video, new Map())
  assert.deepEqual(versionsAfterDeletion(only, 0), { items: [], viewedIndex: -1, outputIndex: -1 })
  const history = []
  assert.equal(withoutVersionRecord(history, 'v', 'video', 0), history)
  const node = { id: 'o', data: { kind: 'outpaint', status: 'idle' } }
  const records = ['/two', '/one'].map(imageUrl => ({ id: 'o', imageUrl, status: '成功' }))
  const previous = nodeResultVersions(node, indexResultVersions(records))
  const next = versionsAfterDeletion(previous, previous.viewedIndex)
  assert.equal(next.outputIndex, -1)
  assert.equal(next.viewedIndex, 0)
})

test('shared media in nested project data and URL aliases resolve to one local file', () => {
  const origin = 'http://127.0.0.1:5174'
  const url = '/api/projects/assets/00000000-0000-4000-8000-000000000000/images/asset-0001.png'
  const input = [{ layerDocument: { layers: [{ imageUrl: origin + url + '?v=1' }] } }, { imageUrl: url.replace('asset-0001.png', '%61sset-0001.p%6eg') + '#preview' },
    { videoUrl: 'https://example.com' + url }, { imageUrl: 'data:image/png;base64,test' }, { imageUrl: '/api/projects/assets/../../../outside.png' }]
  assert.deepEqual([...collectResultAssets(input, origin)], [url])
})

test('cache deletion is idempotent and confined to media files in the named project', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'canvas-version-delete-'))
  const session = '00000000-0000-4000-8000-000000000000'
  const mediaDir = path.join(root, session, 'images')
  const otherDir = path.join(root, 'another-directory')
  try {
    await mkdir(mediaDir, { recursive: true })
    await mkdir(otherDir)
    await writeFile(path.join(mediaDir, 'picture 1.png'), 'remove')
    await writeFile(path.join(otherDir, 'keep.png'), 'keep')
    await symlink(otherDir, path.join(mediaDir, 'alias'), process.platform === 'win32' ? 'junction' : 'dir')
    for (const entry of ['project.json', 'images/%2e%2e%2fother.png', 'images/alias/keep.png']) {
      await assert.rejects(deleteProjectMedia(root, '/' + session + '/' + entry))
    }
    await deleteProjectMedia(root, '/' + session + '/images/picture%201.png')
    await deleteProjectMedia(root, '/' + session + '/images/picture%201.png')
    await assert.rejects(readFile(path.join(mediaDir, 'picture 1.png')), { code: 'ENOENT' })
    assert.equal(await readFile(path.join(otherDir, 'keep.png'), 'utf8'), 'keep')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

for (const render of [true, false]) {
  test(render ? 'Render retains media even for loopback requests' : 'only a local Host can delete cached media over loopback', async t => {
    const previousRender = process.env.RENDER
    t.after(() => {
      if (previousRender === undefined) delete process.env.RENDER
      else process.env.RENDER = previousRender
    })
    if (render) process.env.RENDER = 'true'
    else delete process.env.RENDER

    const session = randomUUID()
    const cache = path.resolve('.project-cache')
    const fixture = path.join(cache, session)
    await mkdir(cache, { recursive: true })
    await mkdir(fixture)
    t.after(() => rm(fixture, { recursive: true, force: true }))
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
    await writeFile(path.join(fixture, 'sample.png'), image)

    const publicHost = 'canvas.example.invalid'
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, watch: null, allowedHosts: [publicHost] },
      optimizeDeps: { noDiscovery: true }, logLevel: 'error',
    })
    const app = createServer(vite.middlewares)
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
    t.after(async () => { await new Promise(resolve => app.close(resolve)); await vite.close() })
    const localHost = '127.0.0.1:' + app.address().port
    const url = 'http://' + localHost + '/api/projects/assets/' + session + '/sample.png'
    const remove = host => new Promise((resolve, reject) => {
      const req = request(url, { method: 'DELETE', headers: { Host: host, Origin: 'http://' + host } }, res => {
        res.resume()
        res.on('end', () => resolve(res.statusCode))
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(await remove(publicHost), 403)
    assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), image)
    assert.equal(await remove(localHost), render ? 403 : 200)
    const result = await fetch(url)
    assert.equal(result.status, render ? 200 : 404)
    if (render) assert.deepEqual(Buffer.from(await result.arrayBuffer()), image)
  })
}
