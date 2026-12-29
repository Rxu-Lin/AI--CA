import { falRequest } from './falClient.ts'
import { waitForGenerationTask, type TaskTracking } from './generationTaskRecovery.ts'

type FalImageInput = {
  prompt: string
  model: string
  size: string
  imageSize: string
  referenceImageUrls: string[]
  maskUrl?: string
  background?: 'transparent'
}

export async function requestFalImage(input: FalImageInput, tracking?: TaskTracking) {
  const { requestId } = await falRequest<{ requestId: string }>('/api/fal/images/submit', input, 150_000, '提交 fal 生图失败', tracking?.signal)
  if (!requestId) throw new Error('fal 未返回任务编号。')
  tracking?.accepted(requestId)
  try {
    return await waitForGenerationTask({ mode: 'fal', model: input.model, requestId, edit: input.referenceImageUrls.length > 0 }, undefined, tracking?.signal)
  } catch (error) {
    if (tracking) throw error
    throw new Error(`${error instanceof Error ? error.message : '读取 fal 生成任务失败'}（fal 任务 ${requestId}）`)
  }
}
