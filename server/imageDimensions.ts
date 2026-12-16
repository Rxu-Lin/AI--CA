// Resolution tiers are pixel budgets. GPT images must also respect the edge and aspect limits.
export function imagePixelSize(ratio: number, resolution: string, gpt: boolean) {
  const limit = gpt ? 3 : 16
  const aspect = Math.min(limit, Math.max(1 / limit, ratio))
  const pixels = Math.min((parseFloat(resolution) * 1024) ** 2, gpt ? 8_294_400 : Infinity)
  const height = Math.sqrt(pixels / aspect)
  const width = height * aspect
  const scale = gpt ? Math.min(1, 3840 / Math.max(width, height)) : 1
  const dimension = (n: number) => Math.max(16, Math.floor(n * scale / 16 + 1e-8) * 16)
  const w = dimension(width), h = dimension(height)
  return { width: Math.min(w, limit * h), height: Math.min(h, limit * w) }
}
