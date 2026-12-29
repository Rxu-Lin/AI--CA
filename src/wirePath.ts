import { getBezierPath, type GetBezierPathParams } from '@xyflow/react'

// Canvas units, shared with the input labels. The last segment runs below the
// entire icon and text, including the widest two-digit input numbers.
const labelRun = 105

export function wirePath(ports: GetBezierPathParams, straight = true): [string, number, number] {
  const { sourceX: x, sourceY: y, targetX: X, targetY: Y, sourcePosition, targetPosition } = ports
  if (!straight || (sourcePosition && sourcePosition !== 'right') || (targetPosition && targetPosition !== 'left')) {
    const [path, cx, cy] = getBezierPath(ports)
    return [path, cx, cy]
  }

  const dx = X - x
  const dy = Y - y
  if (dx < 36) {
    // Stacked or reversed cards need room to turn at both ends. Give even
    // aligned ports a visible loop instead of tracing the same line twice.
    const bridge = Math.abs(dy) >= 96 ? (y + Y) / 2 : Math.max(y, Y) + 48
    const join = X - labelRun
    const reach = Math.max(44, Math.min(110, Math.abs(dy) / 3))
    const path = `M${x} ${y} C${x + reach} ${y} ${x + reach} ${bridge} ${x} ${bridge}` +
      ` H${join} C${join - reach} ${bridge} ${join - reach} ${Y} ${join} ${Y} H${X}`
    return [path, join - reach * .75, (bridge + Y) / 2]
  }

  const minBend = Math.max(16, 40 - Math.abs(dy))
  const run = Math.min(labelRun, Math.max(0, dx - minBend))
  const join = X - run
  const reach = (join - x) * .48
  const cx = (x + join) / 2
  const cy = (y + Y) / 2
  if (X - cx < labelRun + 10 && cy < Y + 6 && cy > Y - 40) {
    // In a tight horizontal gap the disconnect button would cover the label.
    // Give it a shallow dip with a horizontal tangent on either side.
    const drop = Y + 6
    const path = `M${x} ${y} C${x + reach / 2} ${y} ${cx - reach / 2} ${drop} ${cx} ${drop}` +
      ` S${join - reach / 2} ${Y} ${join} ${Y} H${X}`
    return [path, cx, drop]
  }

  const path = `M${x} ${y} C${x + reach} ${y} ${join - reach} ${Y} ${join} ${Y} H${X}`
  // Symmetric cubic controls put this point exactly on the curve at t = 0.5.
  return [path, cx, cy]
}
