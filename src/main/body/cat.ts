import type {
  Age,
  AnimName,
  Bowl,
  MindState,
  CatState,
  Mood,
  Motion,
  PetConfig,
  Point,
  Stats
} from '../../shared/types'
import { GRAVITY, fallSeconds, positionAt } from '../../shared/motion'
import { anchorOf, mouthReach, pixelScale } from '../../shared/pet'
import type { PlanStep } from '../soul/plan'
import { CHATTY, bubbleMs, meowFor, meowForMood, type Moment } from '../soul/speech'
import { START_STATS, change, drift, moodOf, type Activity } from './stats'
import type { Screen, World } from './world'

/** Things that happen to the cat that its soul should hear about. */
export type CatEvent =
  | 'petted'
  | 'fed'
  | 'treat'
  | 'tossed'
  | 'picked_up'
  | 'woken'
  | 'caught'
  | 'rubbed'
  | 'laser'
  | 'forgave'

/** Everything the cat needs from outside, so tests can drive it with a fake clock. */
export interface CatDeps {
  pet: PetConfig
  world: World
  now(): number
  random(): number
  cursor(): Point
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  emit(state: CatState): void
  /** Saved stats to start from; a new cat when left out. */
  stats?: Stats
  /** How often it meows on its own (from the setup's "how annoying"). */
  chatty?(): { chance: number; gapMs: number }
  onEvent?(e: CatEvent): void
  /** Kittens play more, seniors nap more. */
  age?(): Age
}

/** How age bends the cat's own choices: [walk, run, sleep]. */
const AGE_LEAN: Record<Age, [number, number, number]> = {
  kitten: [1.2, 2.2, 0.7],
  adult: [1, 1, 1],
  senior: [0.7, 0.3, 2]
}

/** What the soul hands the body: a mood, a few steps, and something to say. */
export interface BodyPlan {
  mood: Mood
  steps: PlanStep[]
  say: string
}

/** How long the soul's mood colours the cat's own choices. */
const SOUL_MOOD_MS = 12 * 60_000

/** What the cursor (JM) is doing, measured about 60 times a second. */
export interface CursorInfo {
  p: Point
  /** Screen pixels per second. */
  speed: number
  /** How long since it last moved, in ms. */
  stillMs: number
}

export type CatCommand =
  | 'sit'
  | 'walk'
  | 'sleep'
  | 'come'
  | 'feed'
  | 'treat'
  | 'laser'
  // tricks and answers, mostly from voice
  | 'roll'
  | 'dance'
  | 'away'
  | 'name'
  | 'praise'
  | 'refuse'

type Mode =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sleep'
  | 'held'
  | 'fall'
  | 'crouch'
  | 'pounce'
  | 'purr'
  | 'rub'
  | 'eat'
  | 'sulk'
  | 'yawn'
  | 'stretch'
  | 'roll'
  | 'dance'

type FallMotion = Extract<Motion, { kind: 'fall' }>

const EFFORT: Record<Mode, Activity> = {
  idle: 'rest',
  sulk: 'rest',
  purr: 'rest',
  walk: 'active',
  rub: 'active',
  eat: 'active',
  run: 'busy',
  held: 'busy',
  fall: 'busy',
  crouch: 'busy',
  pounce: 'busy',
  sleep: 'sleep',
  yawn: 'rest',
  stretch: 'rest',
  roll: 'active',
  dance: 'active'
}

/** Reflex settings. Distances in screen pixels, times in ms. */
export const TUNING = {
  watchRange: 700,
  watchAfterMoveMs: 2500,
  pounceSpeed: 900,
  pounceRangeX: 450,
  pounceRangeUp: 350,
  pounceCooldown: [6000, 15000],
  laserPounceCooldown: [900, 2000],
  crouchMs: [450, 900],
  leapMaxX: 450,
  rubStillMs: 1000,
  rubRangeX: 140,
  rubRangeUp: 170,
  rubCooldown: [25_000, 60_000],
  strokeDecayPerSec: 300,
  strokeToPurr: 220,
  strokeToForgive: 600,
  followMs: [20_000, 45_000],
  followGap: 140,
  laserMs: 60_000,
  retargetMs: 150,
  hungryAt: 70
} as const

/**
 * The cat's body: where it is, what it is doing, and its quick reflexes to the cursor. Its
 * bigger choices come from the AI soul's plans (`takePlan`); between plans, and when the soul
 * is asleep or offline, it picks with simple odds over its stats, coloured by the soul's mood.
 */
export class Cat {
  private mode: Mode = 'idle'
  private state: CatState
  private timer: unknown = null
  private bowlTimer: unknown = null
  private stats: Stats
  private statsAt: number
  private bowl: Bowl | null = null
  private cursorInfo: CursorInfo
  private laserUntil = 0
  private followUntil = 0
  private pounceReadyAt = 0
  private rubReadyAt = 0
  private petGainAt = -Infinity
  private strokeMeter = 0
  private strokeAt = 0
  private facingAt = -Infinity
  private walkTarget: number | null = null
  private retargetAt = 0
  private plan: PlanStep[] = []
  private planSay = ''
  private soulMood: { mood: Mood; until: number } | null = null
  private saying: { text: string; until: number } | null = null
  private lastSayAt = -Infinity
  /** The AI mind is out (no quota, or offline): the cat sleeps in its bed. */
  private mindAsleep = false
  private drowsy = false
  private bed: { x: number; y: number } | null = null

