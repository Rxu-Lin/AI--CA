type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

export function versionMenuPlacement(anchor: Bounds, canvas: Bounds, contentHeight: number) {
  const width = Math.min(380, canvas.right - canvas.left - 24)
  const left = Math.max(canvas.left + 12, Math.min(anchor.left, canvas.right - width - 12))
  const above = anchor.top - canvas.top - 18
  const below = canvas.bottom - anchor.bottom - 18
  const maxHeight = Math.min(320, Math.max(above, below))
  const down = above < Math.min(contentHeight, maxHeight) && below > above
  return { width, offset: left - anchor.left, down, maxHeight: Math.max(0, Math.min(320, down ? below : above)) }
}

// Only subscribe while a version menu is open. The canvas can zoom or pan under the menu.
export function positionVersionMenu(menu: HTMLDivElement | null) {
  const trigger = menu?.parentElement
  const flow = trigger?.closest('.react-flow')
  if (!menu || !trigger || !flow) return
  const place = () => {
    const next = versionMenuPlacement(trigger.getBoundingClientRect(), flow.getBoundingClientRect(), menu.scrollHeight + 2)
    menu.style.width = next.width + 'px'
    menu.style.setProperty('--version-shift', next.offset + 'px')
    menu.style.maxHeight = next.maxHeight + 'px'
    menu.classList.toggle('opens-down', next.down)
  }
  place()
  const resize = new ResizeObserver(place)
  resize.observe(flow)
  resize.observe(trigger)
  const move = new MutationObserver(place)
  for (const target of [trigger.closest('.react-flow__node'), trigger.closest('.react-flow__viewport')]) {
    if (target) move.observe(target, { attributes: true, attributeFilter: ['style'] })
  }
  return () => { resize.disconnect(); move.disconnect() }
}
