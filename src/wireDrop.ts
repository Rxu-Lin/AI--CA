import type { Edge } from '@xyflow/react'
import type { WorkflowNode } from './App'

export type WirePair = Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>
type Port = { type: 'source' | 'target'; nodeId: string; id?: string | null }
type NodeData = WorkflowNode['data']

export function wirePair(from: Port, to: Port): WirePair | null {
  if (from.type === to.type) return null
  const [output, input] = from.type === 'source' ? [from, to] : [to, from]
  return { source: output.nodeId, sourceHandle: output.id, target: input.nodeId, targetHandle: input.id }
}

export function wireInputError(
  target: NodeData,
  handle: string | null | undefined,
  incoming: WirePair[],
) {
  if (target.kind === 'video' && target.seedanceEditNode) return '此视频使用编辑时的原片，无法更换输入。'
  if (target.kind === 'outpaint' && (target.outpaintJob || target.outpaintGeneratedUrl || target.status === 'generating')) {
    return '请先完成当前扩图任务。'
  }
  if (incoming.some(edge => edge.targetHandle === handle)) return '该接口已有连线，请先断开再连接。'
  return null
}

export function wireError(
  connection: WirePair,
  source: NodeData | undefined,
  target: NodeData | undefined,
  incoming: WirePair[],
  media: 'image' | 'video' | null,
) {
  if (!source || !target || source.kind === 'group') return '请连接有效的素材节点。'
  if (connection.source === connection.target) return '无法连接到同一节点。'
  if (source.kind === 'prompt' || connection.targetHandle === 'prompt') return '提示词请直接填写在生成框下方。'
  if (!media || (media === 'video' && target.kind !== 'video')) return '请选择有效的输入接口。'
  if (source.kind === 'outpaint' && !source.imageUrl) return '请先完成扩图，再从右侧拖出连线。'
  const video = source.kind === 'video' || source.kind === 'video-reference'
  if (media === 'image' && video) return '视频请连接到 Video 输入。'
  if (media === 'video' && !video) return 'Video 输入仅支持参考视频节点或已生成的视频。'
  if (incoming.some(edge => edge.source === connection.source)) return '当前生成框已连接该素材。'
  return wireInputError(target, connection.targetHandle, incoming)
}
