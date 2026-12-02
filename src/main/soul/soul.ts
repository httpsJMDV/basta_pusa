import type { MindState, Mood, PetProfile, SoulCard, Stats } from '../../shared/types'
import type { CatEvent } from '../body/cat'
import { AllPoolsBusy, GroqOffline, type ChatMessage, type Purpose, type QuotaStatus } from './groq'
import { extractJson, parsePlan, type SoulPlan } from './plan'
import { chatMessages, diaryMessages, thinkMessages, type Situation } from './prompt'

/** What the soul remembers between runs (saved to AppData). */
export interface SoulMemory {
  diary: string[]
  lastFedAt: number | null
  lastPetAt: number | null
  lastThought: string
  lastMood: Mood | null
}

export const EMPTY_MEMORY: SoulMemory = {
  diary: [],
  lastFedAt: null,
  lastPetAt: null,
  lastThought: '',
  lastMood: null
}

export type SoulEvent = CatEvent | 'jm_back' | 'ignored' | 'talked'

/** Readings from the body and the PC at thinking time. */
export interface Reading {
  idleMin: number
  app: string
  stats: Stats
  doing: string
}

export interface SoulDeps {
  now(): number
  random(): number
  ask(purpose: Purpose, messages: ChatMessage[], maxTokens: number): Promise<string>
  profile(): PetProfile
  card(): SoulCard
  read(): Reading
  onPlan(plan: SoulPlan): void
  saveMemory(m: SoulMemory): void
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  /** Minutes between thoughts. */
  intervalMin(): number
  /** What the AI quota looks like right now. */
  quota?(): QuotaStatus
  /** The mind changed state: drowsy when low, asleep (until a time) when empty, or offline. */
  onMind?(state: MindState, until: number | null): void
  log?(line: string): void
}

/** Thoughts come this many times less often while the quota is low. */
const DROWSY_SLOWDOWN = 2.5
/** A pool that frees up sooner than this is just waited for; the cat does not go to bed. */
const BED_AFTER_MS = 60_000
/** How often to look for the internet again while offline. */
const OFFLINE_RETRY_MS = 2 * 60_000

/** Events that make it think again soon instead of waiting for the next turn. */
const URGENT = new Set<SoulEvent>([
  'petted',
  'fed',
  'treat',
  'tossed',
  'woken',
  'forgave',
  'laser',
  'jm_back',
  'ignored'
])
/** Events that count as JM paying attention. */
const ATTENTION = new Set<SoulEvent>([
  'petted',
  'fed',
  'treat',
  'picked_up',
  'rubbed',
  'laser',
  'forgave',
  'tossed'
])

const MIN_GAP_MS = 90_000 // never think twice within this, whatever happens
const DIARY_MAX = 10 // more lines than this get folded down by the AI
const BACK_AFTER_IDLE_MIN = 10
const IGNORED_AFTER_MIN = 45

/**
 * The cat's mind. Every few minutes (sooner when something happens) it sends the AI a short
 * report and hands the body the plan that comes back. It keeps a small diary so it remembers
 * JM across days.
 */
export class Soul {
  private timer: unknown = null
  private dueAt = Infinity
  private thinking = false
  private paused = true
  private events: string[] = []
  private lastThinkAt = -Infinity
  private lastAttentionAt: number
  private lastIgnoredAt = -Infinity
  private prevIdleMin = 0
  private folding = false
  private mind: MindState = 'awake'
  private mindUntil: number | null = null

  constructor(
    private readonly d: SoulDeps,
    private memory: SoulMemory
  ) {
    this.lastAttentionAt = d.now()
  }

  get remembered(): SoulMemory {
    return this.memory
  }

  /** How the mind is doing, and until when it sleeps. */
  get mindState(): { state: MindState; until: number | null } {
    return { state: this.mind, until: this.mindUntil }
  }

  start(delayMs = 4000): void {
    this.paused = false
    this.schedule(delayMs)
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    if (paused) this.cancel()
    else this.schedule(3000)
  }

  /** Something happened; remember it for the next report, and think soon if it matters. */
  note(e: SoulEvent, detail?: number): void {
    const now = this.d.now()
    if (e === 'petted' || e === 'rubbed' || e === 'forgave') this.memory.lastPetAt = now
    if (e === 'fed') this.memory.lastFedAt = now
    if (ATTENTION.has(e)) this.lastAttentionAt = now
    this.addEvent(this.describe(e, detail))
    if (URGENT.has(e)) this.soon()
  }

  /** Called every half minute with how long JM has been away from the mouse and keyboard. */
  observe(idleMin: number): void {
    const now = this.d.now()
    if (this.prevIdleMin >= BACK_AFTER_IDLE_MIN && idleMin < 1)
      this.note('jm_back', this.prevIdleMin)
    this.prevIdleMin = idleMin
    const ignoredMin = (now - this.lastAttentionAt) / 60_000
    const sinceNote = (now - this.lastIgnoredAt) / 60_000
    if (idleMin < 2 && ignoredMin >= IGNORED_AFTER_MIN && sinceNote >= IGNORED_AFTER_MIN) {
      this.lastIgnoredAt = now
      this.note('ignored', ignoredMin)
    }
  }

