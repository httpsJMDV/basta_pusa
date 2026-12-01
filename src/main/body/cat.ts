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
  Rect,
  Stats
} from '../../shared/types'
import { GRAVITY, fallSeconds, positionAt } from '../../shared/motion'
import { anchorOf, mouthReach, pixelScale } from '../../shared/pet'
import { intersect, shownFraction } from '../../shared/rects'
import type { PlanStep } from '../soul/plan'
import { CHATTY, bubbleMs, meowFor, meowForMood, type Moment } from '../soul/speech'
import { START_STATS, change, drift, moodOf, type Activity } from './stats'
import { ledgeGround, sameLedge, type Ground, type Ledge, type Screen, type World } from './world'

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
  | 'knocked_window'
  | 'paused_video'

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
  /** Pranks on JM's windows. Never closing one: there is no way to. */
  mischief?: Mischief
}

export interface Mischief {
  /** JM's switch in the tray. */
  allowed(): boolean
  /** Seconds since JM last touched the mouse or keyboard. */
  idleSeconds(): number
  /** JM typed in the last few seconds: no knocking their window down mid-sentence. */
  typing(): boolean
  /** Minimize a window; false when it could not be. */
  minimize(win: number): boolean
  /** Bring back a window it minimized, if it is still down; false otherwise. */
  restore(win: number): boolean
  /** The media play/pause key (pauses or plays the video that is playing). */
  playPause(): void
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
  | 'jump'
  | 'climb'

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
  dance: 'active',
  jump: 'busy',
  climb: 'busy'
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
  hungryAt: 70,
  /** Highest it jumps up onto a window or line, and how far across. */
  jumpUp: 380,
  jumpAcross: 420,
  /** When it goes for a walk, how often it climbs or hops somewhere instead. */
  exploreChance: 0.35,
  /** Less than this much of it showing: it is hidden inside a window. */
  insideBelow: 0.15,
  /** Climbing the side of the screen, compared with its walking speed (cats climb fast). */
  climbSpeed: 2.2,
  /** Between pranks; after knocking a window down, when it brings it back; a video's pause. */
  mischiefCooldown: [8 * 60_000, 18 * 60_000],
  mischiefChance: 0.3,
  restoreAfter: [40_000, 120_000],
  resumeAfter: [8_000, 25_000],
  /** Where a window's minimize button is, from its top right corner (DIPs). */
  minimizeFromRight: 115,
  minimizeFromTop: 16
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
  /** The window ledge it is on (null: the floor). Kept while it is away in another tab. */
  private onLedge: Ledge | null = null
  /** Hidden inside a window: others cover it, or its tab is not showing. */
  private inside = false
  private mischiefReadyAt = 0
  /** Windows it knocked down, and when it will bring each back. */
  private knocked: { win: number; at: number }[] = []
  /** A video it paused, and when it will start it again. */
  private paused: { win: number; at: number } | null = null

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
      cover: [],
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
      dance: 'dancing',
      jump: 'jumping',
      climb: 'climbing the side of the screen'
    }
    if (this.paused) return 'watching the video it paused'
    if (this.mode === 'sleep' && this.bed) return 'sleeping in its bed'
    if (this.state.laser) return 'playing laser'
    const where = this.inside
      ? ' hidden inside a window'
      : this.onLedge?.kind === 'top'
        ? ' on top of a window'
        : this.onLedge
          ? ' up on a line inside a window'
          : ''
    return words[this.mode] + where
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
    this.walkIn(s, s.workArea.x - half, min + 120 + this.d.random() * 300, false)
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
    this.fallFrom(feet, clamp(velocity.x * 0.5, -900, 900), clamp(velocity.y * 0.5, -1100, 600))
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
    if (['crouch', 'yawn', 'stretch', 'roll', 'dance', 'jump', 'climb'].includes(this.mode)) return
    if (this.inside) return // hidden in a window: it cannot see the cursor

    const here = this.position()
    const s = this.d.world.screenAt(here)
    const sameScreen = this.d.world.screenAt(c.p).id === s.id
    const dx = c.p.x - here.x
    const up = here.y - c.p.y // how high above the cat's feet the cursor is

    if (this.state.laser) return this.chase(c, sameScreen, dx, up)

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
    if (darting && canPounce) return this.crouch(c.p)

    const following = now < this.followUntil
    if (moving) {
      if (following) this.chaseX(c.p.x - Math.sign(dx) * 60, Math.abs(dx) > 500)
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
      return this.chaseX(c.p.x - Math.sign(dx) * 60, Math.abs(dx) > 500)
    }
    this.watch(c, dx)
  }

  command(c: CatCommand): void {
    if (this.state.hidden) return
    if (c === 'laser') return this.toggleLaser()
    if (this.mode === 'held' || this.mode === 'fall' || this.mode === 'pounce') return
    if (this.mode === 'crouch' || this.mode === 'jump' || this.mode === 'climb') return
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

  /**
   * The windows changed (moved, closed, minimized, came to the front, switched tab). Standing
   * on a window that moved, it rides along. If what it stood on is gone, it falls. If windows
   * in front now cover it, or its tab is no longer showing, it is hidden inside its window.
   */
  surfacesChanged(moved: Map<number, Point>): void {
    const m = this.state.motion
    const grounded = m.kind === 'still' || m.kind === 'line'
    const on = this.onLedge
    if (!this.state.hidden && this.mode !== 'held' && grounded && on) {
      const d = moved.get(on.win)
      if (d) {
        this.onLedge = { ...on, x0: on.x0 + d.x, x1: on.x1 + d.x, y: on.y + d.y }
        this.set(this.state.anim, { ...m, x: m.x + d.x, y: m.y + d.y })
      }
      const p = this.position()
      if (this.awayInTab()) {
        if (this.mode === 'walk' || this.mode === 'run') return this.idle(undefined, p)
      } else if (!this.groundAt(p)) {
        return this.fallFrom(p, 0, 0)
      }
    }
    const wasInside = this.inside
    this.set(this.state.anim, this.state.motion) // new cover for the overlays
    if (wasInside && !this.inside && this.mode !== 'sleep') this.chirp('woken')
  }

  /** Developers only: climb to the highest line that reaches a side of the screen, if any. */
  devClimb(): boolean {
    const g = this.groundAt()
    if (!g || this.mode === 'held') return false
    const half = this.half()
    const target = this.d.world
      .openLedges(half * 2.4)
      .filter((l) => !sameLedge(l, g.ledge) && this.wallBeside(l, g) !== 0 && l.y < g.y - 60)
      // The side nearer the cat first, then the highest line on it.
      .sort((a, b) => {
        const p = this.position().x
        const da = Math.abs(p - (this.wallBeside(a, g) > 0 ? a.x1 : a.x0))
        const db = Math.abs(p - (this.wallBeside(b, g) > 0 ? b.x1 : b.x0))
        return Math.abs(da - db) > 400 ? da - db : a.y - b.y
      })[0]
    if (!target) return false
    this.climbTo(target, this.wallBeside(target, g) as 1 | -1)
    return true
  }

  // ---------- its own choices ----------

  /** What next: food in the bowl first, then the soul's plan, then its own odds. */
  private decide(): void {
    if (this.state.laser) return this.idle()
    const s = this.getStats()
    if (this.bowl?.full && s.hunger > 15) return this.goEat()
    // Out of sight inside a window, it only naps or loafs until it is seen again.
    if (this.inside)
      return this.d.random() < 0.6 ? this.sleep() : this.idle(this.rand(20_000, 60_000))
    if (this.mindAsleep) return this.goToBed()
    if (this.tryMischief()) return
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
        const p = this.position()
        const here = this.d.world.screenAt(p)
        const level = Math.abs(p.y - c.y) < TUNING.rubRangeUp
        if (this.d.world.screenAt(c).id !== here.id || !level) return this.comeHere()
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

  /**
   * Walk a random distance along whatever it stands on, turning around when there is no room
   * ahead. Now and then it explores instead: up onto a window or a line, or down off one.
   */
  private wander(run: boolean): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const m = this.soulMood && this.soulMood.until > this.d.now() ? this.soulMood.mood : null
    const curious = m === 'curious' || m === 'playful' ? 1.6 : 1
    if (this.d.random() < TUNING.exploreChance * curious && this.explore(g)) return
    const dist = this.rand(80, run ? 700 : 450)
    let dir = this.d.random() < 0.5 ? -1 : 1
    if (p.x + dir * dist > g.max || p.x + dir * dist < g.min) dir = -dir
    this.walkTo(p.x + dir * dist, run)
  }

  /** Walk to the cursor, stopping just beside it. Walks in from the side of another monitor. */
  private comeHere(): void {
    const c = this.cursorInfo.p
    const p = this.position()
    const g = this.groundAt(p)
    if (g?.ledge) {
      // Up on a window: stays up if JM is along this ledge, otherwise hops down toward JM.
      const along = c.x >= g.min - 150 && c.x <= g.max + 150 && c.y <= g.y + 60 && c.y > g.y - 400
      if (!along) return this.hopDown(c.x >= p.x ? 1 : -1, () => this.comeHere())
      return this.walkTo(c.x - Math.sign(c.x - p.x) * 40, Math.abs(c.x - p.x) > 400)
    }
    const target = this.d.world.screenAt(c)
    const here = this.d.world.screenAt(p)
    if (target.id !== here.id) {
      // Off this monitor and in from the side of the one JM is on.
      const half = this.halfWidth(target)
      const left = target.workArea.x
      const right = left + target.workArea.width
      const x = c.x - left < right - c.x ? left - half : right + half
      const [min, max] = this.d.world.walkRange(target, half)
      const tx = clamp(c.x - Math.sign(c.x - x) * 40, min, max)
      return this.walkIn(target, x, tx, Math.abs(tx - x) > 400)
    }
    const gap = Math.sign(c.x - p.x) * 40
    this.walkTo(c.x - gap, Math.abs(c.x - p.x) > 400)
  }

  /** Walk in on a screen's floor from just off its side (`fromX`) to `tx`. */
  private walkIn(s: Screen, fromX: number, tx: number, run: boolean): void {
    const y = this.d.world.floorY(s)
    const speed = run ? this.d.pet.speed.run : this.d.pet.speed.walk
    const ms = (Math.abs(tx - fromX) / speed) * 1000
    const now = this.d.now()
    const dir: 1 | -1 = tx >= fromX ? 1 : -1
    this.enter(run ? 'run' : 'walk')
    this.walkTarget = tx
    this.set(
      run ? 'run' : 'walk',
      { kind: 'line', x: fromX, y, vx: dir * speed, t0: now, t1: now + ms },
      dir
    )
    this.after(ms, () => this.idle(undefined, { x: tx, y }))
  }

  /** Walk toward a moving target without restarting the walk on every tiny change. */
  private chaseX(x: number, run: boolean): void {
    const now = this.d.now()
    if (now < this.retargetAt) return
    const moving = this.mode === 'walk' || this.mode === 'run'
    const sameGait = (this.mode === 'run') === run
    if (moving && sameGait && this.walkTarget !== null && Math.abs(this.walkTarget - x) < 50) return
    this.retargetAt = now + TUNING.retargetMs
    this.walkTo(x, run)
  }

  /** Walk along whatever it stands on (the floor, a window's top, a line) to `targetX`. */
  private walkTo(targetX: number, run: boolean, then?: (at: Point) => void): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    // From just off the screen's side (walking in from another monitor) it may walk in.
    const tx = clamp(targetX, g.min, g.max)
    const dx = tx - p.x
    if (Math.abs(dx) < 2) {
      const at = { x: p.x, y: g.y }
      return then ? then(at) : this.idle(undefined, at)
    }
    const speed = run ? this.d.pet.speed.run : this.d.pet.speed.walk
    const ms = (Math.abs(dx) / speed) * 1000
    const now = this.d.now()
    this.enter(run ? 'run' : 'walk')
    this.walkTarget = targetX
    this.set(
      run ? 'run' : 'walk',
      { kind: 'line', x: p.x, y: g.y, vx: Math.sign(dx) * speed, t0: now, t1: now + ms },
      dx > 0 ? 1 : -1
    )
    // Where the walk ends, read when it ends: the window it is on may have moved meanwhile.
    this.after(ms, () => {
      const at = this.position()
      if (then) then(at)
      else this.idle(undefined, at)
    })
  }

  // ---------- exploring windows ----------

  /** Pick somewhere to go up or down to. False when there is nowhere. */
  private explore(g: Ground): boolean {
    const half = this.half()
    const options: [() => void, number][] = []
    for (const l of this.d.world.openLedges(half * 2.4)) {
      if (sameLedge(l, g.ledge)) continue
      const lg = ledgeGround(l, half)
      const across = Math.max(0, lg.min - g.max, g.min - lg.max)
      const rise = g.y - l.y
      if (rise > 30 && rise <= TUNING.jumpUp && across <= TUNING.jumpAcross)
        options.push([() => this.jumpTo(l), 3])
      // Too high to jump, but it reaches the side of the screen: climb up the side.
      const wall = this.wallBeside(l, g)
      if (wall !== 0 && rise > TUNING.jumpUp * 0.6) options.push([() => this.climbTo(l, wall), 2])
    }
    if (g.ledge) options.push([() => this.hopDown(this.d.random() < 0.5 ? -1 : 1), 2])
    if (options.length === 0) return false
    this.pick(options)()
    return true
  }

  /**
   * Which side of the screen (1 right, -1 left) both the ledge and the ground it stands on
   * reach, so it can climb from one to the other; 0 when there is none.
   */
  private wallBeside(l: Ledge, g: Ground): 1 | -1 | 0 {
    const s = this.d.world.screenAt({ x: (l.x0 + l.x1) / 2, y: l.y })
    if (s.id !== this.d.world.screenAt(this.position()).id) return 0
    const left = s.workArea.x
    const right = left + s.workArea.width
    const half = this.halfWidth(s)
    // A line stopping a little short of the side (a scrollbar, a margin) is a short step away.
    if (l.x1 >= right - half && g.max >= right - half - 6) return 1
    if (l.x0 <= left + half && g.min <= left + half + 6) return -1
    return 0
  }

  /** Walk to the side of the screen, climb up it, and step onto the ledge at the top. */
  private climbTo(target: Ledge, side: 1 | -1): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const s = this.d.world.screenAt(p)
    const half = this.halfWidth(s)
    const wallX = side > 0 ? s.workArea.x + s.workArea.width : s.workArea.x
    const foot = side > 0 ? g.max : g.min
    this.walkTo(foot, Math.abs(foot - p.x) > 400, (at) => {
      // Clinging to the side, body upright, its middle where its feet were.
      const from = at.y - half
      const to = target.y - half
      const speed = this.d.pet.speed.walk * TUNING.climbSpeed
      const ms = (Math.max(0, from - to) / speed) * 1000
      const now = this.d.now()
      this.enter('climb')
      this.set(
        'climb',
        { kind: 'line', x: wallX, y: from, vx: 0, vy: -speed, t0: now, t1: now + ms },
        side
      )
      this.after(ms, () => {
        // Over the top, if the ledge is still there; otherwise it lets go.
        const now = this.d.world.ledges().find((l) => sameLedge(l, target))
        if (!now) return this.fallFrom({ x: wallX - side * half, y: to + half }, -side * 120, 0)
        const lg = ledgeGround(now, half)
        const step = { x: clamp(wallX - side * half * 1.2, lg.min, lg.max), y: now.y }
        this.enter('idle')
        this.set('sit', { kind: 'still', x: step.x, y: step.y }, side > 0 ? -1 : 1)
        this.after(this.rand(2500, 6000), () => this.decide())
      })
    })
  }

  /** Walk under (or as close as it can to) a ledge above, crouch, and jump up onto it. */
  private jumpTo(target: Ledge): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const lg = ledgeGround(target, this.half())
    const land = clamp(p.x, lg.min, lg.max)
    const takeoff = clamp(land, g.min, g.max)
    this.walkTo(takeoff, false, (at) => {
      this.enter('crouch')
      this.set('crouch', { kind: 'still', x: at.x, y: at.y }, land >= at.x ? 1 : -1)
      this.after(this.rand(300, 600), () => {
        // The ledge may have moved while it got ready.
        const now = this.d.world.ledges().find((l) => sameLedge(l, target) || l.win === target.win)
        if (!now) return this.idle(undefined, at)
        const lg2 = ledgeGround(now, this.half())
        this.leapOnto(at, clamp(land, lg2.min, lg2.max), now.y)
      })
    })
  }

  /** The jump itself: up and over, coming down onto height `ty` at `tx`. */
  private leapOnto(from: Point, tx: number, ty: number): void {
    const rise = from.y - ty
    const vy = -Math.sqrt(2 * GRAVITY * (Math.max(rise, 0) + 40))
    const air = (-vy + Math.sqrt(Math.max(0, vy * vy - 2 * GRAVITY * rise))) / GRAVITY
    const s = this.d.world.screenAt(from)
    const [minX, maxX] = this.d.world.walkRange(s, this.halfWidth(s))
    const vx = (tx - from.x) / air
    const motion: FallMotion = {
      kind: 'fall',
      x: from.x,
      y: from.y,
      vx,
      vy,
      t0: this.d.now(),
      floorY: ty,
      minX: Math.min(minX, tx, from.x),
      maxX: Math.max(maxX, tx, from.x)
    }
    this.enter('jump')
    this.set('pounce', motion, vx > 1 ? 1 : vx < -1 ? -1 : this.state.facing)
    const landed = positionAt(motion, Infinity, this.d.cursor())
    this.after(fallSeconds(motion) * 1000, () =>
      this.land(landed, () => this.idle(this.rand(2500, 6000), landed))
    )
  }

  /** Walk to the end of the ledge it is on and hop off, landing on whatever is below. */
  private hopDown(dir: 1 | -1, then?: () => void): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g?.ledge) return then ? then() : this.idle()
    this.walkTo(dir > 0 ? g.max : g.min, false, (at) => this.fallFrom(at, dir * 260, -320, then))
  }

  // ---------- mischief ----------

  /**
   * Now and then, when bored, grumpy or ignored: knock JM's window down (minimize it) by
   * swiping at its minimize button, or pause the YouTube video it is sitting in. It puts
   * things back later. True when it started something.
   */
  private tryMischief(): boolean {
    const m = this.d.mischief
    if (!m || this.inside || this.state.laser || !m.allowed()) return false
    const now = this.d.now()

    // Putting things back first: a paused video, then a knocked-down window.
    if (this.paused && now >= this.paused.at) {
      this.paused = null
      this.pawTap(() => m.playPause())
      return true
    }
    const due = this.knocked.find((k) => now >= k.at)
    if (due) {
      this.knocked = this.knocked.filter((k) => k !== due)
      if (m.restore(due.win)) {
        this.pawTap(() => this.say('mrrp!'))
        return true
      }
    }

    if (now < this.mischiefReadyAt || this.d.random() > TUNING.mischiefChance) return false
    const naughty = ['bored', 'grumpy', 'sulky', 'playful', 'clingy'].includes(this.mood())
    if (!naughty && m.idleSeconds() < 30) return false
    const on = this.onLedge
    const w = on && this.d.world.win(on.win)
    if (!w || w.busy) return false

    if (w.youtube && on.kind === 'line') {
      this.mischiefReadyAt = now + this.rand(...TUNING.mischiefCooldown)
      this.pawTap(() => {
        m.playPause()
        this.paused = { win: w.id, at: this.d.now() + this.rand(...TUNING.resumeAfter) }
        this.d.onEvent?.('paused_video')
      })
      return true
    }

    // Never mid-sentence, and a window filling the screen only while JM is away from it.
    if (m.typing() || (w.full && m.idleSeconds() < 30)) return false
    const button = {
      x: w.rect.x + w.rect.width - TUNING.minimizeFromRight,
      y: w.rect.y + TUNING.minimizeFromTop
    }
    const g = this.groundAt()
    if (!g) return false
    const rise = g.y - button.y
    const standX = clamp(button.x, g.min, g.max)
    if (rise < 40 || rise > TUNING.jumpUp + 60 || Math.abs(standX - button.x) > 160) return false
    this.mischiefReadyAt = now + this.rand(...TUNING.mischiefCooldown)
    this.walkTo(standX, false, (at) =>
      this.swipeAt(button, at, () => {
        if (!m.minimize(w.id)) return
        this.knocked.push({ win: w.id, at: this.d.now() + this.rand(...TUNING.restoreAfter) })
        this.d.onEvent?.('knocked_window')
      })
    )
    return true
  }

  /** Crouch, jump straight up so its paws reach `target`, swipe (`done`), and land. */
  private swipeAt(target: Point, at: Point, done: () => void): void {
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: at.x, y: at.y }, target.x >= at.x ? 1 : -1)
    this.after(this.rand(400, 700), () => {
      const s = this.d.world.screenAt(at)
      const height = Math.max(30, at.y - target.y - this.bodyHeight(s) * 0.6)
      const vy = -Math.sqrt(2 * GRAVITY * height)
      const motion: FallMotion = {
        kind: 'fall',
        x: at.x,
        y: at.y,
        vx: 0,
        vy,
        t0: this.d.now(),
        floorY: at.y,
        minX: at.x,
        maxX: at.x
      }
      this.enter('jump')
      this.set('pounce', motion)
      const top = (-vy / GRAVITY) * 1000
      this.after(top, () => {
        done()
        this.after(top, () => this.land(at, () => this.idle(this.rand(2500, 5000), at)))
      })
    })
  }

  /** A little crouch and a paw tap on the spot. */
  private pawTap(done: () => void): void {
    const p = this.position()
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: p.x, y: p.y })
    this.after(this.rand(500, 800), () => {
      done()
      this.idle(this.rand(2000, 4000), p)
    })
  }

  // ---------- tricks and answers ----------

  /** A trick on the spot (roll over, dance), then back to sitting. */
  private trick(anim: 'roll' | 'dance', ms: number): void {
    const p = this.position()
    this.enter(anim)
    this.set(anim, { kind: 'still', x: p.x, y: p.y })
    this.after(ms, () => this.idle())
  }

  /** "Go away": walks off to the far end of where it is from JM and sits there a while. */
  private goAway(): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const target = this.cursorInfo.p.x >= p.x ? g.min : g.max
    this.say('mrrh.')
    this.walkTo(target, Math.abs(target - p.x) > 500, (at) =>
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
    // The bed is on the floor: get down from any window first.
    if (Math.abs(p.y - floor) > 3) return this.hopDown(this.bedSide(p, s), () => this.goToBed())
    const bedOnThisScreen =
      this.bed !== null && this.d.world.screenAt({ x: this.bed.x, y: this.bed.y - 1 }).id === s.id
    if (!bedOnThisScreen) {
      const [, max] = this.d.world.walkRange(s, this.halfWidth(s))
      this.bed = { x: max - this.halfWidth(s), y: floor }
    }
    const bed = this.bed!
    this.walkTo(bed.x, Math.abs(bed.x - p.x) > 600, () => this.sleepInBed())
  }

  /** Which way the bed is (it goes at the right edge when there is none yet). */
  private bedSide(p: Point, s: Screen): 1 | -1 {
    const bedX = this.bed?.x ?? s.workArea.x + s.workArea.width
    return bedX >= p.x ? 1 : -1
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

  private crouch(target: Point): void {
    const p = this.position()
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: p.x, y: p.y }, target.x >= p.x ? 1 : -1)
    this.after(this.rand(...TUNING.crouchMs), () => this.leap())
  }

  /** Jump at wherever the cursor is now, high enough for its paws to reach it. */
  private leap(): void {
    const now = this.d.now()
    const c = this.cursorInfo.p
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const g = this.groundAt(p) ?? this.d.world.floorGround(s, this.halfWidth(s))
    const tx = clamp(clamp(c.x, p.x - TUNING.leapMaxX, p.x + TUNING.leapMaxX), g.min, g.max)
    const height = clamp(g.y - c.y - this.bodyHeight(s) * 0.5, 24, 320)
    const vy = -Math.sqrt(2 * GRAVITY * height)
    const air = (2 * -vy) / GRAVITY
    const vx = (tx - p.x) / air
    const [lo, hi] = this.state.laser ? TUNING.laserPounceCooldown : TUNING.pounceCooldown
    this.pounceReadyAt = now + this.rand(lo, hi)
    const motion: FallMotion = {
      kind: 'fall',
      x: p.x,
      y: g.y,
      vx,
      vy,
      t0: now,
      floorY: g.y,
      minX: g.min,
      maxX: g.max
    }
    const landed = positionAt(motion, Infinity, c)
    this.enter('pounce')
    this.set('pounce', motion, vx > 1 ? 1 : vx < -1 ? -1 : this.state.facing)
    this.after(fallSeconds(motion) * 1000, () => this.land(landed, () => this.landPounce(landed)))
  }

  private landPounce(at: Point): void {
    const c = this.cursorInfo.p
    const s = this.d.world.screenAt(at)
    const caught = Math.abs(c.x - at.x) < 80 && at.y - c.y < this.bodyHeight(s) * 2.5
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
    this.walkTo(spot, false, (at) => this.rub(side, at))
  }

  private rub(side: 1 | -1, at: Point): void {
    this.enter('rub')
    this.affect({ affection: 1.5 })
    this.d.onEvent?.('rubbed')
    this.set('rub', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(2500, 4000), () => this.idle())
  }

  // ---------- food ----------

  /** Food in a bowl beside it, on whatever it is standing on (even up on a window). */
  private feed(): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const g = this.groundAt(p) ?? this.d.world.floorGround(s, this.halfWidth(s))
    const gap = this.halfWidth(s) * 2.2
    let x = p.x + this.state.facing * gap
    if (x < g.min || x > g.max) x = p.x - this.state.facing * gap
    this.setBowl({ x: clamp(x, g.min, g.max), y: g.y, full: true })
    this.goEat()
  }

  private goEat(): void {
    const bowl = this.bowl
    if (!bowl?.full) return this.idle()
    const p = this.position()
    // A bowl left somewhere it is not (another window, the floor below): bring it over.
    if (Math.abs(bowl.y - p.y) > 3) {
      if (!this.groundAt(p)) return this.settle() // in the air or on a wall: land first
      return this.feed()
    }
    const s = this.d.world.screenAt({ x: bowl.x, y: bowl.y - 1 })
    const side: 1 | -1 = bowl.x >= p.x ? 1 : -1
    const spot = bowl.x - side * mouthReach(this.d.pet) * this.scale(s)
    if (Math.abs(spot - p.x) < 4) return this.eat(side, { x: p.x, y: bowl.y })
    this.walkTo(spot, false, (at) => this.eat(side, at))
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
  private chase(c: CursorInfo, sameScreen: boolean, dx: number, up: number): void {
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
      return this.crouch(c.p)
    }
    if (Math.abs(dx) > 50) return this.chaseX(c.p.x - Math.sign(dx) * 20, true)
    if (this.mode !== 'idle') this.idle(undefined)
    else this.watch(c, dx)
  }

  // ---------- falling ----------

  /** Fall (or hop) from `p`, landing on the first open ledge in the way, or the floor. */
  private fallFrom(p: Point, vx: number, vy: number, then?: () => void): void {
    const s = this.d.world.screenAt(p)
    const half = this.halfWidth(s)
    const floorY = this.d.world.floorY(s)
    const [minX, maxX] = this.d.world.walkRange(s, half)
    const start = { x: clamp(p.x, minX, maxX), y: Math.min(p.y, floorY) }
    const land = this.d.world.landing(start, vx, vy, minX, maxX, half)
    const motion: FallMotion = {
      kind: 'fall',
      x: start.x,
      y: start.y,
      vx,
      vy,
      t0: this.d.now(),
      floorY: land.y,
      minX,
      maxX
    }
    const facing = vx > 30 ? 1 : vx < -30 ? -1 : this.state.facing
    this.enter('fall')
    this.set('fall', motion, facing)
    const landed = positionAt(motion, Infinity, this.d.cursor())
    this.after(fallSeconds(motion) * 1000, () =>
      this.land(landed, then ?? (() => this.idle(this.rand(2500, 5000), landed)))
    )
  }

  /** Touching down: carry on if there is still something there, otherwise keep falling. */
  private land(at: Point, then: () => void): void {
    if (!this.groundAt(at)) return this.fallFrom(at, 0, 0, then)
    then()
  }

  /** Fall if it is in the air, otherwise stand where it is. */
  private settle(): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    this.idle(undefined, { x: p.x, y: g.y })
  }

  /** What it stands on at `p` (default: where it is now), or null in the air. */
  private groundAt(p: Point = this.position()): Ground | null {
    return this.d.world.groundAt(p, this.halfWidth(this.d.world.screenAt(p)))
  }

  private half(): number {
    return this.halfWidth(this.d.world.screenAt(this.position()))
  }

  /** On a line inside a browser tab that is not showing now. */
  private awayInTab(): boolean {
    const l = this.onLedge
    if (!l || l.kind !== 'line' || l.tab === undefined) return false
    const w = this.d.world.win(l.win)
    return w !== undefined && w.tab !== l.tab
  }

  /**
   * Windows in front of the one it is on, which hide it where they overlap. Away in another
   * tab, its whole window hides it.
   */
  private coverFor(motion: Motion): Rect[] {
    if (motion.kind === 'fall' || motion.kind === 'held') {
      this.onLedge = null
      return []
    }
    const foot = { x: motion.x, y: motion.y }
    const g = this.groundAt(foot)
    if (g) this.onLedge = g.ledge
    else if (!this.awayInTab()) this.onLedge = null
    const ledge = this.onLedge
    if (!ledge) return []
    const s = this.d.world.screenAt(foot)
    if (this.awayInTab()) {
      const w = this.d.world.win(ledge.win)
      const part = w && intersect(w.rect, s.bounds)
      return part ? [part] : []
    }
    return this.d.world.coverFor(ledge, s.bounds)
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
    const cover = this.coverFor(motion)
    const p = positionAt(motion, this.d.now(), this.d.cursor())
    const s = this.d.world.screenAt(p)
    const body: Rect = {
      x: p.x - this.halfWidth(s),
      y: p.y - this.bodyHeight(s),
      width: this.halfWidth(s) * 2,
      height: this.bodyHeight(s)
    }
    this.inside = cover.length > 0 && shownFraction(body, cover) < TUNING.insideBelow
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
      cover,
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
