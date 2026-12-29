import { useEffect, useRef, useState } from 'react'

import type { PriceSpec, PriceReader } from './readGenerationQuote'

type Props = {
  provider?: string
  name: string
  spec: PriceSpec
  read?: PriceReader
}

export default function GenerationCost({ provider, name, spec, read }: Props) {
  const job = useRef<AbortController | null>(null)
  const [status, setStatus] = useState('')
  useEffect(() => () => job.current?.abort(), [])
  const video = spec.duration !== undefined
  if (provider === 'mock' && !video) return <div className="generation-cost">本地模拟 · 不产生 API 费用</div>
  const api = video || provider === 'apimart' ? 'API Mart' : provider === 'openai' ? 'OpenAI' : 'fal'
  const label = [api, name, spec.resolution, video ? spec.duration + ' 秒' : '1 次生成'].join(' · ')
  async function check() {
    if (!read || job.current) return
    const request = new AbortController()
    job.current = request
    setStatus('查询中…')
    try {
      const result = await read(spec, request.signal)
      if (!request.signal.aborted) setStatus(result)
    } catch {
      if (!request.signal.aborted) setStatus('报价暂不可用 · 重试')
    } finally { job.current = null }
  }
  return <div className="generation-cost">
    <span title={label}>{label}</span>
    {read ? <button type="button" onClick={check} disabled={status === '查询中…'}
      title="查询 API Mart 账户报价。只发送模型和规格，实际费用以账单为准" aria-live="polite">
      {status || '查询预估费用'}
    </button> : <span>{video && provider !== 'apimart' ? '请切换至 API Mart' : '以服务商账单为准'}</span>}
  </div>
}
