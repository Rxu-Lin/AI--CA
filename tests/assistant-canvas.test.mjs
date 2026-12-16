import test from 'node:test'
import assert from 'node:assert/strict'
import { assistantCanvas, assistantContext, assistantPhotos, assistantPlan, assistantPrompt } from '../src/assistantCanvas.ts'
import { conversationContext, newConversation, readConversations, saveConversations } from '../src/assistantHistory.ts'
import { loadAssistantSkills, skillInstruction } from '../src/assistantSkills.ts'

const photo = (id, selected = false) => ({ id, selected, data: { kind: 'reference', title: id, imageUrl: '/' + id + '.png' } })
const link = (id, n) => ({ kind: 'image', nodeId: id, token: '@Image' + n, previewUrl: '/' + id + '.png', label: id })
const product = photo('product')
const light = photo('light')
const frame = { id: 'frame', selected: true, data: {
  kind: 'image', title: '生成', model: 'gpt-image-2.6-flare', imageSize: '2K', transparentBackground: true,
  prompt: '以 @Image1 为主体', imageUrl: '/current.png', promptMentionOptions: [link('product', 1)],
  resultVersions: { viewedIndex: 1, outputIndex: 0, items: [
    { type: 'image', url: '/current.png', prompt: '当前结果' },
    { type: 'image', url: '/preview.png', prompt: '旧版本要求' },
  ] },
} }

test('diagnosis includes the viewed output, wired source and pinned photo only, with explicit roles', () => {
  const canvas = assistantCanvas([frame, product, light, photo('private')], 'frame')
  const images = assistantPhotos(canvas, ['light', 'product'], [], { product: '主体', light: '灯光' })
  assert.deepEqual(images.map(p => [p.token, p.url, p.role]), [
    ['@Image1', '/product.png', '主体'], ['@结果', '/preview.png', '生成结果'], ['@Image2', '/light.png', '灯光'],
  ])
  const context = assistantContext(canvas.target, images)
  for (const text of ['旧版本要求', '以 @Image1 为主体', frame.data.model, '透明背景 PNG']) assert.ok(context.includes(text))
  assert.ok(!context.includes('private'))
  const removed = assistantPhotos(canvas, ['light'], ['frame', 'product'], {})
  assert.deepEqual(removed.map(i => i.token), ['@Image2'])
  assert.ok(!assistantContext(canvas.target, removed).includes('旧版本要求'))
  const plan = assistantPlan(canvas.target, images)
  assert.deepEqual(plan.inputs.map(i => i.nodeId), ['product', 'light'])
  assert.ok(!JSON.stringify(plan).includes('.png'))
})

test('assistant action preserves reference identities through slot reorder and refuses disconnected inputs', () => {
  const canvas = assistantCanvas([product, frame, light], 'frame')
  const images = assistantPhotos(canvas, ['light'], [], {})
  const plan = assistantPlan(canvas.target, images)
  const result = assistantPrompt('参考 @图1 的形状和 @Image2 的灯光，保留 @Image1', plan, [link('light', 1), link('product', 2)])
  assert.equal(result.prompt, '参考 @Image2 的形状和 @Image1 的灯光，保留 @Image2')
  assert.deepEqual(result.mentions.map(ref => ref.nodeId), ['product', 'light'])
  assert.throws(() => assistantPrompt('@Image1 灯光', plan, [link('other', 1)]), /未连接/)
  assert.throws(() => assistantPrompt('使用 @结果', plan, []), /具体/)
  assert.throws(() => assistantPrompt('  ', plan, []), /不能为空/)
})

test('video branches retain video references by ID, and direct edit results are not writable prompt targets', () => {
  const data = { ...frame.data, kind: 'video', imageUrl: undefined, resultVersions: undefined, videoDuration: 6,
    promptMentionOptions: [{ token: '@Video1', kind: 'video', nodeId: 'motion' }] }
  const canvas = assistantCanvas([{ id: 'v', selected: true, data }], null)
  assert.equal(canvas.selected.length, 0)
  const plan = assistantPlan(canvas.target, [])
  assert.equal(plan.kind, 'video')
  assert.equal(assistantPrompt('@视频1 运镜', plan, plan.inputs).prompt, '@Video1 运镜')
  assert.match(assistantContext(canvas.target, []), /未传视频内容/)
  const special = assistantCanvas([{ ...frame, data: { ...frame.data, layerDocument: {} } }], null)
  assert.equal(special.target, undefined)
  assert.equal(special.selected.length, 1)
})

test('project chats persist independently, ignore failed turns and send bounded text history', t => {
  const store = new Map()
  const storage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k,v), removeItem: k => store.delete(k) }
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage })
  const chat = newConversation()
  for (let i = 0; i < 10; i++) chat.turns.push({ message: '测试' + i, labels: [], plan: assistantPlan(undefined, []), reply: 'a'.repeat(6300) })
  chat.turns[9].error = '已停止回复'
  assert.equal(saveConversations('projectA', [chat]), true)
  assert.deepEqual(readConversations('projectA'), [chat])
  assert.equal(readConversations('projectB')[0].turns.length, 0)
  const context = conversationContext(chat.turns)
  assert.equal(context.length, 12)
  assert.equal(context[0].content, '测试3')
  assert.ok(context.every(item => item.content.length <= 6000))
  assert.equal(context.at(-2).content, '测试8')
  assert.equal(saveConversations('projectA', []), true)
  assert.equal(store.size, 0)
})

test('the skill source loads text rules and never forwards executable fields', () => {
  const [skill] = loadAssistantSkills(() => [{ id: 'test', title: '精修', content: ' 保留原标识 ', run: () => assert.fail() }])
  assert.deepEqual(skill, { id: 'test', title: '精修', content: '保留原标识' })
  assert.match(skillInstruction(skill), /保留原标识/)
  assert.throws(() => skillInstruction({ ...skill, content: 'x'.repeat(6000) }), /模板过长/)
})
