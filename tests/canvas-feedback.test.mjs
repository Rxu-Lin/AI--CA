import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { generationPromptText } from '../src/workflowPrompts.ts'

// Exercise the real Run handlers without mounting React Flow or accessing a provider.
const source = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
const app = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const handlers = []
function collect(node) {
  if (ts.isFunctionDeclaration(node) && [
    'runGeneration', 'generateFromNode', 'generateImageInNode', 'generateVideoInNode', 'importProjectText',
  ].includes(node.name?.text)) handlers.push(node.getText(app))
  ts.forEachChild(node, collect)
}
collect(app)
const code = ts.transpileModule(handlers.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2023 } }).outputText

for (const [kind, model, expected] of [
  ['image', 'local-simulated', /图像生成提示词/],
  ['video', 'seedance-2.5', /视频生成提示词/],
  ['video', 'happywan-prime', /或连接至少一个参考素材/],
]) {
  test(`empty ${model} Run focuses its prompt and keeps the existing output intact`, () => {
    const notices = []
    const warnings = []
    let focus
    const context = vm.createContext({
      nodeId: 'test', generationProjectRef: { current: 0 }, edges: [], generationPromptText,
      nodes: [{ id: 'test', data: Object.freeze({ kind, model, prompt: '  ', status: 'done' }) }],
      findApiMartVideoModel: id => ({ id }),
      promptTextareaRef: { current: { focus: options => { focus = options } } },
      setPromptWarning: text => warnings.push(text),
      setToast: text => notices.push(text),
      updateNodeData: () => assert.fail('form validation must not create a graph edit'),
    })
    vm.runInContext(code, context)
    context.data = { onGenerate: context.generateFromNode }
    context.runGeneration()
    assert.equal(focus?.preventScroll, true)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], expected)
    assert.deepEqual(notices, [])
  })
}

test('invalid JSON and unrelated JSON projects produce actionable import feedback', async () => {
  const notices = []
  const context = vm.createContext({
    Error,
    setToast: message => notices.push(message),
    applyImportedProject: () => { throw new Error('INVALID_PROJECT') },
  })
  vm.runInContext(code, context)
  assert.equal(await context.importProjectText('{'), false)
  assert.equal(await context.importProjectText('{}'), false)
  assert.equal(notices.length, 2)
  assert.match(notices[0], /JSON 文件/)
  assert.match(notices[1], /ZIP 项目包/)
})
