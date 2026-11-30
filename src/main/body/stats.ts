import type { Mood, Stats } from '../../shared/types'

/** A new cat: fed, rested, and not sure about you yet. */
export const START_STATS: Stats = { hunger: 25, energy: 80, affection: 55 }

/** How much effort each thing the cat does takes. */
export type Activity = 'rest' | 'active' | 'busy' | 'sleep'

/** Change per minute. */
const PER_MIN: Record<Activity, Stats> = {
  rest: { hunger: 0.14, energy: -0.6, affection: -0.04 },
  active: { hunger: 0.18, energy: -1.5, affection: -0.04 },
  busy: { hunger: 0.25, energy: -3.5, affection: -0.04 },
  sleep: { hunger: 0.08, energy: 6, affection: 0 }
}

/** Stats after `minutes` of doing one kind of thing. */
export function drift(s: Stats, minutes: number, a: Activity): Stats {
  if (minutes <= 0) return s
  const r = PER_MIN[a]
  const grumpy = s.hunger > 80 ? -0.06 : 0 // a starving cat stops liking you
  return clampStats({
    hunger: s.hunger + r.hunger * minutes,
    energy: s.energy + r.energy * minutes,
    affection: s.affection + (r.affection + grumpy) * minutes
  })
}

/** While the PC was off the cat slept, got hungry, and missed you a little. Capped at 12 hours. */
export function whileAway(s: Stats, minutes: number): Stats {
  const m = Math.min(Math.max(minutes, 0), 12 * 60)
  return clampStats({
    hunger: s.hunger + 0.08 * m,
    energy: m > 60 ? 100 : s.energy + 6 * m,
    affection: s.affection - 0.02 * m
  })
}

export function change(s: Stats, d: Partial<Stats>): Stats {
  return clampStats({
    hunger: s.hunger + (d.hunger ?? 0),
    energy: s.energy + (d.energy ?? 0),
    affection: s.affection + (d.affection ?? 0)
  })
}

/** One word for how it feels. Phase 3's AI soul will decide this; for now it follows the stats. */
export function moodOf(s: Stats): Mood {
  if (s.affection < 25) return 'sulky'
  if (s.hunger > 70) return 'hungry'
  if (s.energy < 25) return 'sleepy'
  if (s.affection > 75) return 'clingy'
  if (s.energy > 70) return 'playful'
  if (s.affection > 55) return 'happy'
  return 'content'
}

export function clampStats(s: Stats): Stats {
  const c = (v: number): number => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 100) : 50)
  return { hunger: c(s.hunger), energy: c(s.energy), affection: c(s.affection) }
}
