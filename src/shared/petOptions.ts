import type { PetProfile } from './types'

// The choices in "Meet your pet". Shared by the window (to show them) and the main process
// (to check them), so neither can drift from the other.

export const TRAITS = [
  'clingy',
  'lazy',
  'sassy',
  'chaotic',
  'shy',
  'dramatic',
  'curious',
  'gentle',
  'greedy',
  'brave',
  'grumpy',
  'silly'
] as const

export const LIKES = [
  'treats',
  'naps',
  'boxes',
  'sunbeams',
  'chasing things',
  'being petted',
  'watching birds',
  'knocking things over',
  'warm laptops',
  'keyboards'
] as const

export const DISLIKES = [
  'baths',
  'loud noises',
  'being ignored',
  'the vacuum',
  'being picked up',
  'mornings',
  'closed doors',
  'cold floors'
] as const

export const ACTIVITIES = [
  'coding',
  'school',
  'work',
  'gaming',
  'design',
  'browsing',
  'videos',
  'chatting',
  'writing'
] as const

export const SCHEDULE = ['mornings', 'afternoons', 'evenings', 'late nights'] as const

export const REASONS = [
  'company while I work',
  'reminders to rest and sleep',
  'someone to talk to',
  'cheering me up',
  'just for fun'
] as const

/** How many picks each list allows: [at least, at most]. */
export const PICKS = {
  traits: [1, 4],
  likes: [1, 4],
  dislikes: [1, 3],
  activities: [1, 4],
  schedule: [1, 4],
  reasons: [1, 5]
} as const

export const DESCRIPTION_MIN = 12
export const DESCRIPTION_MAX = 240

export type ProfileField = keyof PetProfile

/** What is still missing, field by field. Empty when the answers are complete. */
export function profileProblems(p: PetProfile): Partial<Record<ProfileField, string>> {
  const out: Partial<Record<ProfileField, string>> = {}
  if (!p.name.trim()) out.name = 'Give your pet a name.'
  if (p.description.trim().length < DESCRIPTION_MIN)
    out.description = `Write at least ${DESCRIPTION_MIN} characters about ${p.name.trim() || 'your pet'}.`
  if (!p.callsMe.trim()) out.callsMe = 'Tell your pet what to call you.'
  for (const [field, [min]] of Object.entries(PICKS) as [
    keyof typeof PICKS,
    readonly [number, number]
  ][])
    if (p[field].length < min) out[field] = 'Pick at least one.'
  return out
}
