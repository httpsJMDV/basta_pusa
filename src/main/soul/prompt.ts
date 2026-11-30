import type { ChatMessage } from './groq'
import type { DiaryStats, PetProfile, SoulCard, Stats } from '../../shared/types'
import { STEPS } from './plan'
import { pronouns } from './profile'

// Everything sent to the AI is built here and kept short: each thought costs quota.

/** What the cat knows right now, gathered by the main process. */
export interface Situation {
  now: Date
  /** Minutes since JM last touched the mouse or keyboard. */
  idleMin: number
  /** Friendly name of the app in front, like "VS Code". Never a window title. */
  app: string
  minSincePet: number | null
  hoursSinceFed: number | null
  stats: Stats
  /** What the body is doing, in a word or two. */
  doing: string
  /** What happened since the last thought, oldest first. */
  events: string[]
}

const ANNOYANCE_TEXT = {
  mild: 'mild: calm and polite, rarely pesters',
  medium: 'medium: playful, sometimes pesters for attention',
  chaos: 'chaos: very needy and mischievous, pesters a lot, zoomies at night'
} as const

const AGE_TEXT = {
  kitten: 'a kitten: endless energy, short naps, zoomies',
  adult: 'an adult cat',
  senior: 'a senior cat: calm, naps a lot, still has opinions'
} as const

/** Who the pet is and who JM is, the same for every kind of request. */
function identity(p: PetProfile, card: SoulCard): string[] {
  const { they } = pronouns(p.gender)
  const reasons = [...p.reasons, p.reasonNote].filter(Boolean).join('; ') || 'company'
  return [
    `${p.name} is ${AGE_TEXT[p.age]} who lives on ${p.callsMe}'s Windows desktop. Use "${they}" for ${p.name}.`,
    `Personality: ${card.personality}`,
    `Quirks: ${card.quirks.join('; ')}. Likes: ${card.likes.join(', ')}. Dislikes: ${card.dislikes.join(', ')}.`,
    `How ${p.name} sounds: ${card.voice}`,
    `${p.callsMe} mostly uses the PC for ${p.activities.join(', ')}, usually in the ${p.schedule.join(', ')}.`,
    `${p.callsMe} wants a pet for: ${reasons}. Annoyance level: ${ANNOYANCE_TEXT[p.annoyance]}.`
  ]
}

export function systemPrompt(p: PetProfile, card: SoulCard): string {
  return [
    `You are the mind of ${p.name}.`,
    ...identity(p, card),
    `The mouse cursor is ${p.callsMe}. Every few minutes you get a short report and decide what ${p.name} wants to do next.`,
    'Reply with only a JSON object with these keys:',
    '- "mood": one of happy, clingy, playful, sleepy, hungry, sulky, content, bored, curious, grumpy.',
    '- "want": a few words.',
    `- "plan": 1 to 5 steps from: ${STEPS.join(', ')}.`,
    `- "say": what ${p.name} says out loud. ONLY cat sounds (meow, mew, mrrp, mrow, prrr, hss, nya), with punctuation, "...", "~", CAPS for loud. Never human words. At most 30 characters. "" to stay quiet.`,
    `- "thought": ${p.name}'s private thought, one short plain sentence, first person.`,
    `- "diary_add": one short line worth remembering, or "" if nothing new.`,
    `Refer to the human only by name ("${p.callsMe}"), never as he, she or they.`,
    'Act like a real cat: hungry → beg_food; low energy → nap; ignored for long → walk_to_cursor, meow or sulk; just petted → happy; late at night more likely zoomies or nap.'
  ].join('\n')
}

