import type { WorkflowNode } from './App'

export const nodeTypes = {
  image: '图像生成', video: '视频生成', reference: '参考图', 'video-reference': '参考视频',
  group: '分组', outpaint: 'AI 扩图', repaint: '元素编辑', prompt: '提示词',
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s_\-·.]+/g, '')
}

export function indexCanvas(nodes: WorkflowNode[], displayModel: (model: string) => string) {
  const groups = new Map(nodes.filter(n => n.data.kind === 'group').map(n => [n.id, n.data.title]))
  return nodes.map(({ id, data, parentId }) => {
    const { kind, model, sourceName, title, prompt, generationPrompt, layerElementName } = data
    const type = data.upscaleJob ? '高清修复' : data.layerDocument || data.layerSplitJob ? '图层拆分'
      : data.model3DSceneId ? '3D 模型' : data.sketch ? '手绘画板' : data.seedanceEditNode ? '片段修改' : nodeTypes[kind]
    const modelName = model ? model === 'local-simulated' ? '本地模拟' : displayModel(model) : ''
    const name = sourceName || layerElementName || ((kind === 'image' || kind === 'video') && modelName) || title || type
    const parent = parentId ? groups.get(parentId) : ''
    const label = [type, parent, modelName && modelName !== name ? modelName : ''].filter(Boolean).join(' · ')
    const prompts = [...new Set([prompt, generationPrompt].filter(Boolean))].join(' · ')
    const keywords = normalize([name, label, title, nodeTypes[kind], model, data.imageProvider].join(' '))
    return { id, name, label, kind, prompts, keywords, content: normalize(prompts) }
  })
}

export function searchCanvas(index: ReturnType<typeof indexCanvas>, query: string) {
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean)
  if (!terms.length) return index
  const direct = [], related = []
  for (const entry of index) {
    if (terms.every(term => entry.keywords.includes(term))) direct.push(entry)
    else if (terms.every(term => entry.keywords.includes(term) || entry.content.includes(term))) related.push(entry)
  }
  return direct.concat(related)
}

export function navigationKey(e: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'key' | 'isComposing' | 'defaultPrevented'>) {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.key.toLowerCase() !== 'f') return
  if (e.metaKey || e.ctrlKey) return e.shiftKey ? undefined : 'search'
  if (e.shiftKey) return 'focus'
}
