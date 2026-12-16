import type { Point, Rect } from './layerLayout.ts'

type Size = Pick<Rect, 'width' | 'height'>
const sideAngle = 50
export const layerHorizon = 0.58

export function layerStackCamera(paper: Size, viewport: Size, count: number, depth: number, exploded: boolean) {
  const radians = sideAngle * Math.PI / 180
  const sin = Math.sin(radians), cos = Math.cos(radians)
  const halfWidth = paper.width / 2
  // The front sheet's near edge has twice the apparent height of its far edge.
  const distance = Math.max(1, 3 * halfWidth * sin)
  if (!exploded) return { yaw: 0, distance, spacing: 0, scale: 1, x: 0, y: 0 }

  // Anchor the front sheet at z=0. Every other sheet retreats from the camera.
  // The projected corners of the first and last sheets contain the entire stack.
  const back = -(count - 1) * depth
  let left = Infinity, right = -Infinity, maxMagnification = 0
  for (const z of [back, 0]) {
    for (const x of [-halfWidth, halfWidth]) {
      const magnification = distance / (distance + x * sin - z * cos)
      const screenX = (x * cos + z * sin) * magnification
      left = Math.min(left, screenX)
      right = Math.max(right, screenX)
      maxMagnification = Math.max(maxMagnification, magnification)
    }
  }
  const height = paper.height * maxMagnification
  const scale = Math.min(1, .92 * Math.max(1, viewport.width) / (right - left), .92 * Math.max(1, viewport.height) / height)
  return {
    yaw: sideAngle, distance, spacing: depth, scale,
    x: -(left + right) * scale / 2,
    y: (.5 - layerHorizon) * (paper.height - height * scale),
  }
}

type PlaneMatrix = Pick<DOMMatrixReadOnly, 'm11' | 'm12' | 'm14' | 'm22' | 'm41' | 'm42' | 'm44'>

// Intersect the screen point with an upright, Y-rotated sheet at local z=0.
// Homogeneous w depends on x, so the near and far edges have different pixel scales.
export function unprojectLayerPoint(m: PlaneMatrix, screen: Point): Point | undefined {
  const divisor = m.m11 - screen.x * m.m14
  if (Math.abs(divisor) < 1e-8 || !m.m22) return
  const x = (screen.x * m.m44 - m.m41) / divisor
  const w = m.m14 * x + m.m44
  if (w <= 0) return
  return { x, y: (screen.y * w - m.m12 * x - m.m42) / m.m22 }
}
