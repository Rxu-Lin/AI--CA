import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { zipSync } from 'fflate'
import { executable } from '../server/seedanceMedia.ts'

// Exercise the actual Vite middleware, temporary cache, multipart uploads and HTTP byte ranges.
// There is no API key and every upstream request terminates on this loopback server.
test('Seedance draft, recovery, editing, final and cached playback use the local HTTP adapter', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'seedance-http-'))
  const cwd = process.cwd(), oldEnv = process.env.NODE_ENV
  t.after(async () => {
    process.chdir(cwd)
    if (oldEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = oldEnv
    await rm(root, { recursive: true, force: true })
  })
  process.chdir(root)
  process.env.NODE_ENV = 'development'
  const routes = new Map()
  const plugin = (await import('../vite.config.ts')).default.plugins.find(p => p.name === 'local-image-library')
  plugin.configurePreviewServer({ middlewares: { use: (route, handler) => routes.set(route, handler) } })
  const movie = path.join(root, 'movie.mp4')
  execFileSync(executable('ffmpeg'), [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=320x240:r=24:d=6',
    '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', movie,
  ], { windowsHide: true })
  const content = await readFile(movie)
  const calls = []
  let uploads = 0, queries = 0, downloads = 0, origin
  const server = createServer(async (req, res) => {
    const route = [...routes.keys()].find(key => req.url.startsWith(key))
    if (route) {
      req.url = req.url.slice(route.length)
      return routes.get(route)(req, res, () => res.writeHead(404).end())
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const json = data => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (req.url === '/result.mp4') {
      downloads++
      assert.equal(req.headers.authorization, undefined)
      return res.writeHead(200, { 'content-type': 'video/mp4' }).end(content)
    }
    assert.equal(req.headers.authorization, 'Bearer local-only')
    if (req.url === '/v1/uploads/images') {
      assert.match(req.headers['content-type'], /multipart\/form-data/)
      assert.ok(body.includes('name="file"'))
      return json({ data: { url: 'https://cdn.example/reference.png' } })
    }
    if (req.url === '/v1/uploads/videos') {
      assert.match(req.headers['content-type'], /multipart\/form-data/)
      assert.ok(body.includes('name="file"'))
      uploads++
      return json({ data: { url: 'https://cdn.example/video.mp4' } })
    }
    if (req.url === '/v1/videos/generations') {
      calls.push(JSON.parse(body.toString()))
      return json({ data: [{ status: 'submitted', task_id: 'task_' + calls.length }] })
    }
    if (req.url.startsWith('/v1/tasks/')) {
      queries++
      if (req.url.includes('failed')) return json({ data: { status: 'failed', fail_reason: 'rejected' } })
      if (queries === 1) return json({ data: { status: 'processing' } })
      return json({ data: { status: 'completed', result: { videos: [{ url: [origin + '/result.mp4'] }] } } })
    }
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  origin = 'http://127.0.0.1:' + server.address().port
  const config = { mode: 'apimart', endpoint: origin + '/v1/images/generations', apiKey: 'local-only',
    videoModel: 'seedance-2.5', videoResolution: '1080p', videoDuration: 6, size: '1536x864' }
  async function post(op, body, code = 200) {
    const response = await fetch(origin + '/api/seedance/' + op, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config, ...body }),
    })
    const data = await response.json()
    assert.equal(response.status, code, JSON.stringify(data))
    return data
  }
  const request = { prompt: '运镜', clientRequestId: 'request1', draft: true }
  const [draft, duplicate] = await Promise.all([post('submit', request), post('submit', request)])
  assert.equal(draft.taskId, 'task_1')
  assert.deepEqual(duplicate, draft)
  assert.deepEqual(await post('status', { clientRequestId: 'request1' }), draft)
  assert.deepEqual(await post('submit', request), draft)
  await post('status', { clientRequestId: 'request1', config: { ...config, apiKey: 'different' } }, 404)
  assert.deepEqual(calls, [{ model: 'seedance-2.5', prompt: '运镜', resolution: '480p', generate_audio: true,
    draft: true, duration: 6, size: '16:9' }])
  assert.equal((await post('status', draft)).status, 'processing')
  const result = await post('status', draft)
  assert.equal(result.status, 'completed')
  assert.equal(result.duration, 6)
  assert.match(result.videoUrl, /^\/api\/projects\/assets\/.*\/videos\/.*\.mp4$/)
  assert.deepEqual(await post('status', draft), result)
  assert.equal(queries, 2)
  assert.equal(downloads, 1)
  assert.deepEqual(await post('status', { taskId: 'failed' }), { status: 'failed', error: 'rejected' })

  const partial = await fetch(origin + result.videoUrl, { headers: { range: 'bytes=16-127' } })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 16-127/' + content.length)
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), content.subarray(16, 128))
  const beyond = await fetch(origin + result.videoUrl, { headers: { range: 'bytes=9999999-' } })
  assert.equal(beyond.status, 416)
  const previewPath = origin + '/api/seedance/preview?url=' + encodeURIComponent(result.videoUrl)
  const preview = await fetch(previewPath, { headers: { range: 'bytes=-32' } })
  assert.equal(preview.status, 206)
  assert.equal((await preview.arrayBuffer()).byteLength, 32)
  assert.equal((await fetch(previewPath, { method: 'HEAD' })).status, 200)
  assert.equal((await fetch(origin + '/api/seedance/preview?url=' + encodeURIComponent(origin + '/result.mp4'))).status, 400)

  const edit = { sourceUrl: result.videoUrl, start: 1, end: 5, keepAudio: true, keepOutside: true }
  const image = 'https://img.example/product.png'
  const patch = await post('submit', { prompt: '替换产品', edit, draft: true,
    referenceImageUrls: [image], referenceVideoUrls: ['https://ignore.example/other.mp4'] })
  assert.equal(uploads, 1)
  assert.equal(calls[1].omni_reference_task_type, 'edit')
  assert.equal(calls[1].size, 'adaptive')
  assert.equal(calls[1].duration, -1)
  assert.match(calls[1].prompt, /编辑 @视频1.*第 1 秒至第 5 秒.*@图片1.*替换产品/s)
  assert.deepEqual(calls[1].video_urls, ['https://cdn.example/video.mp4'])
  assert.deepEqual(calls[1].image_urls, [image])
  assert.deepEqual(patch.edit, edit)
  const final = await post('submit', { draftTaskId: patch.taskId, edit, config: { ...config, videoResolution: '4k' },
    prompt: 'ignore', referenceImageUrls: [image] })
  assert.deepEqual(calls[2], { model: 'seedance-2.5', resolution: '4k', draft_task_id: patch.taskId })
  assert.equal(uploads, 1)
  const edited = await post('status', final)
  assert.equal(edited.duration, 6)
  assert.notEqual(edited.videoUrl, result.videoUrl)
  assert.equal(downloads, 2)
  await post('submit', { ...request, clientRequestId: 'conflict', draftTaskId: patch.taskId }, 400)
  await post('submit', { draftTaskId: patch.taskId, config: { ...config, videoResolution: '720p' } }, 400)
  await post('submit', { edit: { ...edit, end: 99 }, prompt: 'invalid' }, 400)
  await post('submit', { edit: { ...edit, sourceUrl: 'file://bad.mov' }, prompt: 'invalid' }, 400)
  assert.equal(calls.length, 3)
  const remote = await post('submit', { prompt: '改色', edit: { ...edit, sourceUrl: origin + '/result.mp4', start: 3, end: 5 } })
  assert.match(remote.edit.sourceUrl, /^\/api\/projects\/assets\/.*\/videos\/source-/)
  assert.match(calls[3].prompt, /第 1 秒至第 3 秒/)
  assert.equal(downloads, 3)

  const seedance = { edit: { ...edit, sourceUrl: 'videos/film.mp4' }, referenceImageUrls: ['images/ref.png'] }
  const project = { nodes: [{ data: { seedance, seedancePending: seedance } }], edges: [], history: [{ seedance }] }
  const zip = zipSync({ 'project.json': Buffer.from(JSON.stringify(project)), 'videos/film.mp4': content, 'images/ref.png': Buffer.from('image') })
  const imported = (await (await fetch(origin + '/api/projects/import-package', { method: 'POST', body: zip })).json()).project
  const node = imported.nodes[0].data
  for (const job of [node.seedance, node.seedancePending, imported.history[0].seedance]) {
    assert.match(job.edit.sourceUrl, /^\/api\/projects\/assets\/.*\/videos\/film.mp4$/)
    assert.match(job.referenceImageUrls[0], /^\/api\/projects\/assets\/.*\/images\/ref.png$/)
  }
  await post('submit', { prompt: '普通生成', referenceImageUrls: node.seedance.referenceImageUrls })
  assert.deepEqual(calls[4], { model: 'seedance-2.5', prompt: '普通生成', resolution: '1080p', generate_audio: true,
    duration: 6, size: '16:9', image_urls: ['https://cdn.example/reference.png'] })
  if (process.env.RENDER !== 'true') {
    assert.equal((await fetch(origin + result.videoUrl, { method: 'DELETE' })).status, 200)
    const receipts = await readdir(path.join(root, '.project-cache', 'seedance-tasks'))
    assert.ok(receipts.every(file => !file.endsWith('.mp4')))
  }
  const files = await readdir(path.join(root, '.project-cache'), { recursive: true })
  assert.equal(files.some(file => file.includes('temp-')), false)
  for (const name of files.filter(file => file.endsWith('.json'))) {
    assert.ok(!(await readFile(path.join(root, '.project-cache', name), 'utf8')).includes(config.apiKey))
  }
})
