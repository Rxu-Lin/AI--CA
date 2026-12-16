import test from 'node:test'
import assert from 'node:assert/strict'
import { draftNotice, runSeedance, SeedanceRejected } from '../src/seedance.ts'
import { includeCurrentResults, indexResultVersions, nodeResultVersions, versionMedia, withoutVersionRecord } from '../src/resultVersions.ts'

const config = { endpoint: 'https://example.invalid/v1', apiKey: 'local-fixture-key' }
const edit = { sourceUrl: '/api/projects/assets/test/videos/file.mp4', start: 2, end: 4, keepOutside: true, keepAudio: true }
const draft = { clientRequestId: 'client-1', draft: true, createdAt: '2026-01-01T00:00:00Z', prompt: 'edit',
  size: '1024x1024', duration: 9, resolution: '480p', edit }
const complete = { status: 'completed', videoUrl: '/result.mp4', duration: 9 }
function simulate(t, responses) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, ...JSON.parse(init.body) })
    const next = responses.shift()
    return next instanceof Response ? next : Response.json(next)
  })
  return calls
}
const run = (job, inputs, accepted = () => {}) =>
  runSeedance(config, job, inputs, new AbortController().signal, accepted, () => {})

test('seedance edit uses the cached source for status and the version receipt contains no API key', async t => {
  const cached = { ...edit, sourceUrl: '/api/projects/assets/test/videos/cached.mp4' }
  const calls = simulate(t, [{ taskId: 'draft-1', edit: cached }, complete])
  let receipt
  const result = await run(draft, { prompt: 'edit', referenceImageUrls: ['/a.png'] }, j => { receipt = j })
  assert.equal(calls[0].url, '/api/seedance/submit')
  assert.equal(calls[0].draft, true)
  assert.equal(calls[0].config.videoResolution, '480p')
  assert.equal(calls[1].url, '/api/seedance/status')
  assert.deepEqual(calls[1].edit, cached)
  assert.equal(receipt.taskId, 'draft-1')
  assert.deepEqual(receipt, result.job)
  assert.ok(!JSON.stringify(receipt).includes(config.apiKey))
})

test('a final is submitted without inherited settings and keeps its parent edit for splicing', async t => {
  const calls = simulate(t, [{ taskId: 'final-1' }, complete])
  const final = { ...draft, draft: false, draftTaskId: 'draft-1', resolution: '4k' }
  const result = await run(final, { prompt: 'not used', referenceImageUrls: ['/old.png'] })
  const body = calls[0]
  for (const field of ['prompt','draft','referenceImageUrls','referenceVideoUrls']) assert.ok(!(field in body))
  assert.ok(!('size' in body.config) && !('videoDuration' in body.config))
  assert.equal(body.draftTaskId, 'draft-1')
  assert.equal(body.config.videoResolution, '4k')
  assert.deepEqual(calls[1].edit, edit)
  assert.equal(result.job.taskId, 'final-1')
  assert.equal(result.job.draftTaskId, 'draft-1')
})

test('a 4K channel rejection offers 1080p and never submits a fallback automatically', async t => {
  const calls = simulate(t, [Response.json({ error: 'This channel does not support 4K.' }, { status: 400 })])
  const final = { ...draft, draft: false, draftTaskId: 'draft-1', resolution: '4k' }
  await assert.rejects(run(final, { prompt: '' }), error =>
    error instanceof SeedanceRejected && error.message.includes('改选 1080p'))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].draftTaskId, 'draft-1')
})

test('a reload uses lookup only, with or without an upstream id', async t => {
  const calls = simulate(t, [{ taskId: 'task-1' }, complete, complete])
  const first = await run(draft)
  await run(first.job)
  assert.equal(calls[0].clientRequestId, draft.clientRequestId)
  assert.deepEqual(calls.map(c => c.taskId), [undefined, 'task-1', 'task-1'])
  assert.ok(calls.every(c => c.url === '/api/seedance/status'))
})

test('explicit upstream rejections are surfaced without paid retries', async t => {
  const calls = simulate(t, [Response.json({ error: 'expired' }, { status: 400 }), { status: 'failed', error: 'cancelled' }])
  await assert.rejects(run(draft, { prompt: 'edit' }), { name: 'Error', message: 'expired' })
  await assert.rejects(run({ ...draft, taskId: 'task-2' }), SeedanceRejected)
  assert.equal(calls.length, 2)
})

test('switching output, deleting a version and opening an old project preserve the right draft identity', () => {
  const job = { ...draft, taskId: 'draft-1' }
  const node = { id: 'node', data: { kind: 'video', videoUrl: '/draft.mp4', seedance: job } }
  const history = includeCurrentResults([], [node])
  history.unshift({ id: node.id, status: '成功', mediaType: 'video', videoUrl: '/final.mp4',
    seedance: { ...job, draft: false, draftTaskId: job.taskId, taskId: 'final-1' } })
  const versions = nodeResultVersions(node, indexResultVersions(history), { index: 1, count: 2 })
  assert.equal(versions.outputIndex, 0)
  assert.equal(versionMedia(versions.items[1]).seedance.taskId, 'final-1')
  const after = withoutVersionRecord(history, node.id, 'video', 1)
  assert.equal(nodeResultVersions(node, indexResultVersions(after)).items[0].seedance.taskId, 'draft-1')
  assert.equal(versionMedia({ type: 'video', url: '/legacy.mp4' }).seedance, undefined)
  assert.match(draftNotice(job.createdAt, Date.parse(job.createdAt) + 72 * 3600000), /可能已过期/)
})