  constructor(private readonly d: CatDeps) {
    this.stats = d.stats ?? START_STATS
    this.statsAt = d.now()
    this.cursorInfo = { p: d.cursor(), speed: 0, stillMs: 0 }
    const s = d.world.primary()
    this.state = {
      anim: 'sit',
      facing: 1,
      motion: { kind: 'still', x: s.workArea.x + s.workArea.width / 2, y: d.world.floorY(s) },
      hidden: false,
      need: null,
      bowl: null,
      laser: false,
      say: null,
      bed: null,
      drowsy: false,
      seq: 0
    }
  }

  get current(): CatState {
    return this.state
  }

  get currentMode(): Mode {
    return this.mode
  }

  /** What it is doing, in words, for the soul's report. */
  doing(): string {
    const words: Record<Mode, string> = {
      idle: 'sitting',
      walk: 'walking',
      run: 'running',
      sleep: 'sleeping',
      held: 'being carried',
      fall: 'falling',
      crouch: 'about to pounce',
      pounce: 'pouncing',
      purr: 'purring',
      rub: 'rubbing against the cursor',
      eat: 'eating',
      sulk: 'sulking',
      yawn: 'yawning',
      stretch: 'stretching',
      roll: 'rolling over',
      dance: 'dancing'
    }
    if (this.mode === 'sleep' && this.bed) return 'sleeping in its bed'
    return this.state.laser ? 'playing laser' : words[this.mode]
  }

  getStats(): Stats {
    this.tickStats()
    return this.stats
  }

  /** The soul's mood while it is fresh, otherwise one read from the stats. */
  mood(): Mood {
    if (this.soulMood && this.soulMood.until > this.d.now()) return this.soulMood.mood
    return moodOf(this.getStats())
  }

  /**
   * A plan from the soul. It starts now when the cat is free (sitting, wandering, sulking, or
   * asleep and the plan is not a nap), otherwise after whatever it is doing.
   */
  takePlan(p: BodyPlan): void {
    this.soulMood = { mood: p.mood, until: this.d.now() + SOUL_MOOD_MS }
    this.plan = [...p.steps]
    this.planSay = p.say
    if (p.say && !p.steps.includes('meow')) this.say(p.say)
    if (this.state.hidden || this.state.laser) return
    if (this.mode === 'sleep') {
      if (this.plan[0] === 'nap') {
        this.plan.shift() // already napping: carry on
        return
      }
      return this.decide()
    }
    if (this.mode === 'idle' || this.mode === 'walk' || this.mode === 'sulk') return this.decide()
    if (this.mode === 'run' && this.d.now() >= this.followUntil) return this.decide()
  }

  /**
   * The AI mind's state. When it runs out (no quota, or offline) the cat goes to its bed and
   * sleeps until the mind is back, then wakes up with a stretch. Low quota makes it drowsy.
   */
  setMind(state: MindState): void {
    const asleep = state === 'asleep' || state === 'offline'
    const wasAsleep = this.mindAsleep
    this.mindAsleep = asleep
    this.drowsy = state === 'drowsy'
    if (asleep && !wasAsleep) {
      this.plan = []
      const free =
        ['idle', 'walk', 'sulk', 'yawn'].includes(this.mode) ||
        (this.mode === 'run' && !this.state.laser)
      if (!this.state.hidden && free) return this.goToBed()
    } else if (!asleep && wasAsleep) {
      return this.wakeFromBed()
    }
    this.set(this.state.anim, this.state.motion) // tell the overlays (bed, drowsy)
  }

  /** A speech bubble over its head. Cat sounds only; the caller makes sure of that. */
  say(text: string, ms = bubbleMs(text)): void {
    if (!text || this.state.hidden) return
    const now = this.d.now()
    this.saying = { text, until: now + ms }
    this.lastSayAt = now
    this.set(this.state.anim, this.state.motion)
  }

  position(): Point {
    return positionAt(this.state.motion, this.d.now(), this.d.cursor())
  }

  /** Walks in from the left edge of the main screen. */
  start(): void {
    const s = this.d.world.primary()
    const half = this.halfWidth(s)
    this.set('sit', { kind: 'still', x: s.workArea.x - half, y: this.d.world.floorY(s) }, 1)
    const [min] = this.d.world.walkRange(s, half)
    this.walkTo(min + 120 + this.d.random() * 300, false, s)
  }

  // ---------- input from JM ----------

  grab(): void {
    if (this.state.hidden) return
    this.affect({ affection: -0.5 }) // cats put up with being carried
    this.d.onEvent?.('picked_up')
    this.enter('held')
    this.set('dangle', { kind: 'held' })
  }

