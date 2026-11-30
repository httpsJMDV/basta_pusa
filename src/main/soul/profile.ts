import type { Age, Annoyance, Gender, PetProfile, SoulCard } from '../../shared/types'
import {
  ACTIVITIES,
  DESCRIPTION_MAX,
  DISLIKES,
  LIKES,
  PICKS,
  REASONS,
  SCHEDULE,
  TRAITS
} from '../../shared/petOptions'
import { isCatSpeak } from './speech'
import { cleanText } from './text'

/** Used before the setup is done and to fill gaps; never shown as JM's own answers. */
export const DEFAULT_PROFILE: PetProfile = {
  name: 'Mingming',
  gender: 'secret',
  age: 'adult',
  species: 'cat',
  traits: ['curious', 'clingy'],
  description: 'A curious cat who wants attention but pretends not to.',
  likes: ['naps', 'being petted'],
  dislikes: ['being ignored'],
  callsMe: 'JM',
  activities: ['work'],
  schedule: ['evenings'],
  reasons: ['company while I work'],
  reasonNote: '',
  annoyance: 'medium'
}

const GENDERS: Gender[] = ['boy', 'girl', 'secret']
const AGES: Age[] = ['kitten', 'adult', 'senior']
const ANNOYANCE: Annoyance[] = ['mild', 'medium', 'chaos']

const text = cleanText

function list(v: unknown, allowed: readonly string[], max: number): string[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((x): x is string => allowed.includes(x as string)))].slice(0, max)
}

/** Cleans answers from the setup window. Unknown choices are dropped; nothing is invented. */
export function sanitizeProfile(input: unknown): PetProfile {
  const p = (input ?? {}) as Record<string, unknown>
  return {
    name: text(p.name, 24),
    gender: GENDERS.includes(p.gender as Gender) ? (p.gender as Gender) : 'secret',
    age: AGES.includes(p.age as Age) ? (p.age as Age) : 'adult',
    species: 'cat',
    traits: list(p.traits, TRAITS, PICKS.traits[1]),
    description: text(p.description, DESCRIPTION_MAX),
    likes: list(p.likes, LIKES, PICKS.likes[1]),
    dislikes: list(p.dislikes, DISLIKES, PICKS.dislikes[1]),
    callsMe: text(p.callsMe, 24),
    activities: list(p.activities, ACTIVITIES, PICKS.activities[1]),
    schedule: list(p.schedule, SCHEDULE, PICKS.schedule[1]),
    reasons: list(p.reasons, REASONS, PICKS.reasons[1]),
    reasonNote: text(p.reasonNote, 160),
    annoyance: ANNOYANCE.includes(p.annoyance as Annoyance) ? (p.annoyance as Annoyance) : 'medium'
  }
}

/** A profile saved by an older version: fills only the fields it did not have yet. */
export function upgradeProfile(saved: unknown): PetProfile {
  const clean = sanitizeProfile(saved)
  const filled = <K extends keyof PetProfile>(k: K): PetProfile[K] => {
    const v = clean[k]
    return (Array.isArray(v) ? v.length > 0 : Boolean(v)) ? v : DEFAULT_PROFILE[k]
  }
  return {
    ...clean,
    name: filled('name'),
    description: filled('description'),
    likes: filled('likes'),
    dislikes: filled('dislikes'),
    callsMe: filled('callsMe'),
    activities: filled('activities'),
    schedule: filled('schedule'),
    traits: filled('traits'),
    reasons: filled('reasons')
  }
}

export function pronouns(g: Gender): { they: string; them: string; their: string } {
  if (g === 'boy') return { they: 'he', them: 'him', their: 'his' }
  if (g === 'girl') return { they: 'she', them: 'her', their: 'her' }
  return { they: 'they', them: 'them', their: 'their' }
}

/** A plain card from the answers alone, for when the AI cannot be reached. */
export function fallbackCard(p: PetProfile): SoulCard {
  const traits = p.traits.length ? p.traits.join(', ') : 'curious'
  const age = p.age === 'adult' ? '' : `${p.age} `
  const { they } = pronouns(p.gender)
  return {
    personality: `${p.name} is a ${traits} ${age}cat who lives on ${p.callsMe}'s desktop. ${cap(they)} ${they === 'they' ? 'like' : 'likes'} attention, naps and the cursor.`,
    quirks: ['chases the cursor', 'naps on the taskbar'],
    likes: p.likes.length ? p.likes : ['being petted', 'food', 'warm spots'],
    dislikes: p.dislikes.length ? p.dislikes : ['being tossed', 'being ignored'],
    voice: 'short mrrps when happy, long meows when it wants something',
    firstSay: 'mrrp?',
    firstDiary: `Met ${p.callsMe} today. New home!`
  }
}

/** Checks the AI's card and fills gaps from the plain card. */
export function cardFromAi(raw: unknown, p: PetProfile): SoulCard {
  const fb = fallbackCard(p)
  const c = (raw ?? {}) as Record<string, unknown>
  const items = (v: unknown, max: number): string[] =>
    Array.isArray(v)
      ? v
          .map((x) => text(x, 80))
          .filter(Boolean)
          .slice(0, max)
      : []
  const firstSay = text(c.first_say ?? c.firstSay, 30)
  return {
    personality: text(c.personality, 420) || fb.personality,
    quirks: items(c.quirks, 4).length ? items(c.quirks, 4) : fb.quirks,
    likes: items(c.likes, 4).length ? items(c.likes, 4) : fb.likes,
    dislikes: items(c.dislikes, 4).length ? items(c.dislikes, 4) : fb.dislikes,
    voice: text(c.voice, 140) || fb.voice,
    firstSay: firstSay && isCatSpeak(firstSay) ? firstSay : fb.firstSay,
    firstDiary: text(c.first_diary ?? c.firstDiary, 140) || fb.firstDiary
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
