import type { OpenAIImageInput } from './openAIImages.ts'

const headers = { 'X-Canvas-Request': 'openai', 'Content-Type': 'application/json' }
export const openAISessionChanged = 'canvas-openai-session'

export async function openAISession(action: 'GET' | 'POST' | 'DELETE', key = '', signal?: AbortSignal) {
  const response = await fetch('/api/openai/session', {
    method: action, cache: 'no-store', redirect: 'error',
    signal,
    headers: action === 'POST' ? { ...headers, Authorization: 'Bearer ' + key } : headers,
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || typeof result?.configured !== 'boolean') throw new Error(result?.error || '无法读取 OpenAI 会话，请检查画布服务。')
  if (action !== 'GET') window.dispatchEvent(new CustomEvent(openAISessionChanged, { detail: result.configured }))
  return result.configured as boolean
}

export async function requestOpenAIImage(input: OpenAIImageInput, signal?: AbortSignal): Promise<string> {
  const response = await fetch('/api/openai/images', {
    method: 'POST', headers, redirect: 'error', body: JSON.stringify(input), signal,
  }).catch(error => {
    if (signal?.aborted) throw error
    throw new Error('与画布服务的连接已中断，请先在 OpenAI 控制台核对用量，避免重复生成。')
  })
  if (response.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event(openAISessionChanged))
  const result = await response.json().catch(() => null)
  if (!response.ok || !result?.imageUrl?.startsWith('data:image/png;base64,')) {
    throw Object.assign(new Error(result?.error || 'OpenAI 生成失败（' + response.status + '），请检查画布服务。'), { status: response.status })
  }
  return result.imageUrl
}