  /** Think right away (the dev "Think now" menu item). */
  async thinkNow(): Promise<SoulPlan | null> {
    this.cancel()
    return this.think()
  }

  // ---------- inside ----------

  private soon(): void {
    if (this.paused) return
    const earliest = this.lastThinkAt + MIN_GAP_MS - this.d.now()
    this.schedule(Math.max(2500 + this.d.random() * 2000, earliest))
  }

  private schedule(ms: number): void {
    if (this.paused) return
    const at = this.d.now() + ms
    if (this.timer !== null && this.dueAt <= at) return // already due sooner
    this.cancel()
    this.dueAt = at
    this.timer = this.d.setTimer(() => {
      this.timer = null
      this.dueAt = Infinity
      void this.think()
    }, ms)
  }

  private cancel(): void {
    if (this.timer !== null) this.d.clearTimer(this.timer)
    this.timer = null
    this.dueAt = Infinity
  }

  private async think(): Promise<SoulPlan | null> {
    if (this.thinking || this.paused) return null
    this.thinking = true
    const intervalMs = this.d.intervalMin() * 60_000
    let next = intervalMs
    let exact = false // retry times come from Groq and are not jittered
    try {
      const now = this.d.now()
      // Known to be empty: no request spent to find out again.
      const before = this.d.quota?.()
      if (before?.level === 'empty' && before.retryAt !== null) {
        next = this.waitFor(before.retryAt)
        exact = true
        return null
      }
      this.lastThinkAt = now
      const m = this.memory
      const messages = thinkMessages(this.d.profile(), this.d.card(), this.situation(now), m.diary)
      const reply = await this.d.ask('think', messages, 500)
      this.events = []
      // It got through: awake, or drowsy (and slower) when the quota is running low.
      const low = this.d.quota?.().level === 'low'
      this.setMind(low ? 'drowsy' : 'awake', null)
      if (low) next = intervalMs * DROWSY_SLOWDOWN
      const plan = parsePlan(reply, this.d.random)
      if (!plan) {
        this.d.log?.('[soul] could not read the reply')
        return null
      }
      m.lastThought = plan.thought
      m.lastMood = plan.mood
      if (plan.diaryAdd) this.addDiary(plan.diaryAdd)
      this.d.saveMemory(m)
      this.d.log?.(
        `[soul] ${plan.mood} | ${plan.steps.join(' > ') || '-'} | says "${plan.say}" | thinks "${plan.thought}"`
      )
      this.d.onPlan(plan)
      return plan
    } catch (err) {
      if (err instanceof AllPoolsBusy) {
        next = this.waitFor(err.retryAt)
        exact = true
      } else if (err instanceof GroqOffline) {
        this.setMind('offline', null)
        next = OFFLINE_RETRY_MS
        exact = true
      }
      this.d.log?.(`[soul] no thought this time: ${err instanceof Error ? err.message : err}`)
      return null
    } finally {
      this.thinking = false
      const jitter = exact ? 1 : 1 + (this.d.random() - 0.5) * 0.3 // ±15%, never clockwork
      this.schedule(next * jitter)
    }
  }

