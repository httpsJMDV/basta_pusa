import type { AnimName, CatState, Motion, PetConfig, Point } from '../../shared/types'
import { fallSeconds, positionAt } from '../../shared/motion'
import { anchorOf, pixelScale } from '../../shared/pet'
import type { Screen, World } from './world'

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
}

export type CatCommand = 'sit' | 'walk' | 'sleep' | 'come'

type Mode = 'idle' | 'walk' | 'run' | 'sleep' | 'held' | 'fall'

/** Energy gained or spent per minute in each mode (0 to 100). */
const ENERGY_PER_MIN: Record<Mode, number> = {
  idle: -0.8,
  walk: -2,
  run: -4,
  sleep: 6,
  held: -1,
  fall: 0
}

/**
 * The cat's body: where it is and what it is doing. Phase 1 decides on its own with simple
 * odds; in Phase 3 the AI soul will hand it plans instead.
 */
export class Cat {
  private mode: Mode = 'idle'
  private state: CatState
  private timer: unknown = null
  private energy = 70
  private energyAt: number

  constructor(private readonly d: CatDeps) {
    this.energyAt = d.now()
    const s = d.world.primary()
    this.state = {
      anim: 'sit',
      facing: 1,
      motion: { kind: 'still', x: s.workArea.x + s.workArea.width / 2, y: d.world.floorY(s) },
      hidden: false,
      seq: 0
    }
  }

  get current(): CatState {
    return this.state
  }

  get currentMode(): Mode {
    return this.mode
  }

  energyLevel(): number {
    this.tickEnergy()
    return this.energy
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

  // ---------- input ----------

  grab(): void {
    if (this.state.hidden) return
    this.enter('held')
    this.set('dangle', { kind: 'held' })
  }

  /** Let go of the cat. `velocity` is how fast the cursor was moving, so it can be tossed. */
  release(velocity: Point): void {
    if (this.mode !== 'held') return
    const c = this.d.cursor()
    const s = this.d.world.screenAt(c)
    const feet = { x: c.x, y: c.y + this.holdToFeet(s) }
    this.fallFrom(feet, s, clamp(velocity.x * 0.5, -900, 900), clamp(velocity.y * 0.5, -1100, 600))
  }

  click(): void {
    if (this.mode === 'sleep' || this.mode === 'walk' || this.mode === 'run') this.idle()
  }

  command(c: CatCommand): void {
    if (this.state.hidden || this.mode === 'held' || this.mode === 'fall') return
    if (c === 'sit') this.idle(this.rand(20_000, 30_000))
    else if (c === 'walk') this.wander(false)
    else if (c === 'sleep') this.sleep()
    else this.comeHere()
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.state.hidden) return
    if (hidden) {
      const p = this.position()
      this.enter('idle')
      this.state = { ...this.state, hidden: true }
      this.set('sit', { kind: 'still', x: p.x, y: p.y })
    } else {
      this.state = { ...this.state, hidden: false }
      this.settle()
    }
  }

  /** Monitors were added, removed or rearranged, or the taskbar moved. */
  screensChanged(): void {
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

  // ---------- behaviour ----------

  private decide(): void {
    const e = this.energyLevel()
    const choice = this.pick<'walk' | 'run' | 'sit' | 'sleep'>([
      ['walk', 3],
      ['run', 0.4],
      ['sit', 1.5],
      ['sleep', e < 25 ? 6 : e < 50 ? 0.8 : 0.1]
    ])
    if (choice === 'walk' || choice === 'run') this.wander(choice === 'run')
    else if (choice === 'sleep') this.sleep()
    else this.idle()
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

  private comeHere(): void {
    const c = this.d.cursor()
    const target = this.d.world.screenAt(c)
    const here = this.d.world.screenAt(this.position())
    if (target.id !== here.id) {
      // Walk in from the side of that screen nearest the cursor.
      const half = this.halfWidth(target)
      const left = target.workArea.x
      const right = left + target.workArea.width
      const x = c.x - left < right - c.x ? left - half : right + half
      this.set('sit', { kind: 'still', x, y: this.d.world.floorY(target) })
    }
    this.walkTo(c.x, Math.abs(c.x - this.position().x) > 400, target)
  }

  private walkTo(targetX: number, run: boolean, s: Screen): void {
    const p = this.position()
    const floor = this.d.world.floorY(s)
    const [min, max] = this.d.world.walkRange(s, this.halfWidth(s))
    const tx = clamp(targetX, min, max)
    const dx = tx - p.x
    if (Math.abs(dx) < 2) return this.idle()
    const speed = run ? this.d.pet.speed.run : this.d.pet.speed.walk
    const ms = (Math.abs(dx) / speed) * 1000
    const now = this.d.now()
    this.enter(run ? 'run' : 'walk')
    this.set(
      run ? 'run' : 'walk',
      { kind: 'line', x: p.x, y: floor, vx: Math.sign(dx) * speed, t0: now, t1: now + ms },
      dx > 0 ? 1 : -1
    )
    this.after(ms, () => this.stopAt({ x: tx, y: floor }))
  }

  private fallFrom(p: Point, s: Screen, vx: number, vy: number): void {
    const floorY = this.d.world.floorY(s)
    const [minX, maxX] = this.d.world.walkRange(s, this.halfWidth(s))
    const motion: Extract<Motion, { kind: 'fall' }> = {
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
    this.after(fallSeconds(motion) * 1000, () => this.stopAt(landed, this.rand(2500, 5000)))
  }

  /** End a move exactly where it was headed (no rounding drift), then sit. */
  private stopAt(p: Point, idleMs?: number): void {
    this.idle(idleMs, p)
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
    this.tickEnergy()
    this.mode = mode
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
    this.state = { anim, motion, facing, hidden: this.state.hidden, seq: this.state.seq + 1 }
    this.d.emit(this.state)
  }

  private tickEnergy(): void {
    const now = this.d.now()
    this.energy = clamp(
      this.energy + (ENERGY_PER_MIN[this.mode] * (now - this.energyAt)) / 60_000,
      0,
      100
    )
    this.energyAt = now
  }

  private halfWidth(s: Screen): number {
    return (this.d.pet.frameWidth * pixelScale(this.d.pet.scale, s.scaleFactor)) / 2 - 4
  }

  /** From the scruff (under the cursor) down to the feet. */
  private holdToFeet(s: Screen): number {
    const [, ay] = anchorOf(this.d.pet, 'dangle')
    const [, fy] = anchorOf(this.d.pet, 'fall')
    return (fy - ay) * this.d.pet.frameHeight * pixelScale(this.d.pet.scale, s.scaleFactor)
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
