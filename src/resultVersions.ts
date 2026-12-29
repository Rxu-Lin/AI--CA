import type { SeedanceJob } from './seedance.ts'
import type { VideoResolutionTier } from './apiMartVideoModels.ts'

// Persist only explicit generation parameters, never credentials, request bodies or media URLs.
export type GenerationRecipe = {
  id: string
  provider: 'apimart' | 'fal' | 'openai' | 'mock'
  imageSize?: '1K' | '1.5K' | '2K' | '3K' | '4K' | '8K'
  followReferenceSize?: boolean
  transparentBackground?: boolean
  lightDirection?: { enabled: boolean; x: number; y: number }
  videoResolution?: VideoResolutionTier
  videoDuration?: number
  seedanceDraft?: boolean
  inputs: { kind: 'image' | 'video'; nodeId: string; revision: string; version?: number }[]
  promptMentions?: { kind: 'image' | 'video'; token: string; nodeId: string; label: string }[]
}

export type GenerationRecord = {
  recipe?: GenerationRecipe
  seedance?: SeedanceJob
  id: string
  prompt: string
  reversePrompt?: string
  model: string
  size: string
  createdAt: string
  mediaType?: 'image' | 'video'
  imageUrl?: string
  videoUrl?: string
  videoDurationSeconds?: number
  status: '成功' | '失败'
}

export type ResultVersion = Pick<GenerationRecord, 'prompt' | 'reversePrompt' | 'model' | 'size' | 'createdAt' | 'videoDurationSeconds' | 'seedance' | 'recipe'> & {
  type: 'image' | 'video'
  url: string
}

export type NodeResultVersions = { items: ResultVersion[]; outputIndex: number; viewedIndex: number; inspectPrompt?: boolean }
export type VersionChoice = { index: number; count: number; inspectPrompt?: boolean }

type ResultNode = {
  id: string
  data: {
    kind: string; status?: string; imageUrl?: string; videoUrl?: string; outputVersion?: number
    prompt?: string; generationPrompt?: string; model?: string; size?: string; createdAt?: string
    videoDurationSeconds?: number; videoDuration?: number; seedance?: SeedanceJob
  }
}

function resultType(kind: string) {
  if (kind === 'video') return 'video'
  if (kind === 'image' || kind === 'outpaint' || kind === 'repaint') return 'image'
}

function savedRecipe(value?: GenerationRecipe) {
  // Older projects and incomplete imports can still supply the prompt and media.
  if (!value || typeof value.id !== 'string' || !value.id ||
      !['apimart', 'fal', 'openai', 'mock'].includes(value.provider)) return
  if (!Array.isArray(value.inputs) || !value.inputs.every(input => input &&
    (input.kind === 'image' || input.kind === 'video') && typeof input.nodeId === 'string' &&
    typeof input.revision === 'string')) return
  if (value.promptMentions !== undefined && (!Array.isArray(value.promptMentions) ||
    !value.promptMentions.every(mention => mention && typeof mention.token === 'string' && !!mention.token &&
      typeof mention.nodeId === 'string' && typeof mention.label === 'string'))) return
  return value
}

function versionFromRecord(record: GenerationRecord): ResultVersion | undefined {
  if (record?.status !== '成功') return
  const type = record.mediaType ?? (record.videoUrl ? 'video' : 'image')
  const url = type === 'video' ? record.videoUrl : record.imageUrl
  if (typeof url !== 'string' || !url) return
  const { prompt, model, size, createdAt, videoDurationSeconds, reversePrompt } = record
  const recipe = savedRecipe(record.recipe ?? record.seedance?.recipe)
  return { type, url, prompt, model, size, createdAt, videoDurationSeconds, reversePrompt,
    ...(record.seedance && { seedance: record.seedance }), ...(recipe && { recipe }) }
}

function recordFromNode({ id, data }: ResultNode): GenerationRecord | undefined {
  const type = resultType(data.kind)
  if (!type || !(type === 'video' ? data.videoUrl : data.imageUrl)) return
  return {
    id, status: '成功', mediaType: type, prompt: data.generationPrompt ?? data.prompt ?? '',
    model: data.model ?? '', size: data.size ?? '', createdAt: data.createdAt ?? '',
    ...(type === 'video'
      ? { seedance: data.seedance, videoUrl: data.videoUrl, videoDurationSeconds: data.videoDurationSeconds ?? data.videoDuration }
      : { imageUrl: data.imageUrl }),
  }
}