  /** JM said something short (a command): it goes in the next report and counts as attention. */
  heard(said: string): void {
    const words = said.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!words) return
    this.lastAttentionAt = this.d.now()
    this.addEvent(`${this.d.profile().callsMe} said to me: "${words}"`)
  }

  /**
   * JM said something to the cat (voice or typing). The bigger model answers in character; the
   * caller hands the plan to the body. Null while the mind sleeps or when nothing came back.
   */
  async chat(said: string): Promise<SoulPlan | null> {
    if (this.mind === 'asleep' || this.mind === 'offline') return null
    const now = this.d.now()
    const words = said.replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!words) return null
    this.lastAttentionAt = now
    try {
      const m = this.memory
      const messages = chatMessages(
        this.d.profile(),
        this.d.card(),
        this.situation(now),
        m.diary,
        words
      )
      const reply = await this.d.ask('talk', messages, 600)
      const plan = parsePlan(reply, this.d.random)
      if (!plan) return null
      m.lastThought = plan.thought
      m.lastMood = plan.mood
      if (plan.diaryAdd) this.addDiary(plan.diaryAdd)
      this.d.saveMemory(m)
      this.d.log?.(`[soul] heard "${words}" | says "${plan.say}" | means "${plan.thought}"`)
      return plan
    } catch (err) {
      this.d.log?.(`[soul] could not answer: ${err instanceof Error ? err.message : err}`)
      return null
    }
  }

  /** What the cat knows right now: the body and the PC, plus its own memory. */
  private situation(now: number): Situation {
    const r = this.d.read()
    const m = this.memory
    return {
      now: new Date(now),
      idleMin: r.idleMin,
      app: r.app,
      stats: r.stats,
      doing: r.doing,
      minSincePet: m.lastPetAt === null ? null : (now - m.lastPetAt) / 60_000,
      hoursSinceFed: m.lastFedAt === null ? null : (now - m.lastFedAt) / 3_600_000,
      events: this.events
    }
  }

  /**
   * Every pool is used up until `retryAt`. A short wait is just waited out; a long one puts the
   * mind to sleep (the cat goes to bed) until then. Returns how long until the next try.
   */
  private waitFor(retryAt: number): number {
    const wait = Math.max(0, retryAt - this.d.now())
    if (wait >= BED_AFTER_MS) this.setMind('asleep', retryAt)
    return wait + 3000
  }

  private setMind(state: MindState, until: number | null): void {
    if (state === this.mind && until === this.mindUntil) return
    this.mind = state
    this.mindUntil = until
    this.d.log?.(
      `[soul] mind is ${state}${until ? ` until ${new Date(until).toLocaleTimeString()}` : ''}`
    )
    this.d.onMind?.(state, until)
  }

  private addEvent(text: string): void {
    const last = this.events[this.events.length - 1]
    const repeat = last?.match(/^(.*) \(x(\d+)\)$/)
    if (last === text) this.events[this.events.length - 1] = `${text} (x2)`
    else if (repeat && repeat[1] === text)
      this.events[this.events.length - 1] = `${text} (x${Number(repeat[2]) + 1})`
    else this.events.push(text)
    if (this.events.length > 8) this.events.shift()
  }

  private addDiary(line: string): void {
    const d = new Date(this.d.now())
    const month = d.toLocaleString('en-US', { month: 'short' })
    const entry = `${month} ${d.getDate()}: ${line}`
    if (this.memory.diary.some((l) => l.endsWith(line))) return
    this.memory.diary.push(entry)
    if (this.memory.diary.length > DIARY_MAX) void this.foldDiary()
  }

  /** Has the AI squeeze a long diary into a few lines; keeps the newest lines if that fails. */
  private async foldDiary(): Promise<void> {
    if (this.folding) return
    this.folding = true
    try {
      const reply = await this.d.ask(
        'talk',
        diaryMessages(this.d.profile(), this.memory.diary),
        700
      )
      const raw = extractJson(reply) as { diary?: unknown } | null
      const lines = Array.isArray(raw?.diary)
        ? raw.diary.filter((l): l is string => typeof l === 'string' && l.trim() !== '')
        : []
      this.memory.diary = lines.length
        ? lines.slice(0, 5).map((l) => l.trim().slice(0, 160))
        : this.memory.diary.slice(-6)
    } catch {
      this.memory.diary = this.memory.diary.slice(-6)
    } finally {
      this.folding = false
      this.d.saveMemory(this.memory)
    }
  }

  private describe(e: SoulEvent, detail?: number): string {
    const n = this.d.profile().callsMe
    const min = Math.round(detail ?? 0)
    switch (e) {
      case 'petted':
        return `${n} petted me`
      case 'fed':
        return `${n} fed me`
      case 'treat':
        return `${n} gave me a treat`
      case 'tossed':
        return `${n} tossed me around`
      case 'picked_up':
        return `${n} picked me up`
      case 'woken':
        return `${n} woke me up`
      case 'caught':
        return 'I caught the cursor!'
      case 'rubbed':
        return `I rubbed against ${n}`
      case 'laser':
        return `${n} played laser with me`
      case 'forgave':
        return `${n} petted me until I forgave them`
      case 'jm_back':
        return `${n} came back after ${min} min away`
      case 'ignored':
        return `${n} has not paid me attention for ${min} min`
      case 'talked':
        return `${n} talked to me`
      case 'knocked_window':
        return `I knocked ${n}'s window down (minimized it)`
      case 'paused_video':
        return `I paused the video ${n} was watching`
      case 'ate_snack':
        return `I ate a fish ${n} gave me`
      case 'played':
        return 'I batted a toy around'
      case 'carried':
        return 'I picked something up in my mouth'
      case 'gift':
        return `I brought ${n} a present`
      case 'knocked_item':
        return 'I pushed something off a ledge'
      case 'spilled':
        return 'a mug of coffee fell and spilled'
      case 'jumped':
        return 'I jumped up somewhere high'
      case 'pulled_up':
        return 'I caught an edge and pulled myself up'
      case 'climbed':
        return 'I climbed up a wall'
      case 'hid':
        return 'I hid inside a window'
      case 'danced':
        return 'I danced'
      case 'rode':
        return `I rode a window while ${n} moved it`
      case 'bonked':
        return `${n} threw me into the side of the screen`
    }
  }
}
