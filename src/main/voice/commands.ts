import type { Mood, Stats } from '../../shared/types'

// Short spoken (or typed) commands, matched right here with no AI: "Mochi, roll over",
// "come here", "go to sleep". Anything longer or unknown is free talk for the soul.

export type VoiceCommand =
  | 'sit'
  | 'roll'
  | 'come'
  | 'sleep'
  | 'away'
  | 'dance'
  | 'feed'
  | 'treat'
  | 'play'
  | 'praise'
  | 'name' // just its name: it looks up
  | 'stop'

/** In order: the first that matches wins ("good girl, sit" is praise, not sit). */
const PATTERNS: [VoiceCommand, RegExp][] = [
  [
    'praise',
    /\b(good (boy|girl|cat|kitty|baby|job)|i love you|love you|so cute|cutie|well done)\b/
  ],
  ['away', /\b(go away|leave me alone|leave|shoo|scram|get out|move|not now)\b/],
  ['sleep', /\b(go to sleep|go to bed|sleep|nap|take a nap|bed ?time|good night)\b/],
  ['roll', /\b(roll( over| around)?|belly)\b/],
  ['dance', /\b(dance|boogie)\b/],
  ['come', /\b(come( here| over| on)?|here kitty|over here|follow me)\b/],
  ['sit', /\b(sit( down)?|stay)\b/],
  ['treat', /\b(treats?|snack)\b/],
  ['feed', /\b(food|feed|dinner|breakfast|lunch|hungry|eat)\b/],
  ['play', /\b(play|laser|let'?s play)\b/],
  ['stop', /\b(stop|quiet|shush|sh+|enough|no|calm down)\b/]
]

/** Polite and filler words that do not change what is asked. */
const FILLER =
  /\b(hey|hi|ok(ay)?|please|pls|now|can you|could you|will you|would you|you|just|go|do a|a|the|little|kitty|cat|baby|buddy)\b/g

/** A command only when the whole thing is short; longer sentences are a chat. */
const MAX_WORDS = 4

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The command in what JM said, or null when it is free talk for the soul. */
export function parseCommand(text: string, petName: string): VoiceCommand | null {
  const said = normalize(text)
  if (!said) return null
  const name = normalize(petName)
  const withoutName = name ? said.replace(new RegExp(`\\b${escape(name)}\\b`, 'g'), ' ') : said
  const core = withoutName.replace(FILLER, ' ').replace(/\s+/g, ' ').trim()
  const mentionedName = name !== '' && said.includes(name)
  if (!core) return mentionedName ? 'name' : null
  for (const [command, pattern] of PATTERNS) {
    if (pattern.test(withoutName) && core.split(' ').length <= MAX_WORDS) return command
  }
  return null
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Nice things are always welcome; tricks depend on how it feels about JM right now. */
const ALWAYS: VoiceCommand[] = ['praise', 'name', 'feed', 'treat', 'play']

/**
 * Whether the cat does what it is told. It's a cat: a loved, happy cat listens most of the
 * time, a sulky or grumpy one mostly ignores you, and a sleepy one can't be bothered.
 */
export function obeys(
  command: VoiceCommand,
  s: Stats,
  mood: Mood,
  asleep: boolean,
  random: () => number
): boolean {
  if (ALWAYS.includes(command)) return true
  let chance = Math.min(0.95, Math.max(0.2, (s.affection - 15) / 70))
  if (mood === 'sulky' || mood === 'grumpy') chance *= 0.4
  if (mood === 'happy' || mood === 'clingy') chance = Math.min(0.97, chance + 0.15)
  if (asleep && command !== 'sleep') chance *= 0.5
  if (command === 'sleep' && mood === 'sleepy') chance = 1
  return random() < chance
}
