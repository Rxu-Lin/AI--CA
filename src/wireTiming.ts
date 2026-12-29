export const dragTravelMs = 870

// Match the preview's 150 units/second cycle, with a pause after each pass.
export function loopTravelMs(length: number) {
  return Math.min(4400, Math.max(3000, length / .15))
}

export function settleWireDrag(startedAt: number | null) {
  return startedAt === null ? undefined : Math.max(startedAt, performance.now() - dragTravelMs)
}