  /** Let go of the cat. `velocity` is how fast the cursor was moving, so it can be tossed. */
  release(velocity: Point): void {
    if (this.mode !== 'held') return
    if (Math.hypot(velocity.x, velocity.y) > 1500) {
      this.affect({ affection: -3 }) // too rough
      this.d.onEvent?.('tossed')
      this.chirp('tossed', true)
    }
    const c = this.d.cursor()
    const s = this.d.world.screenAt(c)
    const feet = { x: c.x, y: c.y + this.holdToFeet(s) }
    this.fallFrom(feet, s, clamp(velocity.x * 0.5, -900, 900), clamp(velocity.y * 0.5, -1100, 600))
  }

  /** A click on the cat: a pat. Wakes it if asleep, stops it if walking. */
  click(): void {
    if (this.state.hidden) return
    const now = this.d.now()
    switch (this.mode) {
      case 'sleep':
        this.affect({ affection: -1 }) // woken up, a bit grumpy
        this.d.onEvent?.('woken')
        this.idle()
        return this.chirp('woken', true)
      case 'walk':
      case 'run':
        if (!this.state.laser) this.idle()
        return
      case 'sulk':
        return this.stroke(150)
      case 'idle':
      case 'rub':
      case 'purr':
        if (now - this.petGainAt > 1500) {
          this.petGainAt = now
          this.affect({ affection: 2 })
          this.d.onEvent?.('petted')
          this.chirp('petted')
        }
        return this.purr(2500)
    }
  }

  /** The cursor moved across the cat: stroking it. Enough of it and it purrs. */
  stroke(distance: number): void {
    if (this.state.hidden || distance <= 0) return
    const now = this.d.now()
    const decayed = ((now - this.strokeAt) / 1000) * TUNING.strokeDecayPerSec
    this.strokeMeter = Math.max(0, this.strokeMeter - decayed) + distance
    this.strokeAt = now
    switch (this.mode) {
      case 'sleep':
        this.affect({ affection: distance * 0.0005 }) // purrs in its sleep
        return
      case 'sulk':
        if (this.strokeMeter >= TUNING.strokeToForgive) {
          this.strokeMeter = 0
          this.affect({ affection: 8 })
          this.d.onEvent?.('forgave')
          this.purr(3000)
          this.chirp('petted', true)
        }
        return
      case 'purr':
        if (now - this.petGainAt > 1000) {
          this.petGainAt = now
          this.affect({ affection: 1.2 })
        }
        this.after(2000, () => this.idle()) // keeps purring while the stroking goes on
        return
      case 'idle':
      case 'walk':
      case 'rub':
        if (this.state.laser || this.strokeMeter < TUNING.strokeToPurr) return
        this.petGainAt = now
        this.affect({ affection: 1.5 })
        this.d.onEvent?.('petted')
        this.purr(2500)
        return this.chirp('petted')
    }
  }

  /** Reflexes: called every cursor tick. Watches, pounces, rubs, follows. */
  react(c: CursorInfo): void {
    this.cursorInfo = c
    if (this.state.hidden) return
    const now = this.d.now()
    if (this.state.laser && now >= this.laserUntil) return this.stopLaser()
    if (this.mode === 'held' || this.mode === 'fall' || this.mode === 'pounce') return
    if (['crouch', 'yawn', 'stretch', 'roll', 'dance'].includes(this.mode)) return

    const here = this.position()
    const s = this.d.world.screenAt(here)
    const sameScreen = this.d.world.screenAt(c.p).id === s.id
    const dx = c.p.x - here.x
    const up = this.d.world.floorY(s) - c.p.y // how high above the floor the cursor is

    if (this.state.laser) return this.chase(c, s, sameScreen, dx, up)

    if (this.mode === 'rub') {
      const gone = Math.abs(dx) > TUNING.rubRangeX * 1.4 || up > TUNING.rubRangeUp * 1.4
      if (gone) this.idle()
      return
    }
    const moving = this.mode === 'walk' || this.mode === 'run'
    if (!sameScreen || (this.mode !== 'idle' && !moving)) return

    // Pounce when the cursor darts past close by.
    const darting =
      c.speed >= TUNING.pounceSpeed &&
      Math.abs(dx) <= TUNING.pounceRangeX &&
      up > -20 &&
      up <= TUNING.pounceRangeUp
    const canPounce = this.mode !== 'run' && now >= this.pounceReadyAt && this.stats.energy > 30
    if (darting && canPounce) return this.crouch(c.p, s)

    const following = now < this.followUntil
    if (moving) {
      if (following) this.chaseX(c.p.x - Math.sign(dx) * 60, Math.abs(dx) > 500, s)
      return
    }

    // Rub against the cursor when it rests beside the cat.
    const resting =
      c.stillMs >= TUNING.rubStillMs &&
      Math.abs(dx) <= TUNING.rubRangeX &&
      up > -10 &&
      up <= TUNING.rubRangeUp
    if (resting && now >= this.rubReadyAt && this.stats.affection >= 30) {
      this.rubReadyAt = now + this.rand(...TUNING.rubCooldown)
      return this.rubAgainst(c.p, s)
    }

    if (following && Math.abs(dx) > TUNING.followGap) {
      return this.chaseX(c.p.x - Math.sign(dx) * 60, Math.abs(dx) > 500, s)
    }
    this.watch(c, dx)
  }

