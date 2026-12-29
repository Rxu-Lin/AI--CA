import type { NodeResultVersions } from './resultVersions'

export type ComparisonPair = [number, number]

/** Prefer the committed output as A when a different version is under review. */
export function initialComparison({ items, outputIndex, viewedIndex }: NodeResultVersions): ComparisonPair {
  const a = outputIndex !== viewedIndex && items[outputIndex] ? outputIndex : viewedIndex > 0 ? viewedIndex - 1 : 1
  return [a, viewedIndex]
}

export function selectComparison(pair: ComparisonPair, side: number, index: number): ComparisonPair {
  if (pair[1 - side] === index) return [pair[1], pair[0]]
  return side === 0 ? [index, pair[1]] : [pair[0], index]
}

// A view is centered on normalized image coordinates, independent of both panels' dimensions.
export const fitView = { x: 0.5, y: 0.5, scale: 1 }
export type ComparisonView = typeof fitView
export const maxZoom = 8

function clampView(scale: number, x: number, y: number) {
  const inset = 0.5 / scale
  const clamp = (value: number) => Math.max(inset, Math.min(1 - inset, value))
  return { scale, x: clamp(x), y: clamp(y) }
}

export function zoomView(view: ComparisonView, factor: number, point: { x: number; y: number } = view) {
  const scale = Math.min(maxZoom, Math.max(1, view.scale * factor))
  const ratio = view.scale / scale
  return clampView(scale, point.x + ratio * (view.x - point.x), point.y + ratio * (view.y - point.y))
}

export function panView(view: ComparisonView, dx: number, dy: number) {
  return clampView(view.scale, view.x - dx, view.y - dy)
}

/** One transport owns both players. Changing either pane resets the retained video too. */
export function linkComparisonPlayers(a: HTMLVideoElement, b: HTMLVideoElement, callbacks: {
  duration: (seconds: number) => void
  time: (seconds: number) => void
  stopped: () => void
}) {
  let end = 0
  const measure = () => {
    const seconds = Math.min(a.duration, b.duration)
    end = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
    callbacks.duration(end)
  }
  const stop = () => {
    a.pause()
    b.pause()
    callbacks.stopped()
  }
  const sync = () => {
    callbacks.time(Math.min(a.currentTime, end))
    if (!end || a.paused || b.paused || a.seeking || b.seeking) return
    if (a.currentTime >= end) stop()
    else if (Math.abs(b.currentTime - a.currentTime) > .12) b.currentTime = a.currentTime
  }
  const unavailable = () => { stop(); callbacks.duration(0) }
  measure()
  a.addEventListener('timeupdate', sync)
  for (const video of [a, b]) {
    if (video.currentTime) video.currentTime = 0
    video.addEventListener('durationchange', measure)
    video.addEventListener('ended', stop)
    video.addEventListener('error', unavailable)
  }
  return () => {
    a.removeEventListener('timeupdate', sync)
    for (const video of [a, b]) {
      video.removeEventListener('durationchange', measure)
      video.removeEventListener('ended', stop)
      video.removeEventListener('error', unavailable)
      video.pause()
    }
  }
}