/** Old projects and some tools can have a valid node output without a history entry. */
export function includeCurrentResults(history: GenerationRecord[], nodes: ResultNode[]) {
  const missing = new Map<string, GenerationRecord>()
  for (const node of nodes) {
    const record = recordFromNode(node)
    if (record) missing.set(node.id, record)
  }
  for (const record of history) {
    if (!missing.size) break
    const candidate = missing.get(record?.id)
    if (candidate && record.status === '成功' && (candidate.videoUrl
      ? candidate.videoUrl === record.videoUrl
      : candidate.imageUrl === record.imageUrl)) missing.delete(record.id)
  }
  return missing.size ? [...missing.values(), ...history] : history
}

export function indexResultVersions(history: GenerationRecord[]) {
  const groups = new Map<string, ResultVersion[]>()
  // History is newest first. Number each node's successful runs in creation order.
  for (let i = history.length - 1; i >= 0; i--) {
    const record = history[i]
    const version = versionFromRecord(record)
    if (!version) continue
    const key = version.type + ':' + record.id
    const group = groups.get(key)
    if (group) group.push(version)
    else groups.set(key, [version])
  }
  return groups
}

export function nodeResultVersions(node: ResultNode, groups: Map<string, ResultVersion[]>, choice?: VersionChoice): NodeResultVersions | undefined {
  const type = resultType(node.data.kind)
  if (!type) return
  let items = groups.get(type + ':' + node.id) ?? []
  const url = type === 'video' ? node.data.videoUrl : node.data.imageUrl
  // Legacy projects could save an edited region with its committed output cleared.
  const clearedOutpaint = node.data.kind === 'outpaint' && node.data.status === 'idle' && !url
  const saved = (node.data.outputVersion ?? 0) - 1
  let outputIndex = items[saved] && (!url || items[saved].url === url) ? saved : items.length - 1
  if (url && items[outputIndex]?.url !== url) {
    outputIndex = items.findLastIndex(item => item.url === url)
    if (outputIndex < 0) {
      const record = recordFromNode(node)
      const current = record && versionFromRecord(record)
      if (!current) return
      outputIndex = items.length
      items = [...items, current]
    }
  }
  if (!items.length) return
  const validChoice = choice?.count === items.length && items[choice.index] ? choice : undefined
  const viewedIndex = validChoice?.index ?? outputIndex
  if (clearedOutpaint) outputIndex = -1
  // A successful new run resets the view. Promoting a version alone keeps its prompt visible.
  return { items, outputIndex, viewedIndex, ...(validChoice?.inspectPrompt && { inspectPrompt: true }) }
}

/** Match the picker's chronological numbering even when two runs share a URL and timestamp. */
function versionRecordIndex(history: GenerationRecord[], nodeId: string, type: ResultVersion['type'], index: number) {
  let ordinal = 0
  for (let i = history.length - 1; i >= 0; i--) {
    const record = history[i]
    if (record?.id !== nodeId || versionFromRecord(record)?.type !== type) continue
    if (ordinal++ === index) return i
  }
  return -1
}

export function withoutVersionRecord(history: GenerationRecord[], nodeId: string, type: ResultVersion['type'], index: number) {
  const i = versionRecordIndex(history, nodeId, type, index)
  return i < 0 ? history : history.toSpliced(i, 1)
}

export function withVersionReversePrompt(history: GenerationRecord[], node: ResultNode, index: number, imageUrl: string, text: string) {
  const records = includeCurrentResults(history, [node])
  const i = versionRecordIndex(records, node.id, 'image', index)
  if (i < 0 || records[i].imageUrl !== imageUrl || (records[i].reversePrompt ?? '') === text) return history
  return records.with(i, { ...records[i], reversePrompt: text || undefined })
}

export function versionsAfterDeletion(versions: NodeResultVersions, index: number): NodeResultVersions {
  const items = versions.items.toSpliced(index, 1)
  const shifted = (previous: number) => previous > index ? previous - 1 : previous
  const outputIndex = versions.outputIndex === index ? items.length - 1 : shifted(versions.outputIndex)
  const viewedIndex = versions.viewedIndex === index
    ? (outputIndex >= 0 ? outputIndex : items.length - 1)
    : shifted(versions.viewedIndex)
  return { items, outputIndex, viewedIndex,
    ...(versions.inspectPrompt && versions.viewedIndex !== index && { inspectPrompt: true }) }
}

export function versionMedia(version: ResultVersion) {
  return version.type === 'video'
    ? { videoUrl: version.url, videoDurationSeconds: version.videoDurationSeconds, seedance: version.seedance }
    : { imageUrl: version.url }
}

export function versionCopyFields(version: ResultVersion) {
  return {
    ...versionMedia(version), model: version.model, size: version.size,
    prompt: version.prompt, generationPrompt: version.prompt,
    ...(version.reversePrompt ? { reversePrompt: version.reversePrompt } : {}),
    ...(version.type === 'video' ? { videoDuration: version.videoDurationSeconds } : {}),
  }
}
