import assert from 'node:assert/strict'
import test from 'node:test'
import { quoteGeneration } from '../server/generationQuote.ts'
import { readQuote } from '../src/readGenerationQuote.ts'

const images = { photo: { resolutions: ['1K', '2K'], defaultQuality: 'medium' }, art: { resolutions: ['1K'], midjourneyVersion: '8.2' } }
const videos = [{ id: 'film', resolutions: ['480p', '1080p'], minDuration: 4, maxDuration: 30 }]
const run = (input, fetcher) => quoteGeneration(input, 'Bearer test', images, videos, fetcher)
const photo = { model: 'photo', resolution: '2K', size: '3:4' }
const film = { model: 'film', resolution: '480p', duration: 6 }
const json = payload => Response.json({ currency: 'USD', ...payload })

test('account price request only sends supported image options to the official pricing endpoint', async () => {
  const quote = await run({ ...photo, prompt: 'private', endpoint: 'https://example.com/', imageUrl: '/private' }, async (href, options) => {
    const url = new URL(href)
    assert.equal(url.origin + url.pathname, 'https://api.apimart.ai/v1/pricing/model')
    assert.deepEqual(Object.fromEntries(url.searchParams), { ...photo, quality: 'medium', n: '1' })
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer test')
    assert.equal(options.body, undefined)
    return json({ model: 'photo', unit: 'per_image', total_usd: 0.0715, group: 'private' })
  })
  assert.deepEqual(quote, { usd: .0715 })
})

test('video receives the quoted total for the given duration, never an inferred or mismatched amount', async () => {
  const quote = await run(film, async href => {
    assert.deepEqual(Object.fromEntries(new URL(href).searchParams), { model: 'film', resolution: '480P', duration: '6' })
    return json({ model: 'film', unit: 'per_second', quantity: 6, spec: film, total_usd: .5 })
  })
  assert.deepEqual(quote, { usd: .5 })
  for (const invalid of [{ quantity: 4 }, { spec: { resolution: '1080P' } }, { currency: 'CNY' },
    { total_usd: null }, { total_usd: -1 }, { model: 'other' }, { unit: 'unknown' }]) {
    await assert.rejects(run(film, async () => json({ unit: 'per_second', total_usd: 1, ...invalid })))
  }
  assert.deepEqual(await run(film, async () => json({ unit: 'per_million_tokens' })), { variable: true })
})

test('unsupported models, unknown price tiers and missing authentication produce no upstream call', async () => {
  let called = false
  const reject = async () => { called = true; return json({}) }
  for (const spec of [{ ...photo, resolution: '8K' }, { ...film, duration: 1 }, { ...photo, model: '__proto__' }, { model: 'art', resolution: '1K' }])
    await assert.rejects(run(spec, reject), /SPEC/)
  await assert.rejects(quoteGeneration(photo, '', images, videos, reject), /NO_KEY/)
  assert.equal(called, false)
})

test('the quote button calls only local pricing, displays small costs and rejects unavailable totals', async t => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/api/generation/quote')
    assert.deepEqual(JSON.parse(init.body), photo)
    assert.equal(init.headers.Authorization, 'Bearer test')
    return Response.json({ usd: .00002 })
  }
  const quote = () => readQuote(photo, new AbortController().signal, 'test')
  assert.equal(await quote(), '预估 $0.00002')
  globalThis.fetch = async () => Response.json({})
  await assert.rejects(quote)
  globalThis.fetch = async () => Response.json({}, { status: 401 })
  assert.match(await quote(), /检查 API Key/)
})
