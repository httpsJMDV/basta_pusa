import { MOODS, type Mood } from '../../shared/types'
import { isCatSpeak, meowForMood } from './speech'
import { cleanText } from './text'

/** Everything the body can do on the soul's say-so. The prompt lists these exact words. */
export const STEPS = [
  'walk_to_cursor',
  'wander',
  'zoomies',
  'sit',
  'loaf',
  'nap',
  'meow',
  'rub_cursor',
  'follow',
  'sulk',
  'stare',
  'beg_food'
] as const
export type PlanStep = (typeof STEPS)[number]

/** What the soul decided, checked and trimmed. */
export interface SoulPlan {
  mood: Mood
  want: string
  steps: PlanStep[]
  /** Cat sounds for the speech bubble, or '' to stay quiet. */
  say: string
  /** Its private thought in plain words. Kept for a "what is it thinking?" feature later. */
  thought: string
  /** A line for its diary, or ''. */
  diaryAdd: string
}

const MAX_STEPS = 5

/** Pulls the JSON object out of a model reply (dropping any <think> reasoning). */
export function extractJson(reply: string): unknown {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

const text = cleanText

/** Turns the soul's reply into a plan the body can run, or null when it is unusable. */
export function parsePlan(reply: string, random: () => number = Math.random): SoulPlan | null {
  const raw = extractJson(reply) as Record<string, unknown> | null
  if (!raw || typeof raw !== 'object') return null
  const moodText = text(raw.mood, 20).toLowerCase()
  const mood: Mood = (MOODS as readonly string[]).includes(moodText)
    ? (moodText as Mood)
    : 'content'
  const steps = (Array.isArray(raw.plan) ? raw.plan : [])
    .map((s) =>
      text(s, 30)
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
    )
    .filter((s): s is PlanStep => (STEPS as readonly string[]).includes(s))
    .slice(0, MAX_STEPS)
  let say = text(raw.say, 30)
  if (say && !isCatSpeak(say)) say = meowForMood(mood, random) // human words: replace with a meow
  if (steps.length === 0 && !say) return null
  return {
    mood,
    want: text(raw.want, 60),
    steps,
    say,
    thought: text(raw.thought, 160),
    diaryAdd: text(raw.diary_add ?? raw.diaryAdd, 140)
  }
}
