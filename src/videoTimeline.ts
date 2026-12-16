type Segment = { start: number; end: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

// A 0.1 s grid for manual timecodes. Pointer drags snap to whole seconds by default.
export function selectionAt(duration: number, start = 0, end = 3): Segment {
  const limit = Math.max(0, Math.floor(duration * 10 + 1e-6))
  const left = clamp(Math.round(start * 10), 0, Math.max(0, limit - 10))
  const right = clamp(Math.round(end * 10), left + 10, Math.min(limit, left + 300))
  return { start: left / 10, end: right / 10 }
}

export function adjustSelection(range: Segment, part: 'start' | 'end' | 'move', time: number, duration: number): Segment {
  if (!Number.isFinite(time)) return range
  if (part === 'start') return selectionAt(duration, clamp(time, range.end - 30, range.end - 1), range.end)
  if (part === 'end') return selectionAt(duration, range.start, time)
  const width = range.end - range.start
  const start = clamp(time, 0, Math.floor(duration * 10 + 1e-6) / 10 - width)
  return selectionAt(duration, start, start + width)
}

export function timelineClock(seconds: number) {
  const ticks = Math.round(seconds * 10)
  const pad = (n: number) => String(n).padStart(2, '0')
  return pad(Math.floor(ticks / 600)) + ':' + pad(Math.floor(ticks / 10) % 60) + '.' + (ticks % 10)
}
