import type { Annoyance, Mood } from '../../shared/types'

// The cat only ever speaks cat. The AI is told so, and anything it says is checked here; a
// reply with human words in it is swapped for a meow that fits the mood.

const CAT_WORD =
  /^(m+[ieya]*[aeo]*[ouw]*w+|m+r+[aeiou]*[pwh]*|mr+[aeiou]+w*|p+u*r+t*|p+r+t*|h+i*s+|hm+p*h*|n+y+a+[ahn]*|mew+|me+o+w+|mi+a+o+w+|ma+o+w*|mo+w+|m+|e+h+|z+|ack|eep|b+r+[rp]*t*)$/

/** True when a line is only cat sounds and punctuation, like "mrrp? MEOW!". */
export function isCatSpeak(s: string): boolean {
  const words = s.toLowerCase().match(/[a-z]+/g)
  if (!words) return s.trim().length > 0 // only punctuation, like "..." or "?!"
  return words.every((w) => CAT_WORD.test(w))
}

const BY_MOOD: Record<Mood, string[]> = {
  happy: ['mrrp!', 'prrr~', 'mew ♡', 'brrp!'],
  clingy: ['mew? mew?', 'mrrrow...', 'meow~'],
  playful: ['mrrp!!', 'nya!', 'MEW!', 'brrp! brrp!'],
  sleepy: ['mrrh...', 'mew...', 'zzz'],
  hungry: ['meow? MEOW?', 'MRAOOW', 'mew... mew...'],
  sulky: ['hmph.', '...', 'hss.'],
  content: ['prrr', 'mrrp', 'mew'],
  bored: ['mrow...', 'meeeow', 'eh.'],
  curious: ['mrrp?', 'mew?', 'mrow?', 'brrp?'],
  grumpy: ['hss!', 'MRAOW.', 'hmph!']
}

/** Something to say on the spot, without asking the AI. */
export type Moment = 'petted' | 'caught' | 'tossed' | 'woken' | 'fed' | 'begging' | 'laser'

const BY_MOMENT: Record<Moment, string[]> = {
  petted: ['prrr~', 'prrrrr...', 'mrrp ♡'],
  caught: ['mrrp!', 'MEW!', 'nyaa!', 'brrp!'],
  tossed: ['MRAOW!', 'hss!', 'MREOW?!'],
  woken: ['...mrrh.', 'mew...', 'hmph.'],
  fed: ['mrrp ♡', 'prrr~', 'mew!'],
  begging: ['meow? MEOW?', 'mew... mew...', 'MRAOOW'],
  laser: ['mrrrp!!', 'nya!', 'MEW!', 'brrp brrp!']
}

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length) % items.length]
}

export function meowForMood(mood: Mood, random: () => number = Math.random): string {
  return pick(BY_MOOD[mood] ?? BY_MOOD.content, random)
}

export function meowFor(moment: Moment, random: () => number = Math.random): string {
  return pick(BY_MOMENT[moment], random)
}

/** How chatty the cat is on its own, from the setup answer. */
export const CHATTY: Record<Annoyance, { chance: number; gapMs: number }> = {
  mild: { chance: 0.35, gapMs: 20_000 },
  medium: { chance: 0.7, gapMs: 8_000 },
  chaos: { chance: 1, gapMs: 4_000 }
}

/** How long a bubble stays up: longer lines stay longer. */
export function bubbleMs(text: string): number {
  return Math.min(6000, 2200 + text.length * 70)
}
