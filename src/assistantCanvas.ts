import type { NodeResultVersions } from './resultVersions.ts'

type Binding = { version?: number; token: string; nodeId: string; kind: 'image' | 'video' }
type AssistantNode = {
  id: string
  selected?: boolean
  data: {
    kind: string; title: string; prompt?: string; generationPrompt?: string
    generationModelOptions?: { id: string; label: string }[]
    sourceName?: string; imageUrl?: string; model?: string; size?: string; imageSize?: string
    followReferenceSize?: boolean; transparentBackground?: boolean
    videoDuration?: number; videoResolution?: string
    elementEditOperations?: unknown[]; multiAngleSettings?: unknown; layerDocument?: unknown
    layerSplitJob?: unknown; upscaleJob?: unknown; layerElementName?: string
    resultVersions?: NodeResultVersions
    promptMentionOptions?: (Binding & {label: string; previewUrl?: string})[]
  }
}
export type AssistantTarget = {
  id: string; kind: 'image' | 'video'; title: string; prompt: string; settings: string
  resultPrompt?: string
  inputs: Binding[]
}
export type CanvasPhoto = { id: string; url: string; name: string; version?: number; role?: string; token: string; result?: boolean }
export type AssistantCanvas = { target?: AssistantTarget; photos: CanvasPhoto[]; selected: CanvasPhoto[] }
export type AssistantPlan = { targetId?: string; kind: 'image' | 'video'; original: string; inputs: Binding[] }

export function editableGeneration(data: AssistantNode['data']) {
  return (data.kind === 'image' || data.kind === 'video') && !data.elementEditOperations?.length &&
    !data.multiAngleSettings && !data.layerDocument && !data.layerSplitJob && !data.upscaleJob && !data.layerElementName
}

export function assistantCanvas(nodes: AssistantNode[], activeId: string | null): AssistantCanvas {
  const chosen = nodes.filter(n => n.selected || n.id === activeId)
  const generators = chosen.filter(n => editableGeneration(n.data))
  const anchor = generators.find(n => n.id === activeId) ?? (generators.length === 1 ? generators[0] : undefined)
  const photos: CanvasPhoto[] = []
  for (const { id, data } of nodes) {
    const versions = data.resultVersions
    const version = versions?.items[versions.viewedIndex]
    const url = version?.type === 'image' ? version.url : data.imageUrl
    if (!url) continue
    photos.push({ id, url, token: '', name: data.sourceName || data.title, version: versions && versions.viewedIndex + 1 })
  }
  const selected: CanvasPhoto[] = []
  let target: AssistantTarget | undefined
  if (anchor) {
    const { data, id } = anchor
    const versions = data.resultVersions
    const view = versions?.items[versions.viewedIndex]
    const video = data.kind === 'video'
    const inputs = data.promptMentionOptions ?? []
    const model = data.generationModelOptions?.find(item => item.id === data.model)?.label || data.model
    const settings = [model, data.followReferenceSize ? '跟随参考尺寸' : data.size, video ? data.videoResolution : data.imageSize,
      video && data.videoDuration && data.videoDuration + ' 秒', data.transparentBackground && '透明背景 PNG'].filter(Boolean).join(' · ')
    target = { id, kind: video ? 'video' : 'image', title: model || data.title, settings,
      prompt: data.prompt ?? data.generationPrompt ?? '', resultPrompt: view?.prompt,
      inputs: inputs.map(({token, nodeId, kind}) => ({token, nodeId, kind})) }
    // Wired inputs follow the designated output. A different version may be previewed on their source node.
    for (const ref of inputs) {
      if (ref.kind === 'image' && ref.previewUrl) {
        selected.push({ id: ref.nodeId, name: ref.label, url: ref.previewUrl, token: ref.token })
      }
    }
    const result = photos.find(item => item.id === id)
    if (result) selected.push({ ...result, token: '@结果', result: true })
  }
  const ids = new Set(chosen.map(node => node.id))
  for (const item of photos) {
    if (ids.has(item.id) && !selected.some(s => s.id === item.id)) selected.push(item)
  }
  return { target, photos, selected }
}

export function assistantPhotos(canvas: AssistantCanvas, pinned: string[], hidden: string[], roles: Record<string, string>) {
  const items = [...canvas.selected]
  for (const id of pinned) {
    const item = canvas.photos.find(photo => photo.id === id)
    if (item && !items.some(s => s.id === id)) items.push(item)
  }
  let index = canvas.target?.inputs.filter(i => i.kind === 'image').length ?? 0
  return items.map(item => ({
    ...item, token: item.token || '@Image' + (++index), role: roles[item.id] || (item.result ? '生成结果' : '参考图'),
  })).filter(item => !hidden.includes(item.id))
}

export function assistantPlan(target: AssistantTarget | undefined, photos: CanvasPhoto[]): AssistantPlan {
  const inputs: Binding[] = photos.filter(item => !item.result).map(item => ({ nodeId: item.id, token: item.token, kind: 'image', ...(item.version && { version: item.version }) }))
  if (target) inputs.push(...target.inputs.filter(ref => ref.kind === 'video'))
  return { ...(target && { targetId: target.id }), kind: target?.kind ?? 'image', original: target?.prompt ?? '', inputs }
}

// Translate by source identity, never by the displayed position of a reconnected input.
export function assistantPrompt(text: string, plan: AssistantPlan, incoming: Binding[]) {
  const mentions: Binding[] = []
  const prompt = text.trim().replace(/@(Image|Video|图|视频)(\d+)(?![a-zA-Z0-9_])/gi, (_, type: string, index: string) => {
    const token = '@' + (/^(Video|视频)$/i.test(type) ? 'Video' : 'Image') + index
    const old = plan.inputs.find(item => item.token === token)
    const match = old && incoming.find(item => item.nodeId === old.nodeId && item.kind === old.kind)
    if (!match) throw new Error(token + ' 未连接到目标，请检查素材或新建生成框。')
    const mapped = { token: match.token, nodeId: match.nodeId, kind: match.kind }
    if (!mentions.some(item => item.token === mapped.token)) mentions.push(mapped)
    return mapped.token
  })
  if (prompt.includes('@结果')) throw new Error('请把 @结果 改成具体的修改要求，或引用已连接的参考图。')
  if (!prompt) throw new Error('提示词不能为空。')
  return { prompt, mentions }
}

export function assistantContext(target: AssistantTarget | undefined, photos: CanvasPhoto[]) {
  const lines = target ? [
    (target.kind === 'video' ? '视频' : '图像') + '生成框，设置为 ' + target.settings,
    '当前提示词\n' + (target.prompt || '空'),
    photos.some(item => item.result) && target.resultPrompt && target.resultPrompt !== target.prompt && '查看版本使用的提示词\n' + target.resultPrompt,
    target.inputs.filter(i => i.kind === 'video').map(i => i.token + ' 已连接参考视频，只提供引用编号，未传视频内容。').join('\n'),
  ] : ['未指定生成框']
  lines.push('使用本轮图号与素材分工。保留 @Image1、@Video1 这样的引用编号。@结果 仅供分析，不写入最终提示词。')
  const context = lines.filter(Boolean).join('\n')
  if (context.length > 12000) throw new Error('当前节点的提示词较长，请精简后重试。')
  return context
}
