// In and out points in the uncut recording. The animation and captions
// use the same source clock as Web Audio, including after pause or rejoin.
export const cuts = [
  { at: 0, from: 1.58, to: 5 },
  { at: 3.49, from: 7.25, to: 10.01 },
  { at: 6.32, from: 11.62, to: 17.57 },
] as const
export const SHOW_SECONDS = 12.4

export function sourceTime(elapsed: number) {
  const cut = cuts.findLast(c => c.at <= elapsed) ?? cuts[0]
  return Math.min(cut.to, cut.from + (elapsed - cut.at))
}
