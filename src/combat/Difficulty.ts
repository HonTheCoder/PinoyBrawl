export const levels = ['Easy', 'Normal', 'Hard'] as const
export type Difficulty = typeof levels[number]

// Delays are decisions in 60 Hz simulation ticks, never fighter stats.
export const tactics = {
  Easy:   { reaction: 22, grabRead: 25, grabRest: 210, pause: 28, combos: 1, seek: 4.6, pickup: 57, lead: .04, weaponPause: 26 },
  Normal: { reaction: 12, grabRead: 15, grabRest: 138, pause: 0, combos: 3, seek: 7.4, pickup: 37, lead: .19, weaponPause: 0 },
  Hard:   { reaction: 8, grabRead: 9, grabRest: 98, pause: -9, combos: 3, seek: 8.1, pickup: 26, lead: .27, weaponPause: -9 },
} as const
