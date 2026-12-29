export type PriceSpec = { model: string; resolution: string; duration?: number; size?: string }
export type PriceReader = (spec: PriceSpec, signal: AbortSignal) => Promise<string>

export async function readQuote(spec: PriceSpec, signal: AbortSignal, key: string) {
  const res = await fetch('/api/generation/quote', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(spec), signal,
  })
  if (res.status === 401) return '请检查 API Key'
  if (!res.ok) throw new Error()
  const payload = await res.json()
  if (payload.variable) return '按实际用量结算'
  if (!Number.isFinite(payload.usd) || payload.usd < 0) throw new Error()
  return '预估 ' + (payload.usd > 0 && payload.usd < .000001 ? '< $0.000001'
    : payload.usd.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 }))
}