  command(c: CatCommand): void {
    if (this.state.hidden) return
    if (c === 'laser') return this.toggleLaser()
    if (this.mode === 'held' || this.mode === 'fall' || this.mode === 'pounce') return
    if (this.mode === 'crouch') return
    switch (c) {
      case 'feed':
        return this.feed()
      case 'treat':
        return this.treat()
      case 'sit':
        return this.idle(this.rand(20_000, 30_000))
      case 'walk':
        return this.wander(false)
      case 'sleep':
        return this.sleep()
      case 'roll':
        this.trick('roll', 2600)
        return this.chirp('caught')
      case 'dance':
        this.trick('dance', 3200)
        return this.say('mrrp~ ♪')
      case 'away':
        return this.goAway()
      case 'name':
        return this.lookUp()
      case 'praise':
        this.affect({ affection: 1.5 })
        this.d.onEvent?.('petted')
        this.purr(2500)
        return this.say(meowFor('petted', this.d.random))
      case 'refuse':
        return this.refuse()
      default:
        return this.comeHere()
    }
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.state.hidden) return
    if (hidden) {
      const p = this.position()
      this.enter('idle')
      this.laserUntil = 0
      this.state = { ...this.state, hidden: true, laser: false }
      this.set('sit', { kind: 'still', x: p.x, y: p.y })
    } else {
      this.state = { ...this.state, hidden: false }
      this.settle()
    }
  }

  /** Monitors were added, removed or rearranged, or the taskbar moved. */
  screensChanged(): void {
    if (this.bowl && !this.d.world.contains({ x: this.bowl.x, y: this.bowl.y - 1 }))
      this.setBowl(null)
    if (this.bed && !this.d.world.contains({ x: this.bed.x, y: this.bed.y - 1 })) this.bed = null
    if (this.mode === 'held') return
    const p = this.position()
    if (!this.d.world.contains({ x: p.x, y: p.y - 1 })) {
      const s = this.d.world.primary()
      this.set('sit', {
        kind: 'still',
        x: s.workArea.x + s.workArea.width / 2,
        y: this.d.world.floorY(s)
      })
    }
    if (!this.state.hidden) this.settle()
  }

  // ---------- its own choices ----------

  /** What next: food in the bowl first, then the soul's plan, then its own odds. */
  private decide(): void {
    if (this.state.laser) return this.idle()
    const s = this.getStats()
    if (this.bowl?.full && s.hunger > 15) return this.goEat()
    if (this.mindAsleep) return this.goToBed()
    const step = this.plan.shift()
    if (step) return this.runStep(step)

    // The soul's mood (while fresh) makes fitting choices more likely.
    const m = this.soulMood && this.soulMood.until > this.d.now() ? this.soulMood.mood : null
    const lean = (moods: Mood[], w: number, floor = 0): number =>
      m && moods.includes(m) ? Math.max(w, floor) * 2.5 : w
    const [walkAge, runAge, sleepAge] = AGE_LEAN[this.d.age?.() ?? 'adult']
    // Drowsy (AI quota running low): slower, sleepier, yawning.
    const [runDrowsy, sleepDrowsy] = this.drowsy ? [0.3, 2.5] : [1, 1]
    const choice = this.pick<'walk' | 'run' | 'sit' | 'sleep' | 'follow' | 'sulk' | 'beg' | 'yawn'>(
      [
        ['walk', lean(['bored', 'curious'], 3) * walkAge],
        ['run', lean(['playful'], s.energy > 60 ? 0.6 : 0.2) * runAge * runDrowsy],
        ['sit', lean(['content'], 1.5)],
        [
          'sleep',
          lean(['sleepy'], s.energy < 25 ? 6 : s.energy < 50 ? 0.8 : 0.1) * sleepAge * sleepDrowsy
        ],
        ['follow', lean(['clingy'], s.affection > 75 ? 2.5 : s.affection > 55 ? 0.6 : 0, 1)],
        ['sulk', lean(['sulky', 'grumpy'], s.affection < 25 ? 5 : s.affection < 40 ? 0.5 : 0, 0.6)],
        ['beg', lean(['hungry'], s.hunger > TUNING.hungryAt ? 3 : 0)], // goes to JM for food
        ['yawn', this.drowsy ? 2 : 0.35]
      ]
    )
    switch (choice) {
      case 'walk':
      case 'run':
        return this.wander(choice === 'run')
      case 'sleep':
        return this.sleep()
      case 'follow':
        this.followUntil = this.d.now() + this.rand(...TUNING.followMs)
        return this.comeHere()
      case 'sulk':
        return this.sulk()
      case 'beg':
        this.chirp('begging')
        return this.comeHere()
      case 'yawn':
        return this.yawn()
      default:
        return this.idle()
    }
  }

  /** One step of the soul's plan, done with the body's own moves. */
  private runStep(step: PlanStep): void {
    const s = this.getStats()
    switch (step) {
      case 'walk_to_cursor':
        return this.comeHere()
      case 'wander':
        return this.wander(false)
      case 'zoomies':
        return s.energy > 15 ? this.wander(true) : this.idle()
      case 'sit':
        return this.idle(this.rand(4000, 8000))
      case 'loaf':
        return this.idle(this.rand(20_000, 40_000))
      case 'stare':
        return this.idle(this.rand(8000, 15_000))
      case 'nap':
        return this.sleep(this.rand(60_000, 240_000))
      case 'meow':
        this.say(this.planSay || meowForMood(this.mood(), this.d.random))
        this.planSay = ''
        return this.idle(this.rand(2500, 4000))
      case 'rub_cursor': {
        const c = this.cursorInfo.p
        const here = this.d.world.screenAt(this.position())
        if (this.d.world.screenAt(c).id !== here.id) return this.comeHere()
        return this.rubAgainst(c, here)
      }
      case 'follow':
        this.followUntil = this.d.now() + this.rand(...TUNING.followMs)
        return this.comeHere()
      case 'sulk':
        return this.sulk()
      case 'beg_food':
        this.chirp('begging', true)
        return this.comeHere()
    }
  }

  /** A meow on the spot (no AI), as often as the "how annoying" setting allows. */
  private chirp(moment: Moment, always = false): void {
    const c = this.d.chatty?.() ?? CHATTY.medium
    const now = this.d.now()
    if (!always && (now - this.lastSayAt < c.gapMs || this.d.random() > c.chance)) return
    this.say(meowFor(moment, this.d.random))
  }

  private idle(ms = this.rand(3000, 9000), p: Point = this.position()): void {
    this.enter('idle')
    this.set('sit', { kind: 'still', x: p.x, y: p.y })
    this.after(ms, () => this.decide())
  }

  private sleep(ms = this.rand(45_000, 180_000)): void {
    const p = this.position()
    this.enter('sleep')
    this.set('sleep', { kind: 'still', x: p.x, y: p.y })
    this.after(ms, () => this.idle())
  }

  private purr(ms: number, at: Point = this.position()): void {
    this.enter('purr')
    this.set('purr', { kind: 'still', x: at.x, y: at.y })
    this.after(ms, () => this.idle())
  }

  /** Back turned on JM; ignores the cursor until petted a lot or it gets over it. */
  private sulk(): void {
    const p = this.position()
    const away: 1 | -1 = this.cursorInfo.p.x >= p.x ? -1 : 1
    this.enter('sulk')
    this.set('sulk', { kind: 'still', x: p.x, y: p.y }, away)
    this.after(this.rand(10_000, 25_000), () => this.idle())
  }

  /** Sitting: eyes on the cursor while it moves nearby, turning to face it. */
  private watch(c: CursorInfo, dx: number): void {
    const now = this.d.now()
    const near = Math.abs(dx) <= TUNING.watchRange
    const anim: AnimName = near && c.stillMs < TUNING.watchAfterMoveMs ? 'watch' : 'sit'
    let facing = this.state.facing
    if (near && Math.abs(dx) > 12 && now - this.facingAt > 400) facing = dx > 0 ? 1 : -1
    if (anim === this.state.anim && facing === this.state.facing) return
    if (facing !== this.state.facing) this.facingAt = now
    this.set(anim, this.state.motion, facing)
  }

  /** Walk a random distance, turning around when there is no room ahead. */
  private wander(run: boolean): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const [min, max] = this.d.world.walkRange(s, this.halfWidth(s))
    const dist = this.rand(80, run ? 700 : 450)
    let dir = this.d.random() < 0.5 ? -1 : 1
    if (p.x + dir * dist > max || p.x + dir * dist < min) dir = -dir
    this.walkTo(p.x + dir * dist, run, s)
  }

  /** Walk to the cursor, stopping just beside it. Walks in from the side of another monitor. */
  private comeHere(): void {
    const c = this.cursorInfo.p
    const target = this.d.world.screenAt(c)
    const here = this.d.world.screenAt(this.position())
    if (target.id !== here.id) {
      const half = this.halfWidth(target)
      const left = target.workArea.x
      const right = left + target.workArea.width
      const x = c.x - left < right - c.x ? left - half : right + half
      this.set('sit', { kind: 'still', x, y: this.d.world.floorY(target) })
    }
    const from = this.position().x
    const gap = Math.sign(c.x - from) * 40
    this.walkTo(c.x - gap, Math.abs(c.x - from) > 400, target)
  }

  /** Walk toward a moving target without restarting the walk on every tiny change. */
  private chaseX(x: number, run: boolean, s: Screen): void {
    const now = this.d.now()
    if (now < this.retargetAt) return
    const moving = this.mode === 'walk' || this.mode === 'run'
    const sameGait = (this.mode === 'run') === run
    if (moving && sameGait && this.walkTarget !== null && Math.abs(this.walkTarget - x) < 50) return
    this.retargetAt = now + TUNING.retargetMs
    this.walkTo(x, run, s)
  }

  private walkTo(targetX: number, run: boolean, s: Screen, then?: (at: Point) => void): void {
    const p = this.position()
    const floor = this.d.world.floorY(s)
    const [min, max] = this.d.world.walkRange(s, this.halfWidth(s))
    const tx = clamp(targetX, min, max)
    const dx = tx - p.x
    if (Math.abs(dx) < 2) {
      const at = { x: p.x, y: floor }
      return then ? then(at) : this.idle(undefined, at)
    }
    const speed = run ? this.d.pet.speed.run : this.d.pet.speed.walk
    const ms = (Math.abs(dx) / speed) * 1000
    const now = this.d.now()
    this.enter(run ? 'run' : 'walk')
    this.walkTarget = targetX
    this.set(
      run ? 'run' : 'walk',
      { kind: 'line', x: p.x, y: floor, vx: Math.sign(dx) * speed, t0: now, t1: now + ms },
      dx > 0 ? 1 : -1
    )
    // Arrive exactly on the target (no rounding drift).
    const at = { x: tx, y: floor }
    this.after(ms, () => (then ? then(at) : this.idle(undefined, at)))
  }

  // ---------- tricks and answers ----------

  /** A trick on the spot (roll over, dance), then back to sitting. */
  private trick(anim: 'roll' | 'dance', ms: number): void {
    const p = this.position()
    const floor = this.d.world.floorY(this.d.world.screenAt(p))
    this.enter(anim)
    this.set(anim, { kind: 'still', x: p.x, y: floor })
    this.after(ms, () => this.idle())
  }

  /** "Go away": walks off to the far side of the screen from JM and sits there a while. */
  private goAway(): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const [min, max] = this.d.world.walkRange(s, this.halfWidth(s))
    const target = this.cursorInfo.p.x >= p.x ? min : max
    this.say('mrrh.')
    this.walkTo(target, Math.abs(target - p.x) > 500, s, (at) =>
      this.idle(this.rand(15_000, 25_000), at)
    )
  }

  /** Called by name: turns to JM and answers. */
  private lookUp(): void {
    const p = this.position()
    const facing: 1 | -1 = this.cursorInfo.p.x >= p.x ? 1 : -1
    this.enter('idle')
    this.set('watch', { kind: 'still', x: p.x, y: p.y }, facing)
    this.say('mrrp?')
    this.after(this.rand(4000, 7000), () => this.decide())
  }

  /** Not in the mood: back turned, a little "hmph". */
  private refuse(): void {
    const p = this.position()
    const away: 1 | -1 = this.cursorInfo.p.x >= p.x ? -1 : 1
    this.enter('sulk')
    this.set('sulk', { kind: 'still', x: p.x, y: p.y }, away)
    this.say(['hmph.', '...', 'mrrh.'][Math.floor(this.d.random() * 3) % 3])
    this.after(this.rand(3000, 5000), () => this.idle())
  }

  // ---------- bed (while the AI mind is out) ----------

  /** Walk to its bed (near the right edge of the screen it is on) and sleep there. */
  private goToBed(): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const floor = this.d.world.floorY(s)
    const bedOnThisScreen =
      this.bed !== null && this.d.world.screenAt({ x: this.bed.x, y: this.bed.y - 1 }).id === s.id
    if (!bedOnThisScreen) {
      const [, max] = this.d.world.walkRange(s, this.halfWidth(s))
      this.bed = { x: max - this.halfWidth(s), y: floor }
    }
    const bed = this.bed!
    this.walkTo(bed.x, Math.abs(bed.x - p.x) > 600, s, () => this.sleepInBed())
  }

  private sleepInBed(): void {
    const bed = this.bed
    if (!bed) return this.idle()
    this.enter('sleep')
    this.set('sleep', { kind: 'still', x: bed.x, y: bed.y })
    // It sleeps until the mind wakes it; this only re-checks now and then.
    this.after(10 * 60_000, () => this.decide())
  }

  /** The mind is back: stretch, then carry on. The bed goes away once it is up. */
  private wakeFromBed(): void {
    const p = this.position()
    if (this.mode === 'sleep' && !this.state.hidden) {
      this.enter('stretch')
      this.set('stretch', { kind: 'still', x: p.x, y: p.y })
      this.after(1800, () => {
        this.bed = null
        this.idle()
      })
      return
    }
    this.bed = null
    this.set(this.state.anim, this.state.motion)
  }

  private yawn(): void {
    const p = this.position()
    this.enter('yawn')
    this.set('yawn', { kind: 'still', x: p.x, y: p.y })
    this.after(1800, () => this.idle())
  }

  // ---------- pounce ----------

  private crouch(target: Point, s: Screen): void {
    const p = this.position()
    this.enter('crouch')
    this.set(
      'crouch',
      { kind: 'still', x: p.x, y: this.d.world.floorY(s) },
      target.x >= p.x ? 1 : -1
    )
    this.after(this.rand(...TUNING.crouchMs), () => this.leap(s))
  }

  /** Jump at wherever the cursor is now, high enough for its paws to reach it. */
  private leap(s: Screen): void {
    const now = this.d.now()
    const c = this.cursorInfo.p
    const p = this.position()
    const floor = this.d.world.floorY(s)
    const [minX, maxX] = this.d.world.walkRange(s, this.halfWidth(s))
    const tx = clamp(clamp(c.x, p.x - TUNING.leapMaxX, p.x + TUNING.leapMaxX), minX, maxX)
    const height = clamp(floor - c.y - this.bodyHeight(s) * 0.5, 24, 320)
    const vy = -Math.sqrt(2 * GRAVITY * height)
    const air = (2 * -vy) / GRAVITY
    const vx = (tx - p.x) / air
    const [lo, hi] = this.state.laser ? TUNING.laserPounceCooldown : TUNING.pounceCooldown
    this.pounceReadyAt = now + this.rand(lo, hi)
    const motion: FallMotion = {
      kind: 'fall',
      x: p.x,
      y: floor,
      vx,
      vy,
      t0: now,
      floorY: floor,
      minX,
      maxX
    }
    const landed = positionAt(motion, Infinity, c)
    this.enter('pounce')
    this.set('pounce', motion, vx > 1 ? 1 : vx < -1 ? -1 : this.state.facing)
    this.after(fallSeconds(motion) * 1000, () => this.landPounce(landed, s))
  }

  private landPounce(at: Point, s: Screen): void {
    const c = this.cursorInfo.p
    const caught =
      Math.abs(c.x - at.x) < 80 && this.d.world.floorY(s) - c.y < this.bodyHeight(s) * 2.5
    if (caught) {
      this.affect({ affection: 1 })
      this.d.onEvent?.('caught')
      this.purr(1200, at) // got it!
      return this.chirp('caught')
    }
    this.idle(this.rand(800, 2500), at)
  }

  // ---------- rub ----------

  private rubAgainst(c: Point, s: Screen): void {
    const p = this.position()
    const side: 1 | -1 = c.x >= p.x ? 1 : -1
    const spot = c.x - side * this.halfWidth(s) * 0.85 // head ends up against the cursor
    if (Math.abs(spot - p.x) < 6) return this.rub(side, p)
    this.walkTo(spot, false, s, (at) => this.rub(side, at))
  }

  private rub(side: 1 | -1, at: Point): void {
    this.enter('rub')
    this.affect({ affection: 1.5 })
    this.d.onEvent?.('rubbed')
    this.set('rub', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(2500, 4000), () => this.idle())
  }

  // ---------- food ----------

  private feed(): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const [min, max] = this.d.world.walkRange(s, this.halfWidth(s))
    const gap = this.halfWidth(s) * 2.2
    let x = p.x + this.state.facing * gap
    if (x < min || x > max) x = p.x - this.state.facing * gap
    this.setBowl({ x: clamp(x, min, max), y: this.d.world.floorY(s), full: true })
    this.goEat()
  }

  private goEat(): void {
    const bowl = this.bowl
    if (!bowl?.full) return this.idle()
    const p = this.position()
    const s = this.d.world.screenAt({ x: bowl.x, y: bowl.y - 1 })
    const side: 1 | -1 = bowl.x >= p.x ? 1 : -1
    const spot = bowl.x - side * mouthReach(this.d.pet) * this.scale(s)
    if (Math.abs(spot - p.x) < 4) return this.eat(side, { x: p.x, y: bowl.y })
    this.walkTo(spot, false, s, (at) => this.eat(side, at))
  }

  private eat(side: 1 | -1, at: Point): void {
    this.enter('eat')
    this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(5000, 7000), () => {
      this.affect({ hunger: -60, affection: 6 })
      this.d.onEvent?.('fed')
      if (this.bowl) this.setBowl({ ...this.bowl, full: false }, 15_000)
      this.purr(2000, at)
      this.chirp('fed', true)
    })
  }

  private treat(): void {
    this.affect({ hunger: -15, affection: 4 })
    this.d.onEvent?.('treat')
    this.purr(2500)
    this.chirp('fed', true)
  }

  private setBowl(bowl: Bowl | null, removeAfterMs?: number): void {
    if (this.bowlTimer !== null) this.d.clearTimer(this.bowlTimer)
    this.bowlTimer = null
    this.bowl = bowl
    if (bowl && removeAfterMs) {
      this.bowlTimer = this.d.setTimer(() => {
        this.bowlTimer = null
        this.bowl = null
        this.set(this.state.anim, this.state.motion) // tell the overlays it is gone
      }, removeAfterMs)
    }
  }

  // ---------- laser ----------

  private toggleLaser(): void {
    if (this.state.laser) return this.stopLaser()
    if (this.mode === 'held' || this.mode === 'fall') return
    this.laserUntil = this.d.now() + TUNING.laserMs
    this.state = { ...this.state, laser: true }
    this.d.onEvent?.('laser')
    if (this.mode === 'pounce' || this.mode === 'crouch')
      this.set(this.state.anim, this.state.motion)
    else this.idle()
    this.chirp('laser', true)
  }

  private stopLaser(): void {
    this.laserUntil = 0
    this.state = { ...this.state, laser: false }
    const busy = ['held', 'fall', 'pounce', 'crouch', 'sleep'].includes(this.mode)
    if (busy) this.set(this.state.anim, this.state.motion)
    else this.idle()
  }

  /** Laser play: run after the cursor and pounce on it whenever it is close. */
  private chase(c: CursorInfo, s: Screen, sameScreen: boolean, dx: number, up: number): void {
    if (this.mode === 'sleep' || this.mode === 'eat') return
    if (this.stats.energy < 12) {
      this.stopLaser()
      return this.sleep() // played out
    }
    if (!sameScreen) {
      if (this.mode !== 'walk' && this.mode !== 'run') this.comeHere()
      return
    }
    const now = this.d.now()
    if (Math.abs(dx) < 170 && up > -20 && up < 260 && now >= this.pounceReadyAt) {
      return this.crouch(c.p, s)
    }
    if (Math.abs(dx) > 50) return this.chaseX(c.p.x - Math.sign(dx) * 20, true, s)
    if (this.mode !== 'idle') this.idle(undefined)
    else this.watch(c, dx)
  }

  // ---------- falling ----------

  private fallFrom(p: Point, s: Screen, vx: number, vy: number): void {
    const floorY = this.d.world.floorY(s)
    const [minX, maxX] = this.d.world.walkRange(s, this.halfWidth(s))
    const motion: FallMotion = {
      kind: 'fall',
      x: clamp(p.x, minX, maxX),
      y: Math.min(p.y, floorY),
      vx,
      vy,
      t0: this.d.now(),
      floorY,
      minX,
      maxX
    }
    const facing = vx > 30 ? 1 : vx < -30 ? -1 : this.state.facing
    this.enter('fall')
    this.set('fall', motion, facing)
    const landed = positionAt(motion, Infinity, this.d.cursor())
    this.after(fallSeconds(motion) * 1000, () => this.idle(this.rand(2500, 5000), landed))
  }

  /** Fall if it is above the floor, otherwise stand on it. */
  private settle(): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const floor = this.d.world.floorY(s)
    if (p.y < floor - 1) return this.fallFrom(p, s, 0, 0)
    this.idle(undefined, { x: p.x, y: floor })
  }

  // ---------- helpers ----------

  private enter(mode: Mode): void {
    this.tickStats()
    this.mode = mode
    this.walkTarget = null
    if (this.timer !== null) this.d.clearTimer(this.timer)
    this.timer = null
  }

  private after(ms: number, fn: () => void): void {
    if (this.timer !== null) this.d.clearTimer(this.timer)
    this.timer = this.d.setTimer(() => {
      this.timer = null
      fn()
    }, ms)
  }

  private set(anim: AnimName, motion: Motion, facing: 1 | -1 = this.state.facing): void {
    const hungry = this.getStats().hunger > TUNING.hungryAt && this.mode !== 'eat'
    const talking = this.saying && this.saying.until > this.d.now() ? this.saying : null
    this.state = {
      anim,
      motion,
      facing,
      hidden: this.state.hidden,
      need: hungry ? 'food' : null,
      bowl: this.bowl ? { ...this.bowl } : null,
      laser: this.state.laser,
      say: talking ? { ...talking } : null,
      bed: this.bed ? { ...this.bed } : null,
      drowsy: this.drowsy,
      seq: this.state.seq + 1
    }
    this.d.emit(this.state)
  }

  private tickStats(): void {
    const now = this.d.now()
    this.stats = drift(this.stats, (now - this.statsAt) / 60_000, EFFORT[this.mode])
    this.statsAt = now
  }

  private affect(d: Partial<Stats>): void {
    this.tickStats()
    this.stats = change(this.stats, d)
  }

  private scale(s: Screen): number {
    return pixelScale(this.d.pet.scale, s.scaleFactor)
  }

  private halfWidth(s: Screen): number {
    return (this.d.pet.frameWidth * this.scale(s)) / 2 - 4
  }

  private bodyHeight(s: Screen): number {
    return this.d.pet.frameHeight * this.scale(s) * 0.8
  }

  /** From the scruff (under the cursor) down to the feet. */
  private holdToFeet(s: Screen): number {
    const [, ay] = anchorOf(this.d.pet, 'dangle')
    const [, fy] = anchorOf(this.d.pet, 'fall')
    return (fy - ay) * this.d.pet.frameHeight * this.scale(s)
  }

  private rand(min: number, max: number): number {
    return min + this.d.random() * (max - min)
  }

  private pick<T>(options: [T, number][]): T {
    const total = options.reduce((sum, [, w]) => sum + w, 0)
    let r = this.d.random() * total
    for (const [value, w] of options) {
      if ((r -= w) < 0) return value
    }
    return options[options.length - 1][0]
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max)
}
