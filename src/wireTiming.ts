const flowPlaybackRate = 0.7
export const dragTravelMs = 920 / flowPlaybackRate
export const beatMs = 2200 / flowPlaybackRate

export function loopTravelMs(span: number) {
  const normalDuration = Math.max(620, Math.min(1460, span / 0.27))
  return normalDuration / flowPlaybackRate
}

/** Keep the preview's progress when the permanent edge takes over, up to the moment of arrival. */
export function settleWireDrag(startedAt: number | null) {
  return startedAt === null ? undefined : Math.max(startedAt, performance.now() - dragTravelMs)
}
