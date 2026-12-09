import { FalHttpError, falRequest } from './falClient.ts'

type FalImageInput = {
  prompt: string
  model: string
  size: string
  imageSize: string
  referenceImageUrls: string[]
  maskUrl?: string
  background?: 'transparent'
}

async function readFalImageTask<T>(operation: 'status' | 'result', task: { model: string; requestId: string; edit?: boolean }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await falRequest<T>(`/api/fal/images/${operation}`, task, 70_000, '读取 fal 生成任务失败')
    } catch (error) {
      const transient = error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError')
        || (error instanceof FalHttpError && [429, 502, 503, 504].includes(error.status))
      if (!transient || attempt >= 2) throw error
      await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)))
    }
  }
}

export async function requestFalImage(input: FalImageInput) {
  const { requestId } = await falRequest<{ requestId: string }>('/api/fal/images/submit', input, 150_000, '提交 fal 生图失败')
  const task = { model: input.model, requestId, edit: input.referenceImageUrls.length > 0 }
  const deadline = Date.now() + 20 * 60_000
  try {
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2000))
      const { status } = await readFalImageTask<{ status: string }>('status', task)
      if (status === 'COMPLETED') {
        const { imageUrl } = await readFalImageTask<{ imageUrl: string }>('result', task)
        return imageUrl
      }
    }
    throw new Error('等待 fal 生成超时，可在 fal 请求记录查看进度。')
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : '读取 fal 生成任务失败'}（fal 任务 ${requestId}）`)
  }
}
