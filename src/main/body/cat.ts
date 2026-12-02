import type {
  Age,
  AnimName,
  Bowl,
  MindState,
  CatState,
  ItemView,
  Mood,
  Motion,
  PetConfig,
  Point,
  Rect,
  Stats
} from '../../shared/types'
import { GRAVITY, fallSeconds, positionAt, wallSeconds } from '../../shared/motion'
import { anchorOf, mouthReach, pixelScale } from '../../shared/pet'
import { FOODS, FOOD_FILLS, ITEM_USE, type Food, type ItemKind } from '../../shared/items'
import { AVERAGE, type Temper } from '../../shared/personality'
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
  | 'ate_snack' // a fish JM dropped in
  | 'played' // batted a toy about
  | 'carried' // picked something up in its mouth
  | 'gift' // brought JM something
  | 'knocked_item' // pushed a thing off a ledge
  | 'spilled' // ...and it was a mug of coffee
  | 'jumped' // up onto a line or window
  | 'pulled_up' // caught an edge and pulled itself up
  | 'climbed' // up a wall
  | 'hid' // ended up hidden inside a window
  | 'rode' // rode a window JM moved
  | 'danced'
  | 'bonked' // tossed into the side of the screen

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
  /** `detail` says more where it matters (which food it ate). */
  onEvent?(e: CatEvent, detail?: string): void
  /** Its personality from setup (traits, likes, dislikes), as nudges on what it chooses. */
  temper?(): Temper
  /** Quiet hours are on and it is night: it meows much less. */
  quiet?(): boolean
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
  /** Is that window still minimized? */
  isDown(win: number): boolean
  /** The media play/pause key (pauses or plays the video that is playing). */
  playPause(): void
  /** How naughty (JM's setting): 1 is normal, less is rarer, more is chaos. */
  rate?(): number
  /** When a video was last seen moving on screen (ms), to tell if JM already played it again. */
  videoSeenAt?(): number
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
  | 'water'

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
  | 'kick'
  | 'fidget'

type FallMotion = Extract<Motion, { kind: 'fall' }>

/** A toy or snack in the world. */
interface Thing {
  id: number
  kind: ItemKind
  motion: Motion
}
const MAX_THINGS = 6
/** Half a thing's width, for where it can rest. */
const THING_HALF = 8
/** How much of its speed a thing keeps when it bounces (a mug spills instead). */
const BOUNCE: Partial<Record<ItemKind, number>> = { yarn: 0.55, mouse: 0.3, fish: 0.15, sock: 0.08 }
/** How quickly it stops rolling or sliding (screen pixels a second, every second). */
const FRICTION: Partial<Record<ItemKind, number>> = {
  yarn: 260,
  mouse: 700,
  fish: 1100,
  sock: 1600
}
/** How often a nearby thing catches its eye when it is deciding what to do. */
const THING_INTEREST = 0.55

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
  climb: 'busy',
  kick: 'busy',
  fidget: 'rest'
}