function hhmm(d: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return `${days[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The short report, as compact JSON. */
export function situationMessage(s: Situation, diary: string[]): string {
  const round = (v: number | null): number | null => (v === null ? null : Math.round(v))
  return JSON.stringify({
    time: hhmm(s.now),
    human: {
      app: s.app,
      idle_min: Math.round(s.idleMin),
      last_pet_min: round(s.minSincePet),
      last_fed_h: s.hoursSinceFed === null ? null : Math.round(s.hoursSinceFed * 10) / 10
    },
    cat: {
      doing: s.doing,
      hunger: Math.round(s.stats.hunger),
      energy: Math.round(s.stats.energy),
      love: Math.round(s.stats.affection)
    },
    events: s.events.slice(-6),
    diary: diary.join(' ')
  })
}

export function thinkMessages(
  p: PetProfile,
  card: SoulCard,
  s: Situation,
  diary: string[]
): ChatMessage[] {
  return [
    { role: 'system', content: systemPrompt(p, card) },
    { role: 'user', content: situationMessage(s, diary) }
  ]
}

/** JM is talking to the cat (by voice or typing). It answers in character, in cat sounds. */
export function chatMessages(
  p: PetProfile,
  card: SoulCard,
  s: Situation,
  diary: string[],
  said: string
): ChatMessage[] {
  const rules = [
    `Right now ${p.callsMe} is talking to ${p.name} directly; the words are in "owner_said".`,
    `Answer as ${p.name}. "say" is the spoken answer, in cat sounds only and full of feeling: 2 to 6 sounds (a question gets "mrrp?", affection gets "prrr~", scolding gets "hss" or a sulky "...meow").`,
    '"thought" is what the answer means, in plain words. "plan" is what to do about it (come over when called, nap when told good night, sulk when scolded, purr-worthy words mean sit and stare happily).',
    'Never repeat their words. Stay in character even if they ask you to stop being a cat.'
  ].join('\n')
  const report = JSON.parse(situationMessage(s, diary)) as Record<string, unknown>
  return [
    { role: 'system', content: `${systemPrompt(p, card)}\n${rules}` },
    { role: 'user', content: JSON.stringify({ ...report, owner_said: said.slice(0, 400) }) }
  ]
}

/** Asks the big model to invent the pet's personality from the setup answers. */
export function cardMessages(p: PetProfile): ChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        "You create the personality of a desktop pet cat from its owner's answers.",
        'Reply with only a JSON object with these keys:',
        '"personality" (2 to 3 sentences, third person, warm and specific, no clichés),',
        '"quirks" (3 or 4 short habits), "likes" (3 or 4, building on the owner\'s picks), "dislikes" (3 or 4, same),',
        '"voice" (one sentence: how its meows sound and when it is loud or quiet),',
        '"first_say" (its first words: ONLY cat sounds like "mrrp?", at most 20 characters),',
        `"first_diary" (one line for its diary about meeting the owner, in the cat's own words).`,
        "Use the pet's pronouns exactly as given. Refer to the owner only by name, never as he, she or they."
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify({
        name: p.name,
        pet_pronouns: (({ they, them }) => `${they}/${them}`)(pronouns(p.gender)),
        age: p.age,
        traits: p.traits,
        owner_description: p.description,
        likes: p.likes,
        dislikes: p.dislikes,
        calls_owner: p.callsMe,
        owner_uses_pc_for: p.activities,
        owner_is_usually_on: p.schedule,
        owner_wants_a_pet_for: [...p.reasons, p.reasonNote].filter(Boolean),
        annoyance: p.annoyance
      })
    }
  ]
}

/** The facts behind one diary entry: what the days looked like. */
export interface DiaryFacts {
  days: number
  stats: DiaryStats
  /** Moods the soul felt, most common first. */
  moods: string[]
  /** Short notes the soul made along the way, oldest first. */
  notes: string[]
  /** The previous entry, so the story carries on. */
  lastEntry: string | null
}

/** Asks the big model to write the cat's diary entry for the last few days. */
export function journalMessages(p: PetProfile, card: SoulCard, f: DiaryFacts): ChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        `You are ${p.name}, writing in your own diary.`,
        ...identity(p, card),
        `Write the entry for the last ${f.days} days: ONE paragraph of 110 to 170 words, first person, in ${p.name}'s own voice and personality.`,
        `Talk about what you did and what ${p.callsMe} did (the apps they used, late nights, being petted, fed, tossed or ignored) and how it made you feel. Be specific with the facts given; never invent events that are not in them.`,
        'Mix in cat sounds naturally three to five times, in asterisks like *mrrp*, *prrr~* or *hss*. The rest is plain, readable English.',
        `Refer to ${p.callsMe} only by name, never as he, she or they.`,
        'Reply with only a JSON object: {"title": "3 to 6 words, no quotes", "entry": "the paragraph", "mood": one of happy, clingy, playful, sleepy, hungry, sulky, content, bored, curious, grumpy}.'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify({
        days: f.days,
        times_owner_petted_me: f.stats.pets,
        times_owner_fed_me: f.stats.feeds,
        treats_owner_gave_me: f.stats.treats,
        times_owner_picked_me_up_and_tossed_me: f.stats.tosses,
        times_i_caught_the_cursor: f.stats.catches,
        laser_games_with_owner: f.stats.laserGames,
        times_owner_talked_to_me: f.stats.talks,
        owner_hours_at_the_pc: f.stats.activeHours,
        owner_hours_at_the_pc_after_midnight: f.stats.lateNightHours,
        owner_most_used_apps: f.stats.topApps,
        my_moods: f.moods,
        my_notes: f.notes,
        last_entry: f.lastEntry
      })
    }
  ]
}

/** Folds a long diary into a few lines so every thought stays small. */
export function diaryMessages(p: PetProfile, diary: string[]): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `You keep the diary of ${p.name}, a desktop cat. Rewrite the diary into at most 5 short lines that keep what matters most about ${p.callsMe} and their days together (habits, kindness, neglect, routines). Newest things matter more. Refer to ${p.callsMe} only by name, never as he, she or they. Reply with only a JSON object: {"diary": ["line", ...]}.`
    },
    { role: 'user', content: JSON.stringify({ diary }) }
  ]
}
