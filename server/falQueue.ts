export class FalQueueError extends Error {
  readonly statusCode: number
  constructor(message: string, statusCode = 400) { super(message); this.statusCode = statusCode }
}

export function falKey(value: unknown) {
  const supplied = typeof value === 'string' ? value.trim() : ''
  const key = (supplied || process.env.FAL_KEY || '').trim().replace(/^(?:Authorization\s*:\s*)?Key\s+/i, '').trim()
  if (!key) throw new FalQueueError('请在顶部 API 设置 → fal 专项服务填写 fal API Key。', 401)
  if (key.length > 512 || /[\r\n]/.test(key)) throw new FalQueueError('fal API Key 格式不正确。')
  return key
}

export function falTaskId(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,160}$/.test(value)) throw new FalQueueError('fal 任务编号无效。')
  return value
}

// The model path comes from a server allowlist. Tracking uses the owner/app queue
// even when submission uses a nested endpoint such as /sunburst/edit.
export async function falQueueRequest(fetchUpstream: (url: string, init?: RequestInit) => Promise<Response>, modelPath: string, key: string, operation: string, body?: unknown) {
  const base = operation ? modelPath.split('/').slice(0, 2).join('/') : modelPath
  const request = (path: string) => fetchUpstream(`https://queue.fal.run/${path}${operation}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error', signal: AbortSignal.timeout(60_000),
  })
  let response = await request(base)
  if (operation && body === undefined && response.status === 404 && modelPath.startsWith('google/nano-banana-3/')) {
    await response.body?.cancel()
    response = await request(modelPath)
  }
  const data = await response.json().catch(() => null) as Record<string, unknown> | null
  if (response.status === 401) throw new FalQueueError('fal 身份验证失败，请在顶部 API 设置 → fal 专项服务更新密钥。', 401)
  if (response.status === 403) throw new FalQueueError('fal 拒绝访问，请检查该密钥的调用权限和账户状态。', 403)
  if (!response.ok || data?.error) {
    const detail = data?.detail || data?.error
    const message = Array.isArray(detail) ? detail.map(item => item?.msg).filter(Boolean).join('，') : detail
    const safe = typeof message === 'string' && message ? message.split(key).join('[redacted]').slice(0, 500) : `fal 请求失败（${response.status}）。`
    throw new FalQueueError(safe, response.ok ? 502 : response.status)
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new FalQueueError('fal 返回了无效数据。', 502)
  return data
}