/** Reflex settings. Distances in screen pixels, times in ms. */
export const TUNING = {
  watchRange: 700,
  watchAfterMoveMs: 2500,
  pounceSpeed: 900,
  pounceRangeX: 260,
  pounceRangeUp: 200,
  pounceCooldown: [6000, 15000],
  laserPounceCooldown: [900, 2000],
  crouchMs: [450, 900],
  leapMaxX: 220,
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
  /** Highest it jumps up onto a window or line, how far across, and how high it can still grab. */
  jumpUp: 180, // about 2.5 times its own height
  grabUp: 250, // jump, catch the edge, pull up
  jumpAcross: 180,
  /** When it goes for a walk, how often it climbs or hops somewhere instead. */
  exploreChance: 0.35,
  /** Less than this much of it showing: it is hidden inside a window. */
  insideBelow: 0.15,
  /** Climbing up a wall, screen pixels a second; and the highest it will climb. */
  climbSpeed: 110,
  climbUp: 650,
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
  /** When it last pressed pause on a video. */
  private pausedAt = 0
  /** Toys and snacks lying about (or falling). */
  private things: Thing[] = []
  /** The one in its mouth. */
  private carrying: Thing | null = null
  private nextThingId = 1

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
      items: [],
      water: null,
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
      climb: 'climbing',
      kick: 'bunny-kicking a toy mouse',
      fidget: 'washing itself and fidgeting'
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
    this.affect({ affection: -0.5 * this.tp.carry }) // cats put up with being carried
    this.d.onEvent?.('picked_up')
    this.dropCarried() // picked up: whatever was in its mouth falls
    this.enter('held')
    this.set('dangle', { kind: 'held' })
  }

  /** Let go of the cat. `velocity` is how fast the cursor was moving, so it can be tossed. */
  release(velocity: Point): void {
    if (this.mode !== 'held') return
    if (Math.hypot(velocity.x, velocity.y) > 1500) {
      this.affect({ affection: -3 * this.tp.carry }) // too rough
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
      case 'fidget':
      case 'rub':
      case 'purr':
        if (now - this.petGainAt > 1500) {
          this.petGainAt = now
          this.affect({ affection: 2 * this.tp.pettable })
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
          this.affect({ affection: 1.2 * this.tp.pettable })
        }
        this.after(2000, () => this.idle()) // keeps purring while the stroking goes on
        return
      case 'idle':
      case 'fidget':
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
    if (
      ['crouch', 'yawn', 'stretch', 'roll', 'dance', 'jump', 'climb', 'kick', 'fidget'].includes(
        this.mode
      )
    )
      return
    if (this.inside) return // hidden in a window: it cannot see the cursor

    const here = this.position()
    const s = this.d.world.screenAt(here)
    const sameScreen = this.d.world.screenAt(c.p).id === s.id
    const dx = c.p.x - here.x
    const up = here.y - c.p.y // how high above the cat's feet the cursor is

    if (this.state.laser) return this.chase(c, sameScreen, dx, up)
    if (this.heldThing) return this.chaseToy(c, sameScreen, dx, up)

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
    // Worn out: it will not run about, dance or roll; it yawns and lies down instead.
    const energetic: CatCommand[] = ['walk', 'dance', 'roll', 'come']
    if (energetic.includes(c) && this.getStats().energy < 12) return this.tooTired()
    // The same trick over and over: after three in a minute, it has had enough.
    if (c === 'roll' || c === 'dance') {
      const now = this.d.now()
      this.tricksAt = this.tricksAt.filter((t) => now - t < 60_000)
      if (this.tricksAt.length >= 3) return this.refuse()
      this.tricksAt.push(now)
      this.affect({ energy: c === 'dance' ? -3 : -2 })
    }
    switch (c) {
      case 'feed':
        return this.feed()
      case 'water':
        return this.putWater(true)
      case 'treat':
        return this.treat()
      case 'sit':
        return this.idle(this.rand(20_000, 30_000))
      case 'walk':
        return this.wander(false)
      case 'sleep':
        return this.sleep()
      case 'roll':
        this.rollOver()
        return this.chirp('caught')
      case 'dance':
        this.d.onEvent?.('danced')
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

  /** JM drops something in at `at` (the cursor): it falls onto whatever is below. */
  give(kind: Exclude<ItemKind, 'spilled'>, at: Point): void {
    if (this.state.hidden) return
    const thing: Thing = {
      id: this.nextThingId++,
      kind,
      motion: { kind: 'still', x: at.x, y: at.y }
    }
    this.things.push(thing)
    // Not too much clutter: the oldest goes.
    while (this.things.length > MAX_THINGS) this.things.shift()
    this.dropThing(thing, at, 0, 0)
  }

  /** JM picks up a toy or snack lying about. False when there is no such thing. */
  grabThing(id: number): boolean {
    const t = this.things.find((x) => x.id === id && x.motion.kind !== 'held')
    if (!t || this.state.hidden) return false
    t.motion = { kind: 'held' }
    this.heldThing = t
    this.set(this.state.anim, this.state.motion)
    return true
  }

  /** JM lets go of it: it falls (or flies, if it was thrown) from the cursor. */
  releaseThing(velocity: Point): void {
    const t = this.heldThing
    if (!t) return
    this.heldThing = null
    this.dropThing(
      t,
      this.d.cursor(),
      clamp(velocity.x * 0.6, -1000, 1000),
      clamp(velocity.y * 0.6, -1100, 700)
    )
  }

  /** True once after it snatched the toy out of JM's hand. */
  takeSnatch(): boolean {
    const was = this.snatched
    this.snatched = false
    return was
  }

  /** Feed it something in particular (the menu), rather than whatever is in the cupboard. */
  feedWith(food: Food): void {
    if (this.state.hidden || this.mode === 'held' || this.mode === 'fall') return
    this.feed(food)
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
    this.thingsMoved(moved)
    // Climbing or in the air there is nothing under its feet, and that is fine.
    if (this.mode === 'climb' || this.mode === 'jump')
      return this.set(this.state.anim, this.state.motion)
    const m = this.state.motion
    const grounded = m.kind === 'still' || m.kind === 'line'
    const on = this.onLedge
    if (!this.state.hidden && this.mode !== 'held' && grounded && on) {
      const d = moved.get(on.win)
      if (d) {
        // A ride counts once, however long JM drags the window about.
        if (this.d.now() - this.rodeAt > 3000) this.d.onEvent?.('rode')
        this.rodeAt = this.d.now()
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
    if (!wasInside && this.inside) this.d.onEvent?.('hid')
    if (wasInside && !this.inside && this.mode !== 'sleep') this.chirp('woken')
  }

  // ---------- its own choices ----------

  /** What next: food in the bowl first, then the soul's plan, then its own odds. */
  private decide(): void {
    if (this.state.laser) return this.idle()
    const s = this.getStats()
    if (this.bowl?.full && s.hunger > 15) return this.goEat()
    // Out of sight inside a window, it only naps or loafs until it is seen again.
    if (this.inside)
      return this.d.random() < 0.6
        ? this.sleep()
        : this.idle(this.rand(20_000, 60_000) * this.tp.hide)
    if (this.mindAsleep) return this.goToBed()
    if (this.pursueGoal()) return
    if (this.tryMischief()) return
    if (this.tryThings()) return
    const step = this.plan.shift()
    if (step) return this.runStep(step)

    // The soul's mood (while fresh) makes fitting choices more likely.
    const m = this.soulMood && this.soulMood.until > this.d.now() ? this.soulMood.mood : null
    const lean = (moods: Mood[], w: number, floor = 0): number =>
      m && moods.includes(m) ? Math.max(w, floor) * 2.5 : w
    const [walkAge, runAge, sleepAge] = AGE_LEAN[this.d.age?.() ?? 'adult']
    const tp = this.tp
    // Drowsy (AI quota running low): slower, sleepier, yawning.
    const [runDrowsy, sleepDrowsy] = this.drowsy ? [0.3, 2.5] : [1, 1]
    // Night: sleepier and slower; but now and then, the 3 a.m. zoomies.
    const hour = new Date(this.d.now()).getHours()
    const night = hour >= 23 || hour < 6
    const zoomies = hour >= 2 && hour < 4 ? 4 : 1
    const [awake, sleepy] = night ? [0.6, 2.5] : [1, 1]
    // A hot PC is a warm laptop: a fine place for a loaf.
    const warm = this.pcWarm ? 3 : 1
    const choice = this.pick<'walk' | 'run' | 'sit' | 'sleep' | 'follow' | 'sulk' | 'beg' | 'yawn'>(
      [
        ['walk', lean(['bored', 'curious'], 3) * walkAge * tp.explore * awake],
        [
          'run',
          lean(['playful'], s.energy > 60 ? 0.6 : 0.2) * runAge * runDrowsy * tp.play * zoomies
        ],
        ['sit', lean(['content'], 1.5)],
        [
          'sleep',
          lean(['sleepy'], s.energy < 25 ? 6 : s.energy < 50 ? 0.8 : 0.1) *
            sleepAge *
            sleepDrowsy *
            tp.sleep *
            sleepy
        ],
        [
          'follow',
          lean(['clingy'], s.affection > 75 ? 2.5 : s.affection > 55 ? 0.6 : 0, 1) * tp.follow
        ],
        [
          'sulk',
          lean(['sulky', 'grumpy'], s.affection < 25 ? 5 : s.affection < 40 ? 0.5 : 0, 0.6) *
            tp.sulk
        ],
        ['beg', lean(['hungry'], s.hunger > TUNING.hungryAt ? 3 : 0) * tp.food], // goes to JM for food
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
        // Sitting about, it often washes, scratches, kneads or loafs (always, on a warm PC).
        return this.d.random() < 0.45 * warm ? this.fidget() : this.idle()
    }
  }

  // ---------- fidgets: the small things a sitting cat does ----------

  /** Grooming, scratching, kneading or a loaf, for a while, then back to deciding. */
  private fidget(): void {
    const p = this.position()
    const s = this.getStats()
    const anim = this.pick<AnimName>([
      ['groom', 3],
      ['scratch', 1.2],
      ['knead', s.affection > 55 ? 1.6 : 0.4],
      ['loaf', (this.pcWarm ? 4 : 1) * this.tp.sleep * (this.drowsy ? 2 : 1)]
    ])
    const ms: Partial<Record<AnimName, [number, number]>> = {
      groom: [2400, 4200],
      scratch: [1300, 2200],
      knead: [2600, 4500],
      loaf: [15_000, 40_000]
    }
    this.enter('fidget')
    this.set(anim, { kind: 'still', x: p.x, y: p.y })
    if (anim === 'knead' || (anim === 'loaf' && this.pcWarm)) this.chirp('petted')
    this.after(this.rand(...(ms[anim] ?? [2000, 3000])), () => this.idle(this.rand(1500, 4000)))
  }

  /** Too worn out for that: a yawn and a lie-down. */
  private tooTired(): void {
    this.say('mrrh... zzz')
    this.yawn()
    this.after(1800, () => this.sleep(this.rand(30_000, 90_000)))
  }

  // ---------- reminders (JM picked "reminders to rest and sleep") ----------

  /**
   * Time for JM to rest ('break') or, very late, to go to bed ('sleep'): it comes over, sits
   * with a bubble about it and meows now and then, until JM takes the hint (or a few minutes
   * pass).
   */
  remind(kind: 'break' | 'sleep'): void {
    if (this.state.hidden || this.mode === 'held' || this.mode === 'sleep') return
    this.reminder = { kind, until: this.d.now() + 4 * 60_000 }
    this.comeHere()
    this.say(kind === 'sleep' ? 'mrrrow...' : 'mrrp! mew!')
  }

  /**
   * JM wants it all back now (the menu): every window it knocked down comes back up, and a
   * video it paused plays again. It then leaves JM's windows alone for a while. Returns how
   * many things it put back.
   */
  bringBackAll(): number {
    const m = this.d.mischief
    if (!m) return 0
    let n = 0
    for (const k of this.knocked) if (m.isDown(k.win) && m.restore(k.win)) n++
    this.knocked = []
    if (this.paused) {
      if (!this.jmPlayedIt()) {
        m.playPause()
        n++
      }
      this.paused = null
    }
    this.goal = null // and no trip to knock something else over
    this.mischiefReadyAt = Math.max(this.mischiefReadyAt, this.d.now() + 20 * 60_000)
    if (n > 0) this.say('mrrp...')
    return n
  }

  /**
   * The video it paused was seen moving again since (allowing for the screen looks still
   * catching the last frames before the pause): JM played it again, so no pressing play.
   */
  private jmPlayedIt(): boolean {
    return (this.d.mischief?.videoSeenAt?.() ?? 0) > this.pausedAt + 6000
  }

  /** What it has knocked over and not put back yet (for the menu). */
  mess(): { windows: number; video: boolean } {
    const m = this.d.mischief
    return {
      windows: m ? this.knocked.filter((k) => m.isDown(k.win)).length : 0,
      video: this.paused !== null
    }
  }

  /**
   * Hello: the first time JM is on in the morning ('morning'), JM back after a while away
   * ('back'), or a party day ('party': JM's birthday, or the day it moved in, years on).
   */
  greet(kind: 'morning' | 'back' | 'party'): void {
    if (this.state.hidden || this.state.laser || this.goal || this.reminder) return
    const busy: Mode[] = ['held', 'fall', 'pounce', 'crouch', 'jump', 'climb', 'eat', 'kick']
    if (busy.includes(this.mode)) return
    // Back from a short break: a sleeping cat sleeps on. In the morning, or a party, it gets up.
    if (kind === 'back' && this.mode === 'sleep') return
    this.affect({ affection: 1 })
    if (kind === 'party') {
      this.d.onEvent?.('danced')
      this.trick('dance', 4200)
      return this.say('mrrrp! ♪ ✨')
    }
    this.comeHere()
    this.say(kind === 'morning' ? 'mrrrow~ mrrp!' : 'brrp!')
  }

  /** JM stepped away (or went to bed): the reminder worked. */
  stopReminding(): void {
    if (!this.reminder) return
    this.reminder = null
    this.set(this.state.anim, this.state.motion)
  }

  /** The PC is working hard (a game, a build): somewhere warm to lie on. */
  setPcWarm(warm: boolean): void {
    this.pcWarm = warm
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
    const chance = c.chance * this.tp.chatty * (this.d.quiet?.() ? 0.25 : 1)
    if (!always && (now - this.lastSayAt < c.gapMs || this.d.random() > chance)) return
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
    const chance = Math.min(0.9, TUNING.exploreChance * curious * this.tp.explore)
    if (this.d.random() < chance && this.explore(g)) return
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
    // JM is up high, just above something it can get onto: up it goes.
    const g0 = this.groundAt(p)
    const up = g0
      ? this.d.world
          .openLedges(this.half() * 2.4)
          .filter((l) => c.x >= l.x0 && c.x <= l.x1 && l.y >= c.y - 30 && l.y <= c.y + 200)
          .filter((l) => l.y < g0.y - 30)
          .sort((a, b) => b.y - a.y)[0]
      : undefined
    if (up && g0) {
      const rise = g0.y - up.y
      if (rise <= TUNING.grabUp) return this.jumpTo(up)
      const wall = this.d.world
        .walls()
        .find((w) => w.y0 <= up.y + 14 && w.y1 >= g0.y - 14 && w.x >= up.x0 && w.x <= up.x1)
      if (wall && rise <= TUNING.climbUp) return this.climbUp(up, wall.x)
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
    this.kickOnTheWay(p, tx, g, speed, run)
    // Where the walk ends, read when it ends: the window it is on may have moved meanwhile.
    this.after(ms, () => {
      const at = this.position()
      if (then) then(at)
      else this.idle(undefined, at)
    })
  }

  // ---------- exploring windows ----------

  /**
   * Pick somewhere to go up or down to: a line or window top it can jump to (or, a bit higher,
   * jump at and pull itself up onto), or off the end of where it is. False when there is nowhere.
   * Going up high happens line by line, like stairs.
   */
  private explore(g: Ground): boolean {
    const half = this.half()
    const options: [() => void, number][] = []
    for (const l of this.d.world.openLedges(half * 2.4)) {
      if (sameLedge(l, g.ledge)) continue
      const lg = ledgeGround(l, half)
      const across = Math.max(0, lg.min - g.max, g.min - lg.max)
      const rise = g.y - l.y
      if (rise > 30 && rise <= TUNING.grabUp && across <= TUNING.jumpAcross)
        options.push([() => this.jumpTo(l), rise <= TUNING.jumpUp ? 3 : 1.5])
      // Too high to jump: a wall running from here up to it can be climbed.
      if (rise > TUNING.jumpUp && rise <= TUNING.climbUp) {
        const wall = this.d.world
          .walls()
          .find(
            (w) =>
              w.y0 <= l.y + 14 &&
              w.y1 >= g.y - 14 &&
              w.x >= Math.max(l.x0, g.min) - 4 &&
              w.x <= Math.min(l.x1, g.max) + 4
          )
        if (wall) options.push([() => this.climbUp(l, wall.x), 2.5])
      }
    }
    if (g.ledge) options.push([() => this.hopDown(this.d.random() < 0.5 ? -1 : 1), 2])
    if (options.length === 0) return false
    this.pick(options)()
    return true
  }

  /** Walk to the wall, climb it paw over paw, and get over the top onto the ledge. */
  private climbUp(target: Ledge, wallX: number): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const x = clamp(wallX, g.min, g.max)
    this.walkTo(x, Math.abs(x - p.x) > 300, (at) => {
      const s = this.d.world.screenAt(at)
      // Its feet when its head is over the edge.
      const top = target.y + this.d.pet.frameHeight * this.scale(s) * 0.7
      const ms = (Math.max(0, at.y - top) / TUNING.climbSpeed) * 1000
      const now = this.d.now()
      this.enter('climb')
      this.set('climb', {
        kind: 'line',
        x: at.x,
        y: at.y,
        vx: 0,
        vy: -TUNING.climbSpeed,
        t0: now,
        t1: now + ms
      })
      this.after(ms, () => {
        const there = this.d.world.ledges().find((l) => sameLedge(l, target))
        if (!there) return this.fallFrom({ x: at.x, y: top }, 0, 0)
        const lg = ledgeGround(there, this.half())
        this.d.onEvent?.('climbed')
        this.touchDown({ x: clamp(at.x, lg.min, lg.max), y: there.y })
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
      // Getting ready: a low crouch, eyes on the spot.
      this.enter('crouch')
      this.set('crouch', { kind: 'still', x: at.x, y: at.y }, land >= at.x ? 1 : -1)
      this.after(this.rand(450, 800), () => {
        // The same ledge, wherever it is now (its window may have moved), or nothing.
        const now = this.d.world
          .ledges()
          .filter((l) => l.win === target.win && l.kind === target.kind)
          .sort((a, b) => Math.abs(a.y - target.y) - Math.abs(b.y - target.y))[0]
        const rise = now ? at.y - now.y : 0
        if (!now || Math.abs(now.y - target.y) > 30 || rise <= 0 || rise > TUNING.grabUp)
          return this.idle(undefined, at)
        const lg2 = ledgeGround(now, this.half())
        this.leapOnto(at, clamp(land, lg2.min, lg2.max), now.y)
      })
    })
  }

  /**
   * The jump: up and over, coming down onto height `ty` at `tx`. Too high to land on outright,
   * it jumps so its front paws reach the edge, hangs on, and pulls itself up.
   */
  private leapOnto(from: Point, tx: number, ty: number): void {
    const rise = from.y - ty
    const s = this.d.world.screenAt(from)
    const body = this.bodyHeight(s)
    const grab = rise > TUNING.jumpUp
    // Landing on it: the top of the arc a little above. Grabbing it: paws just reach the edge.
    const top = grab ? rise - body * 0.9 : rise + 40
    const vy = -Math.sqrt(2 * GRAVITY * Math.max(top, 30))
    const up = -vy / GRAVITY
    const air = grab ? up : (-vy + Math.sqrt(Math.max(0, vy * vy - 2 * GRAVITY * rise))) / GRAVITY
    const [minX, maxX] = this.d.world.walkRange(s, this.halfWidth(s))
    const vx = (tx - from.x) / air
    const motion: FallMotion = {
      kind: 'fall',
      x: from.x,
      y: from.y,
      vx,
      vy,
      t0: this.d.now(),
      floorY: grab ? from.y : ty,
      minX: Math.min(minX, tx, from.x),
      maxX: Math.max(maxX, tx, from.x)
    }
    this.enter('jump')
    this.set('pounce', motion, vx > 1 ? 1 : vx < -1 ? -1 : this.state.facing)
    if (grab) return this.after(air * 1000, () => this.hangOn(tx, ty))
    const landed = positionAt(motion, Infinity, this.d.cursor())
    this.after(fallSeconds(motion) * 1000, () =>
      this.land(landed, () => {
        this.d.onEvent?.('jumped')
        this.touchDown(landed)
      })
    )
  }

  /** A soft landing: a moment low on its legs, then on with its day. */
  private touchDown(at: Point, then?: () => void): void {
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: at.x, y: at.y })
    this.after(220, () => (then ? then() : this.idle(this.rand(2500, 6000), at)))
  }

  /** Front paws on the edge at (x, edgeY), body hanging below; then a scramble up. */
  private hangOn(x: number, edgeY: number): void {
    const s = this.d.world.screenAt({ x, y: edgeY })
    const body = this.bodyHeight(s)
    this.enter('climb')
    this.set('hang', { kind: 'still', x, y: edgeY })
    this.after(this.rand(350, 650), () => {
      // Still there? Then pull up: back legs scrabbling, body rising over the edge.
      if (!this.groundAt({ x, y: edgeY })) return this.fallFrom({ x, y: edgeY + body }, 0, 0)
      const ms = 520
      const now = this.d.now()
      this.set('climb', {
        kind: 'line',
        x,
        y: edgeY + body * 0.75,
        vx: 0,
        vy: -(body * 0.75) / (ms / 1000),
        t0: now,
        t1: now + ms
      })
      this.after(ms, () =>
        this.land({ x, y: edgeY }, () => {
          this.d.onEvent?.('pulled_up')
          this.touchDown({ x, y: edgeY })
        })
      )
    })
  }

  /** Walk to the end of the ledge it is on and hop off, landing on whatever is below. */
  private hopDown(dir: 1 | -1, then?: () => void): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g?.ledge) return then ? then() : this.idle()
    this.walkTo(dir > 0 ? g.max : g.min, false, (at) =>
      this.fallFrom(at, dir * 260, -320, then, true, 'pounce')
    )
  }

  // ---------- things to play with ----------

  /** A thing falls (or is batted) from `from`, landing on the first open ledge below. */
  private dropThing(t: Thing, from: Point, vx: number, vy: number): void {
    const s = this.d.world.screenAt(from)
    const [minX, maxX] = this.d.world.walkRange(s, THING_HALF)
    const start = { x: clamp(from.x, minX, maxX), y: Math.min(from.y, this.d.world.floorY(s)) }
    const land = this.d.world.landing(start, vx, vy, minX, maxX, THING_HALF)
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
    t.motion = motion
    // Thrown hard at the side of the screen: it hits it and comes back off it.
    const wall = wallSeconds(motion, 80)
    if (wall < Infinity) {
      this.set(this.state.anim, this.state.motion)
      this.d.setTimer(() => {
        if (!this.things.includes(t) || t.motion !== motion) return
        const at = positionAt(motion, motion.t0 + wall * 1000, this.d.cursor())
        this.dropThing(t, at, -vx * (BOUNCE[t.kind] ?? 0.35), vy + GRAVITY * wall)
      }, wall * 1000)
      return
    }
    const drop = land.y - start.y
    const air = fallSeconds(motion)
    const hit = vy + GRAVITY * air // how fast it comes down
    this.set(this.state.anim, this.state.motion)
    this.d.setTimer(() => {
      if (!this.things.includes(t) || t.motion !== motion) return
      const at = positionAt(motion, Infinity, this.d.cursor())
      t.motion = { kind: 'still', x: at.x, y: at.y }
      // A mug of coffee that falls far enough does not land well.
      if (t.kind === 'coffee' && drop > 120) {
        t.kind = 'spilled'
        this.d.onEvent?.('spilled')
        return this.set(this.state.anim, this.state.motion)
      }
      // Bounce, if it is bouncy and came down hard enough.
      const up = hit * (BOUNCE[t.kind] ?? 0)
      if (up > 120) return this.dropThing(t, at, vx * 0.7, -up)
      // Then roll (or slide) along until friction stops it; over the edge, it falls.
      const speed = Math.abs(vx)
      const friction = FRICTION[t.kind] ?? 900
      if (speed > 40 && friction < Infinity)
        return this.slide(t, vx > 0 ? 1 : -1, (speed * speed) / (2 * friction), false, speed)
      this.bumpFrom(t)
      this.set(this.state.anim, this.state.motion)
    }, air * 1000)
  }

  /** Things lying in its path: as it passes, it may kick them along (on purpose or not). */
  private kickOnTheWay(from: Point, toX: number, g: Ground, speed: number, run: boolean): void {
    const dir: 1 | -1 = toX >= from.x ? 1 : -1
    const walk = this.state.motion
    for (const t of this.things) {
      if (t.motion.kind !== 'still') continue
      const at = this.thingAt(t)
      const ahead = (at.x - from.x) * dir
      const short = (toX - at.x) * dir // it stops before reaching things it is walking to
      if (Math.abs(at.y - g.y) > 3 || ahead < 6 || short < 20) continue
      if (this.d.random() > (run ? 0.7 : 0.35) * Math.min(2, this.tp.mischief)) continue
      this.d.setTimer(
        () => {
          if (this.state.motion !== walk || !this.things.includes(t) || t.motion.kind !== 'still')
            return
          const now = this.thingAt(t)
          this.dropThing(t, now, dir * this.rand(140, 240) * (run ? 1.5 : 1), -this.rand(60, 140))
        },
        (ahead / speed) * 1000
      )
    }
  }

  /** A thing came to rest: anything it landed against gets pushed along a little. */
  private bumpFrom(t: Thing): void {
    const at = this.thingAt(t)
    for (const o of this.things) {
      if (o === t || o.motion.kind !== 'still') continue
      const p = this.thingAt(o)
      if (Math.abs(p.y - at.y) > 3 || Math.abs(p.x - at.x) > THING_HALF * 1.6) continue
      const dir: 1 | -1 = p.x >= at.x ? 1 : -1
      this.slide(o, dir, this.rand(18, 34), false)
    }
  }

  private thingAt(t: Thing): Point {
    return positionAt(t.motion, this.d.now(), this.d.cursor())
  }

  /** Windows moved or went away: things on them ride along, or fall. */
  private thingsMoved(moved: Map<number, Point>): void {
    for (const t of this.things) {
      if (t.motion.kind !== 'still') continue
      const at = this.thingAt(t)
      const g = this.d.world.groundAt(at, THING_HALF)
      const on = g?.ledge
      if (on && moved.has(on.win)) {
        const d = moved.get(on.win)!
        t.motion = { kind: 'still', x: at.x + d.x, y: at.y + d.y }
      } else if (!g) this.dropThing(t, at, 0, 0)
    }
  }

  private itemViews(): ItemView[] {
    const out: ItemView[] = this.things.map((t) => ({
      id: t.id,
      kind: t.kind,
      motion: t.motion,
      carried: false
    }))
    if (this.carrying)
      out.push({
        id: this.carrying.id,
        kind: this.carrying.kind,
        motion: this.carrying.motion,
        carried: true
      })
    return out
  }

  /**
   * Something lying where it can walk to: eat a fish, bat a toy about, carry a sock off, push a
   * mug off the ledge. Or, carrying something, put it down (or bring it to JM). True when it
   * started something.
   */
  private tryThings(): boolean {
    if (this.carrying) return this.putDown()
    if (this.inside || this.state.laser) return false
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return false
    const near = this.things
      .filter((t) => t.motion.kind === 'still' && ITEM_USE[t.kind] !== 'none')
      .map((t) => ({ t, at: this.thingAt(t) }))
      .filter(({ at }) => Math.abs(at.y - g.y) < 3 && at.x >= g.min - 30 && at.x <= g.max + 30)
      .sort((a, b) => Math.abs(a.at.x - p.x) - Math.abs(b.at.x - p.x))[0]
    if (!near) return false
    const use = ITEM_USE[near.t.kind]
    const hungry = this.getStats().hunger > 25
    // A greedy cat eats a snack even when it is not hungry.
    if (use === 'eat' && !hungry && this.d.random() > 0.3 * this.tp.food) return false
    if (use === 'push' && !g.ledge) return false // on the floor there is nowhere to push it to
    const lean = use === 'play' ? this.tp.play : use === 'push' ? this.tp.mischief : this.tp.food
    if (this.d.random() > Math.min(0.95, THING_INTEREST * lean)) return false
    const { t, at } = near
    const side: 1 | -1 = at.x >= p.x ? 1 : -1
    const reach = this.halfWidth(this.d.world.screenAt(p)) * 0.8
    switch (use) {
      case 'eat':
        this.walkTo(at.x - side * reach, false, (to) => this.eatThing(t, side, to))
        return true
      case 'play':
        // A toy mouse sometimes gets the full treatment: pounced on, hugged and bunny-kicked.
        if (t.kind === 'mouse' && this.d.random() < 0.45 * this.tp.play) {
          this.walkTo(at.x - side * reach, false, (to) => this.wrestle(t, side, to))
          return true
        }
        this.walkTo(at.x - side * reach, this.d.random() < 0.4, (to) => this.bat(t, side, to))
        return true
      case 'carry':
        this.walkTo(at.x - side * reach * 0.6, false, (to) => this.pickUp(t, side, to))
        return true
      case 'push': {
        // From the side away from the nearer end, so it goes over the edge.
        const out: 1 | -1 = g.max - at.x < at.x - g.min ? 1 : -1
        this.walkTo(at.x - out * reach, false, (to) => this.pushOff(t, out, to))
        return true
      }
    }
    return false
  }

  private stillThere(t: Thing, at: Point): boolean {
    return (
      this.things.includes(t) &&
      t.motion.kind === 'still' &&
      Math.abs(this.thingAt(t).x - at.x) < 60
    )
  }

  private eatThing(t: Thing, side: 1 | -1, at: Point): void {
    if (!this.stillThere(t, at)) return this.idle(undefined, at)
    this.enter('eat')
    this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(3000, 4500), () => {
      this.things = this.things.filter((x) => x !== t)
      if (t.kind === 'treat') {
        this.affect({ hunger: -15, affection: 4 })
        this.d.onEvent?.('treat')
      } else {
        this.affect({ hunger: -40, affection: 3 })
        this.d.onEvent?.('ate_snack', t.kind)
      }
      this.purr(1500, at)
      this.chirp('fed', true)
    })
  }

  /** A crouch, a swipe, and the toy goes flying; it may well chase it. */
  private bat(t: Thing, side: 1 | -1, at: Point): void {
    if (!this.stillThere(t, at)) return this.idle(undefined, at)
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(350, 700), () => {
      if (!this.stillThere(t, at)) return this.idle(undefined, at)
      this.dropThing(t, this.thingAt(t), side * this.rand(160, 320), -this.rand(140, 300))
      this.d.onEvent?.('played', t.kind)
      this.affect({ energy: -1 })
      this.enter('pounce')
      this.set('pounce', { kind: 'still', x: at.x, y: at.y }, side)
      this.after(300, () => this.idle(this.rand(600, 1500), at))
    })
  }

  /** Pounce on it, roll onto its side hugging it, and kick it with both back feet. */
  private wrestle(t: Thing, side: 1 | -1, at: Point): void {
    if (!this.stillThere(t, at)) return this.idle(undefined, at)
    this.enter('crouch')
    this.set('crouch', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(400, 700), () => {
      if (!this.stillThere(t, at)) return this.idle(undefined, at)
      const on = { x: this.thingAt(t).x - side * 10, y: at.y }
      this.things = this.things.filter((x) => x !== t)
      this.carrying = t // held in its front paws
      this.enter('kick')
      this.set('kick', { kind: 'still', x: on.x, y: on.y }, side)
      this.d.onEvent?.('played', t.kind)
      this.after(this.rand(2500, 4500), () => {
        // Done with it: let go and give it one last swat.
        this.carrying = null
        this.things.push(t)
        this.dropThing(
          t,
          { x: on.x + side * 14, y: on.y - 4 },
          side * this.rand(150, 260),
          -this.rand(120, 200)
        )
        this.affect({ energy: -2, affection: 0.5 })
        this.idle(this.rand(800, 1600), on)
      })
    })
  }

  /** Down to it, and up it comes, in its mouth. */
  private pickUp(t: Thing, side: 1 | -1, at: Point): void {
    if (!this.stillThere(t, at)) return this.idle(undefined, at)
    this.enter('eat') // head down to it
    this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(600, () => {
      if (!this.stillThere(t, at)) return this.idle(undefined, at)
      this.things = this.things.filter((x) => x !== t)
      this.carrying = t
      this.d.onEvent?.('carried', t.kind)
      // Off with it: a wander, or straight to JM as a present.
      if (this.d.random() < 0.5) {
        this.gifting = true
        return this.comeHere()
      }
      this.wander(false)
    })
  }

  private gifting = false
  /**
   * Somewhere it has set out for, to do a bit of mischief there: the minimize button of a window
   * (up at the top), or a video (to pat its middle). It works its way there ledge by ledge.
   */
  private goal: {
    kind: 'minimize' | 'video'
    win: number
    until: number
    /** Playing a video it paused (rather than pausing it). */
    resume?: boolean
  } | null = null
  /** A toy JM is holding (dangling it for the cat). */
  private heldThing: Thing | null = null
  /** The pounce under way is at a toy in JM's hand. */
  private toyChase = false
  /** It just snatched the toy out of JM's hand (main stops JM's drag). */
  private snatched = false
  private tricksAt: number[] = []
  private treatsAt: number[] = []
  private pcWarm = false
  private reminder: { kind: 'break' | 'sleep'; until: number } | null = null
  private water: Point | null = null
  private waterTimer: unknown = null
  private rodeAt = -Infinity

  /** Put down what it carries (at JM's feet, if it was a present). True when it did. */
  private putDown(): boolean {
    const t = this.carrying
    if (!t) return false
    const p = this.position()
    this.dropCarried()
    if (this.gifting) {
      this.gifting = false
      this.d.onEvent?.('gift', t.kind)
      this.say(meowFor('begging', this.d.random))
      this.lookUp()
      return true
    }
    this.idle(this.rand(2000, 4000), p)
    return true
  }

  /** Let go of what is in its mouth, where it is. */
  private dropCarried(): void {
    const t = this.carrying
    if (!t) return
    this.carrying = null
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const mouth = { x: p.x + this.state.facing * this.halfWidth(s) * 0.7, y: p.y - 4 }
    this.things.push(t)
    this.dropThing(t, mouth, 0, 0)
  }

  /** The famous one: a look at JM, then a slow paw, and over the edge it goes. */
  private pushOff(t: Thing, out: 1 | -1, at: Point): void {
    if (!this.stillThere(t, at)) return this.idle(undefined, at)
    const c = this.cursorInfo.p
    this.enter('idle')
    this.set('watch', { kind: 'still', x: at.x, y: at.y }, c.x >= at.x ? 1 : -1)
    this.after(this.rand(900, 1600), () => {
      if (!this.stillThere(t, at)) return this.idle(undefined, at)
      this.enter('crouch')
      this.set('crouch', { kind: 'still', x: at.x, y: at.y }, out)
      this.after(350, () => {
        if (!this.stillThere(t, at)) return this.idle(undefined, at)
        this.slide(t, out, this.rand(40, 90), true)
        this.idle(this.rand(1500, 3000), at)
      })
    })
  }

  /** Pushed along its ledge by `dist`; past the end, it goes over the edge and falls. */
  private slide(t: Thing, dir: 1 | -1, dist: number, byCat = true, speed = 0): void {
    const from = this.thingAt(t)
    const ledge = this.d.world.groundAt(from, THING_HALF)?.ledge ?? null
    const edge = ledge ? (dir > 0 ? ledge.x1 : ledge.x0) : null
    if (edge === null || (dir > 0 ? from.x + dist >= edge : from.x - dist <= edge)) {
      this.dropThing(
        t,
        { x: (edge ?? from.x) + dir * 2, y: from.y },
        dir * Math.max(120, speed * 0.6),
        -20
      )
      if (byCat) this.d.onEvent?.('knocked_item', t.kind)
      return
    }
    // Slowing to a stop takes twice as long as going at full speed would.
    const ms = speed > 0 ? Math.min(1400, Math.max(150, ((2 * dist) / speed) * 1000)) : 350
    const now = this.d.now()
    const motion: Motion = {
      kind: 'line',
      x: from.x,
      y: from.y,
      vx: (dir * dist) / (ms / 1000),
      t0: now,
      t1: now + ms
    }
    t.motion = motion
    this.set(this.state.anim, this.state.motion)
    this.d.setTimer(() => {
      if (t.motion !== motion) return
      t.motion = { kind: 'still', x: from.x + dir * dist, y: from.y }
      if (!byCat) this.bumpFrom(t)
      this.set(this.state.anim, this.state.motion)
    }, ms)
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

    // Putting things back first: a paused video (pat it again), then a knocked-down window.
    if (this.paused && now >= this.paused.at) {
      const win = this.paused.win
      this.paused = null
      if (this.jmPlayedIt()) return false // JM already played it again
      if (this.d.world.video(win)) {
        this.goal = { kind: 'video', win, until: now + 60_000, resume: true }
        if (this.pursueGoal()) return true
      }
      // No way back to the video: it never leaves JM's video paused, so a paw from here.
      this.goal = null
      this.pawTap(() => m.playPause())
      return true
    }
    const due = this.knocked.find((k) => now >= k.at)
    if (due) {
      this.knocked = this.knocked.filter((k) => k !== due)
      if (m.isDown(due.win)) {
        this.fetchBack(due.win)
        return true
      }
    }

    const rate = Math.max(0.05, m.rate?.() ?? 1)
    if (
      now < this.mischiefReadyAt ||
      this.d.random() > TUNING.mischiefChance * this.tp.mischief * rate
    )
      return false
    const naughty = ['bored', 'grumpy', 'sulky', 'playful', 'clingy'].includes(this.mood())
    if (!naughty && m.idleSeconds() < 30) return false
    // The window it is in (or, on the floor, the one in front).
    const on = this.onLedge
    const w = on ? this.d.world.win(on.win) : this.d.world.windows()[0]
    if (!w || w.busy) return false
    // Not while JM is typing or busy with the mouse: when JM is reading or watching, so JM sees.
    if (m.typing() || m.idleSeconds() < 4) return false
    this.mischiefReadyAt = now + this.rand(...TUNING.mischiefCooldown) / rate
    // A video playing: go and pat it. Otherwise: off to the minimize button.
    // Only a real YouTube tab: the media key pauses whatever is playing (Spotify too), so an
    // animated ad must never count as "the video".
    const video = w.youtube ? this.d.world.video(w.id) : null
    this.goal = { kind: video ? 'video' : 'minimize', win: w.id, until: now + 90_000 }
    return this.pursueGoal()
  }

  /**
   * One step of a trip: in reach, stand under the spot and swipe at it; otherwise, the ledge
   * (jumped or climbed to) that brings it closest. Gives up if there is no way, or it takes
   * too long. True when it did something.
   */
  private pursueGoal(): boolean {
    const goal = this.goal
    const m = this.d.mischief
    if (!goal || !m) return false
    const w = this.d.world.win(goal.win)
    const g = this.groundAt()
    if (!w || !g || this.inside || this.d.now() > goal.until || !m.allowed()) {
      this.goal = null
      return false
    }
    const spot = this.goalSpot(goal.kind, w)
    if (!spot) {
      this.goal = null
      return false
    }
    // In reach: under it, and swipe.
    const rise = g.y - spot.y
    const standX = clamp(spot.x, g.min, g.max)
    if (rise >= 40 && rise <= TUNING.jumpUp + 60 && Math.abs(standX - spot.x) <= 160) {
      this.goal = null
      this.walkTo(standX, false, (at) =>
        this.swipeAt(spot, at, () => this.goalDone(goal.kind, w.id, goal.resume === true))
      )
      return true
    }
    // Otherwise, one step closer.
    const step = this.stepToward(spot, g)
    if (!step) {
      this.goal = null
      return false
    }
    step()
    return true
  }

  /** Where it swipes: the minimize button, or the middle of the video (as high as it reaches). */
  private goalSpot(kind: 'minimize' | 'video', w: { id: number; rect: Rect }): Point | null {
    if (kind === 'minimize')
      return {
        x: w.rect.x + w.rect.width - TUNING.minimizeFromRight,
        y: w.rect.y + TUNING.minimizeFromTop
      }
    const v = this.d.world.video(w.id)
    if (!v) return null
    const bottom = v.rect.y + v.rect.height
    // Any spot on a video toggles it; aim at the middle, or as high as a jump from the bottom.
    return {
      x: v.rect.x + v.rect.width / 2,
      y: Math.max(v.rect.y + v.rect.height / 2, bottom - TUNING.jumpUp)
    }
  }

  private goalDone(kind: 'minimize' | 'video', win: number, resume: boolean): void {
    const m = this.d.mischief
    if (!m) return
    if (kind === 'video') {
      if (resume && this.jmPlayedIt()) return // JM already played it again
      m.playPause()
      // Paused it: it will come back and play it again in a little while.
      if (!resume) {
        this.paused = { win, at: this.d.now() + this.rand(...TUNING.resumeAfter) }
        this.pausedAt = this.d.now()
        this.d.onEvent?.('paused_video')
      }
      return
    }
    if (!m.minimize(win)) return
    this.knocked.push({ win, at: this.d.now() + this.rand(...TUNING.restoreAfter) })
    this.d.onEvent?.('knocked_window')
  }

  /** The reachable ledge (by a jump, or a climb up a wall) that brings it closest to `spot`. */
  private stepToward(spot: Point, g: Ground): (() => void) | null {
    const half = this.half()
    const far = (l: { x0: number; x1: number; y: number }): number => {
      const x = clamp(spot.x, l.x0, l.x1)
      // Best is just below the spot, near it sideways; above it is no good.
      const below = l.y - spot.y
      return Math.abs(x - spot.x) * 0.6 + (below < 40 ? 400 : below)
    }
    const here = far({ x0: g.min, x1: g.max, y: g.y })
    let best: { go: () => void; d: number } | null = null
    for (const l of this.d.world.openLedges(half * 2.4)) {
      if (sameLedge(l, g.ledge)) continue
      const d = far(l)
      if (d > here - 20 || (best && d >= best.d)) continue
      const lg = ledgeGround(l, half)
      const across = Math.max(0, lg.min - g.max, g.min - lg.max)
      const rise = g.y - l.y
      if (rise > 30 && rise <= TUNING.grabUp && across <= TUNING.jumpAcross) {
        best = { go: () => this.jumpTo(l), d }
        continue
      }
      if (rise > TUNING.jumpUp && rise <= TUNING.climbUp) {
        const wall = this.d.world
          .walls()
          .find(
            (w) =>
              w.y0 <= l.y + 14 &&
              w.y1 >= g.y - 14 &&
              w.x >= Math.max(l.x0, g.min) - 4 &&
              w.x <= Math.min(l.x1, g.max) + 4
          )
        if (wall) best = { go: () => this.climbUp(l, wall.x), d }
      }
      // A ledge lower down that is closer: hop off towards it.
      if (rise < -30 && g.ledge) best = { go: () => this.hopDown(l.x0 > g.max ? 1 : -1), d }
    }
    return best?.go ?? null
  }

  /**
   * Bringing back a window it knocked down: down to the taskbar (where minimized windows
   * live), a paw on it, and up the window comes.
   */
  private fetchBack(win: number): void {
    const m = this.d.mischief
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const g = this.groundAt(p)
    const middle = s.workArea.x + s.workArea.width / 2
    if (g?.ledge) return this.hopDown(middle >= p.x ? 1 : -1, () => this.fetchBack(win))
    const x = middle + this.rand(-160, 160)
    this.walkTo(x, Math.abs(x - p.x) > 400, (at) => {
      this.enter('crouch')
      this.set('crouch', { kind: 'still', x: at.x, y: at.y }, this.state.facing)
      this.after(this.rand(500, 800), () => {
        if (m?.restore(win)) this.say('mrrp!')
        this.idle(this.rand(2500, 4000), at)
      })
    })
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

  /** Rolls over sideways a little; at the end of a ledge, over the edge it goes. */
  private rollOver(): void {
    const p = this.position()
    const g = this.groundAt(p)
    if (!g) return this.fallFrom(p, 0, 0)
    const dir = this.state.facing
    const want = p.x + dir * 30
    const edge = dir > 0 ? g.max : g.min
    const past = g.ledge !== null && (dir > 0 ? want > edge + 6 : want < edge - 6)
    const to = clamp(want, g.min, g.max)
    const ms = 2600
    const now = this.d.now()
    this.enter('roll')
    this.set(
      'roll',
      { kind: 'line', x: p.x, y: p.y, vx: ((to - p.x) / ms) * 1000, t0: now, t1: now + ms },
      dir
    )
    this.after(ms, () => {
      const at = this.position()
      // Rolled too far: off the edge, tumbling.
      if (past && g.ledge) {
        const lip = dir > 0 ? g.ledge.x1 : g.ledge.x0 // the real edge, past where it can stand
        return this.fallFrom({ x: lip + dir * 2, y: at.y }, dir * 120, -40)
      }
      this.idle(undefined, at)
    })
  }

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
    const height = clamp(g.y - c.y - this.bodyHeight(s) * 0.5, 24, 190)
    const vy = -Math.sqrt(2 * GRAVITY * height)
    const air = (2 * -vy) / GRAVITY
    const vx = (tx - p.x) / air
    const quick = this.state.laser || this.heldThing !== null
    const [lo, hi] = quick ? TUNING.laserPounceCooldown : TUNING.pounceCooldown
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
    if (this.toyChase) {
      this.toyChase = false
      if (caught && this.heldThing) return this.snatch(at)
    }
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
  private feed(
    food: Food = FOODS[Math.floor(this.d.random() * FOODS.length) % FOODS.length]
  ): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const g = this.groundAt(p) ?? this.d.world.floorGround(s, this.halfWidth(s))
    const gap = this.halfWidth(s) * 2.2
    let x = p.x + this.state.facing * gap
    if (x < g.min || x > g.max) x = p.x - this.state.facing * gap
    this.setBowl({ x: clamp(x, g.min, g.max), y: g.y, full: true, food })
    this.goEat()
  }

  private goEat(): void {
    const bowl = this.bowl
    if (!bowl?.full) return this.idle()
    const p = this.position()
    // A bowl left somewhere it is not (another window, the floor below): bring it over.
    if (Math.abs(bowl.y - p.y) > 3) {
      if (!this.groundAt(p)) return this.settle() // in the air or on a wall: land first
      return this.feed(bowl.food)
    }
    const s = this.d.world.screenAt({ x: bowl.x, y: bowl.y - 1 })
    const side: 1 | -1 = bowl.x >= p.x ? 1 : -1
    const spot = bowl.x - side * mouthReach(this.d.pet) * this.scale(s)
    const full = this.getStats().hunger < 12 && this.tp.food < 1.5
    const then = (at: Point): void => (full ? this.sniffAndLeave(side, at) : this.eat(side, at))
    if (Math.abs(spot - p.x) < 4) return then({ x: p.x, y: bowl.y })
    this.walkTo(spot, false, then)
  }

  /** Not hungry: a sniff at the bowl, and off it goes. */
  private sniffAndLeave(side: 1 | -1, at: Point): void {
    this.enter('eat')
    this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(800, () => {
      this.say('mrrh.')
      this.wander(false)
    })
  }

  // ---------- water ----------

  /** A bowl of water beside it (next to the food bowl, if there is one). */
  private putWater(drinkNow: boolean): void {
    const p = this.position()
    const s = this.d.world.screenAt(p)
    const g = this.groundAt(p) ?? this.d.world.floorGround(s, this.halfWidth(s))
    const gap = this.halfWidth(s) * 2.4
    const near = this.bowl ?? p
    let x = near.x - this.state.facing * gap
    if (x < g.min || x > g.max) x = near.x + this.state.facing * gap
    this.water = { x: clamp(x, g.min, g.max), y: g.y }
    if (this.waterTimer !== null) this.d.clearTimer(this.waterTimer)
    this.waterTimer = this.d.setTimer(() => {
      this.water = null
      this.waterTimer = null
      this.set(this.state.anim, this.state.motion)
    }, 5 * 60_000)
    if (drinkNow) this.goDrink()
    else this.set(this.state.anim, this.state.motion)
  }

  private goDrink(): void {
    const w = this.water
    const p = this.position()
    if (!w || Math.abs(w.y - p.y) > 3) return this.idle()
    const s = this.d.world.screenAt(p)
    const side: 1 | -1 = w.x >= p.x ? 1 : -1
    const spot = w.x - side * mouthReach(this.d.pet) * this.scale(s)
    this.walkTo(spot, false, (at) => {
      this.enter('eat')
      this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
      this.after(this.rand(2000, 3500), () => this.idle(this.rand(2000, 4000), at))
    })
  }

  private eat(side: 1 | -1, at: Point): void {
    this.enter('eat')
    this.set('eat', { kind: 'still', x: at.x, y: at.y }, side)
    this.after(this.rand(5000, 7000), () => {
      const food = this.bowl?.food ?? 'kibble'
      this.affect({ hunger: -FOOD_FILLS[food], affection: 6 })
      this.d.onEvent?.('fed', food)
      if (this.bowl) this.setBowl({ ...this.bowl, full: false }, 15_000)
      this.chirp('fed', true)
      if (this.d.random() < 0.6) {
        if (!this.water) this.putWater(false)
        return this.goDrink()
      }
      this.purr(2000, at)
    })
  }

  private treat(): void {
    const now = this.d.now()
    this.treatsAt = this.treatsAt.filter((t) => now - t < 10 * 60_000)
    if (this.treatsAt.length >= 4) {
      // Spoiled already: a sniff, and it turns away.
      this.say('mrrh.')
      return this.refuse()
    }
    this.treatsAt.push(now)
    const p = this.position()
    const t: Thing = {
      id: this.nextThingId++,
      kind: 'treat',
      motion: { kind: 'still', x: p.x, y: p.y }
    }
    this.things.push(t)
    const s = this.d.world.screenAt(p)
    const drop = { x: p.x + this.state.facing * this.halfWidth(s) * 1.6, y: p.y - 140 }
    this.dropThing(t, drop, 0, 0)
    this.chirp('begging', true)
    // It goes for it once it lands.
    this.d.setTimer(() => {
      if (!this.things.includes(t) || t.motion.kind !== 'still') return
      const at = this.thingAt(t)
      const here = this.position()
      const side: 1 | -1 = at.x >= here.x ? 1 : -1
      const reach = this.halfWidth(s) * 0.8
      if (Math.abs(at.y - here.y) > 3) return // it landed somewhere else; it will find it later
      this.walkTo(at.x - side * reach, false, (to) => this.eatThing(t, side, to))
    }, 900)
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

  /** A toy dangled in JM's hand: under it, crouch, and leap to snatch it. */
  private chaseToy(c: CursorInfo, sameScreen: boolean, dx: number, up: number): void {
    if (this.mode === 'sleep' || this.mode === 'eat' || this.mode === 'kick') return
    if (!sameScreen) {
      if (this.mode !== 'walk' && this.mode !== 'run') this.comeHere()
      return
    }
    const now = this.d.now()
    if (Math.abs(dx) < 150 && up > -20 && up < 230 && now >= this.pounceReadyAt) {
      this.toyChase = true
      return this.crouch(c.p)
    }
    if (Math.abs(dx) > 60) return this.chaseX(c.p.x - Math.sign(dx) * 30, Math.abs(dx) > 250)
    if (this.mode !== 'idle') this.idle(undefined)
    else this.watch(c, dx)
  }

  /** Got it: the toy is out of JM's hand and its own now. */
  private snatch(at: Point): void {
    const t = this.heldThing
    if (!t) return
    this.heldThing = null
    this.snatched = true
    const side: 1 | -1 = this.state.facing
    t.motion = { kind: 'still', x: at.x + side * 10, y: at.y }
    this.affect({ affection: 1.5 })
    this.d.onEvent?.('caught')
    this.d.onEvent?.('played', t.kind)
    this.say('brrp!')
    if (t.kind === 'mouse') return this.wrestle(t, side, at)
    this.pickUp(t, side, at)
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
  /**
   * `anim` is how it looks on the way down: 'fall' (dropped or tossed: it twists to land on its
   * feet) or 'pounce' (a hop it meant to make).
   */
  private fallFrom(
    p: Point,
    vx: number,
    vy: number,
    then?: () => void,
    bouncy = true,
    anim: AnimName = 'fall'
  ): void {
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
    this.set(anim, motion, facing)
    // Tossed at the side of the screen: it hits the edge and bounces back off it.
    const wall = wallSeconds(motion, 120)
    if (wall < Infinity)
      return this.after(wall * 1000, () => {
        const at = positionAt(motion, motion.t0 + wall * 1000, this.d.cursor())
        this.d.onEvent?.('bonked')
        this.fallFrom(at, -vx * 0.45, vy + GRAVITY * wall, then, bouncy, 'fall')
      })
    const landed = positionAt(motion, Infinity, this.d.cursor())
    const air = fallSeconds(motion)
    const hit = vy + GRAVITY * air // how fast it comes down
    this.after(air * 1000, () =>
      this.land(landed, () => {
        // A hard landing: a little bounce first (a toss, or a long way down).
        if (bouncy && hit > 900)
          return this.fallFrom(landed, vx * 0.3, -Math.min(260, hit * 0.18), then, false, 'pounce')
        this.touchDown(landed, then)
      })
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

  private reminderNow(): 'break' | 'sleep' | null {
    if (this.reminder && this.d.now() > this.reminder.until) this.reminder = null
    return this.reminder?.kind ?? null
  }

  /** Its personality's nudges (an average cat when there is no profile). */
  private get tp(): Temper {
    return this.d.temper?.() ?? AVERAGE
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
      need: this.reminderNow() ?? (hungry ? 'food' : null),
      water: this.water ? { ...this.water } : null,
      bowl: this.bowl ? { ...this.bowl } : null,
      laser: this.state.laser,
      say: talking ? { ...talking } : null,
      bed: this.bed ? { ...this.bed } : null,
      drowsy: this.drowsy,
      cover,
      items: this.itemViews(),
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
