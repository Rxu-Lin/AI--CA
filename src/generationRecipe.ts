import type { WorkflowNode } from './App'
import { assistantId } from './assistantHistory.ts'
import type { GenerationRecipe, NodeResultVersions, ResultVersion } from './resultVersions'
export type { GenerationRecipe }

type Data = WorkflowNode['data']
type Input = { sourceNode: WorkflowNode }
type Versions = Map<string, NodeResultVersions>
type Reference = GenerationRecipe['inputs'][number]

function revision(node: WorkflowNode, version?: ResultVersion) {
  // References keep their identity across ZIP URL rewrites. Replacements get a new revision.
  if (version?.recipe?.id) return version.recipe.id
  return JSON.stringify([node.data.mediaRevision ?? node.id, version?.createdAt ?? '', version?.model ?? ''])
}

function captureInputs(sources: Input[], kind: Reference['kind'], versions: Versions, viewed = false) {
  return sources.map(({ sourceNode }) => {
    const group = versions.get(sourceNode.id)
    const index = group ? (viewed ? group.viewedIndex : group.outputIndex) : -1
    const item = group?.items[index]
    const key = revision(sourceNode, item)
    // Two identical legacy timestamps could later become one after a deletion.
    const ambiguous = item && !item.recipe && group?.items.some((other, i) =>
      i !== index && revision(sourceNode, other) === key)
    return {
      kind, nodeId: sourceNode.id, revision: ambiguous ? '' : key,
      ...(item && { version: index + 1 }),
    }
  })
}

function mentions(node: WorkflowNode) {
  return node.data.promptMentions?.map(({ token, kind, nodeId, label }) => ({ token, kind, nodeId, label }))
}

export function imageGenerationRecipe(node: WorkflowNode, provider: GenerationRecipe['provider'],
  imageSize: Data['imageSize'], lightDirection: Data['lightDirection'], images: Input[], versions: Versions,
  useViewedVersion = false): GenerationRecipe {
  return {
    id: assistantId(), provider, imageSize,
    transparentBackground: !!node.data.transparentBackground,
    followReferenceSize: !!node.data.followReferenceSize,
    lightDirection: lightDirection && { enabled: lightDirection.enabled, x: lightDirection.x, y: lightDirection.y },
    inputs: captureInputs(images, 'image', versions, useViewedVersion),
    promptMentions: mentions(node),
  }
}

export function videoGenerationRecipe(node: WorkflowNode, resolution: Data['videoResolution'], duration: number,
  images: Input[], videos: Input[], versions: Versions, draft: boolean): GenerationRecipe {
  return {
    id: assistantId(), provider: 'apimart', videoResolution: draft ? '480p' : resolution,
    videoDuration: duration, seedanceDraft: draft, promptMentions: mentions(node),
    inputs: [...captureInputs(images, 'image', versions), ...captureInputs(videos, 'video', versions)],
  }
}

type Resolved = { source: WorkflowNode; handle: string; snapshot?: ResultVersion; version?: number }

// Ports are compacted automatically on the canvas. Never shift a later reference into a missing slot.
export function resolveRecipeInputs(recipe: GenerationRecipe, nodes: WorkflowNode[], versions: Versions) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const resolved: Resolved[] = []
  const missing: string[] = []
  const slots = { image: 0, video: 0 }
  for (const input of recipe.inputs) {
    const slot = ++slots[input.kind]
    const handle = input.kind + '-' + slot
    const source = byId.get(input.nodeId)
    const group = versions.get(input.nodeId)
    if (source && input.version && group) {
      const matches = group.items.filter(item => item.type === input.kind && revision(source, item) === input.revision)
      // Ambiguous legacy records (e.g. duplicate timestamps) cannot be safely reconnected.
      if (matches.length === 1) {
        const item = matches[0]
        const active = source.data.status !== 'generating' && group.items[group.outputIndex] === item &&
          (input.kind === 'image' ? source.data.imageUrl : source.data.videoUrl) === item.url
        resolved.push({ source, handle, snapshot: active ? undefined : item, version: input.version })
        continue
      }
    } else if (source && source.data.status !== 'generating' && !input.version && revision(source) === input.revision &&
      (input.kind === 'image' ? source.data.imageUrl : source.data.videoUrl)) {
      resolved.push({ source, handle })
      continue
    }
    missing.push((input.kind === 'video' ? '视频 ' : '图片 ') + slot + (input.version ? ' V' + input.version : ''))
  }
  return { inputs: missing.length ? [] : resolved, missing }
}
