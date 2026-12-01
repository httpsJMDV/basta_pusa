import { ACHIEVEMENTS } from './achievements'

// The cat's looks: the same pixel cat in different outfits, each its own sprite sheet (listed
// under "skins" in the pet's config.json). The first few are always there; the rest the cat
// earns itself (src/shared/achievements.ts). 'seasonal' picks one by the date (Philippine
// seasons: summer is March-May).

export interface SkinInfo {
  id: string
  label: string
  /** The achievement that unlocks it; none for the ones always there. */
  achievement?: string
}

export const BASE_SKINS: SkinInfo[] = [
  { id: 'classic', label: 'Classic orange' },
  { id: 'seasonal', label: 'Seasonal (changes by date)' },
  { id: 'christmas', label: 'Christmas' },
  { id: 'halloween', label: 'Halloween (black cat)' },
  { id: 'valentine', label: "Valentine's (white cat)" },
  { id: 'summer', label: 'Summer' }
]

export const SKINS: SkinInfo[] = [
  ...BASE_SKINS,
  ...ACHIEVEMENTS.map((a) => ({ id: a.skin, label: a.skinLabel, achievement: a.id }))
]

/** A skin name, or 'seasonal'. */
export type SkinChoice = string
/** A skin that is actually drawn ('seasonal' resolved). */
export type SkinId = string

export function isSkinChoice(v: unknown): v is SkinChoice {
  return typeof v === 'string' && SKINS.some((s) => s.id === v)
}

/** The skin for a date: Christmas in December, Halloween in October, and so on. */
export function seasonalSkin(d: Date): SkinId {
  const m = d.getMonth() + 1
  const day = d.getDate()
  if (m === 12 || (m === 1 && day <= 6)) return 'christmas' // until Three Kings
  if (m === 10 || (m === 11 && day <= 2)) return 'halloween' // through Undas
  if (m === 2 && day <= 15) return 'valentine'
  if (m >= 3 && m <= 5) return 'summer'
  return 'classic'
}

export function resolveSkin(choice: SkinChoice, now: Date): SkinId {
  return choice === 'seasonal' ? seasonalSkin(now) : choice
}
