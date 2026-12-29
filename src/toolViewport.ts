import type { Viewport } from '@xyflow/react'

type Bounds = { left: number; top: number; width: number; height: number }
type Box = Pick<Bounds, 'width' | 'height'>

// Toolbars are in screen pixels. Only the card and its position scale with the graph.
export function frameActiveTools(current: Viewport, canvas: Bounds, card: Bounds, panel?: Box, tools?: Box,
  starter?: { reference: Bounds; rail: number }): Viewport | undefined {
  if (!canvas.width || !canvas.height || !card.height || !(current.zoom > 0)) return
  const width = card.width / current.zoom
  const height = card.height / current.zoom
  const x = card.left - canvas.left + card.width / 2
  const y = card.top - canvas.top
  let top = tools ? tools.height + 19 : 12
  const bottom = 76 + (panel ? panel.height + 12 : 0)
  let zoom = Math.max(.12, Math.min(current.zoom, (canvas.width - 28) / width, (canvas.height - top - bottom) / height))
  let preferredX = x
  let preferredY = y
  if (starter) {
    // Only the initial two-node workflow is centred. A normal edit should keep the current view.
    const leftSpan = (card.left + card.width / 2 - starter.reference.left) / current.zoom
    const rise = Math.max(0, (card.top - starter.reference.top) / current.zoom)
    const halfPanel = Math.max(panel?.width || 0, tools?.width || 0) / 2
    const available = canvas.width - starter.rail - 24
    zoom = Math.max(.12, Math.min(zoom, (canvas.height - 12 - bottom) / (height + rise),
      available / (leftSpan + width / 2), (available - halfPanel) / leftSpan))
    top = Math.max(top, 12 + rise * zoom)
    const right = Math.max(halfPanel, width * zoom / 2)
    preferredX = starter.rail + 12 + (available + Math.max(leftSpan * zoom, right) - right) / 2
    preferredY = (top + canvas.height - bottom - height * zoom) / 2
  }
  const margin = Math.max(width * zoom, panel?.width || 0, tools?.width || 0) / 2 + 12
  const center = margin * 2 > canvas.width ? canvas.width / 2 : Math.min(Math.max(margin, preferredX), canvas.width - margin)
  const nextTop = Math.min(Math.max(preferredY, top), canvas.height - bottom - height * zoom)
  if (Math.abs(zoom - current.zoom) < .0005 && Math.abs(x - center) < 1 && Math.abs(y - nextTop) < 1) return
  return { zoom, x: center - (x - current.x) * zoom / current.zoom, y: nextTop - (y - current.y) * zoom / current.zoom }
}
