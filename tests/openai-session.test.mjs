import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { openAISession, requestOpenAIImage } from '../src/openAIClient.ts'
import { watchOpenAISession } from '../src/openAISession.ts'

function harness(t, reply) {
  const tab = new EventTarget()
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const sent = []
  let channel
  tab.BroadcastChannel = class {
    constructor() { channel = this }
    postMessage(message) { sent.push(message) }
    close() { this.closed = true }
  }
  globalThis.window = tab
  globalThis.document = doc
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push([url, init.method])
    return reply(init.method, url)
  })
  const states = []
  const stop = watchOpenAISession(state => states.push(state))
  t.after(() => {
    stop()
    delete globalThis.window
    delete globalThis.document
  })
  return { requests, current: () => states.at(-1), fire: name => tab.dispatchEvent(new Event(name)), sent, channel, stop }
}
const confirmed = (configured = true) => Response.json({ configured })

test('a window focus network failure keeps an existing OpenAI session available and retries only the status read', async t => {
  let offline = false
  const h = harness(t, () => {
    if (offline) throw new Error('Failed to fetch')
    return confirmed()
  })
  await settle()
  offline = true
  h.fire('focus')
  await settle()
  assert.deepEqual(h.current(), { configured: true, status: 'unreachable' })
  offline = false
  t.mock.timers.tick(1000)
  await settle()
  assert.deepEqual(h.current(), { configured: true, status: 'confirmed' })
  assert.deepEqual(h.requests, Array(3).fill(['/api/openai/session', 'GET']))
})

test('initial connection failures recover on online, page restore and tab visibility, cancelling pending checks', async t => {
  let reply = () => new Response('unavailable', { status: 503 })
  const h = harness(t, () => reply())
  await settle()
  assert.equal(h.current().status, 'unreachable')
  reply = () => confirmed()
  h.fire('online')
  await settle()
  assert.equal(h.current().configured, true)
  t.mock.timers.tick(40_000)
  assert.equal(h.requests.length, 2)
  reply = () => confirmed(false)
  h.fire('pageshow')
  await settle()
  assert.deepEqual(h.current(), { configured: false, status: 'ended' })
  reply = () => confirmed()
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  assert.equal(h.current().configured, true)
  h.stop()
  h.fire('online')
  assert.equal(h.requests.length, 4)
  assert.equal(h.channel.closed, true)
})

test('confirmed saves and clears override late reads and broadcast no credentials', async t => {
  let release
  const h = harness(t, method => method === 'GET'
    ? new Promise(resolve => { release = resolve }) : confirmed(method === 'POST'))
  await openAISession('POST', 'sk-test-fixture-value')
  release(confirmed(false))
  await settle()
  assert.equal(h.current().configured, true)
  h.fire('focus')
  await openAISession('DELETE')
  release(confirmed())
  await settle()
  assert.equal(h.current().configured, false)
  assert.deepEqual(h.sent, ['refresh', 'refresh'])
  assert.deepEqual(h.requests.map(r => r[1]), ['GET', 'POST', 'GET', 'DELETE'])
  h.channel.onmessage()
  release(confirmed())
  await settle()
  assert.equal(h.current().configured, true)
  assert.equal(h.sent.length, 2)
})

test('401 ends readiness immediately, never repeats paid requests and limits status retries', async t => {
  let working = true
  const h = harness(t, method => {
    if (method === 'POST') return Response.json({ error: 'authentication failed' }, { status: 401 })
    if (working) return confirmed()
    throw new Error('offline')
  })
  await settle()
  working = false
  await assert.rejects(requestOpenAIImage({}), /authentication failed/)
  await settle()
  for (let i = 0; i < 8; i++) { t.mock.timers.tick(30_000); await settle() }
  assert.equal(h.current().configured, false)
  assert.equal(h.requests.filter(r => r[1] === 'POST').length, 1)
  assert.equal(h.requests.filter(r => r[1] === 'GET').length, 6)
})
