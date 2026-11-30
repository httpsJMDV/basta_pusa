import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CatState, PetConfig, Point } from '../../shared/types'
import { Cat } from './cat'
import { World, type Screen } from './world'

const pet = JSON.parse(
  readFileSync(resolve(__dirname, '../../../pets/cat/config.json'), 'utf8')
) as PetConfig

/** Timers that only fire when the test moves time forward. */
class FakeClock {
  t = 1_000_000
  private timers: { at: number; fn: () => void; id: number }[] = []
  private nextId = 0
  now = (): number => this.t
  setTimer = (fn: () => void, ms: number): number => {
    const id = ++this.nextId
    this.timers.push({ at: this.t + ms, fn, id })
    return id
  }
  clearTimer = (id: unknown): void => {
    this.timers = this.timers.filter((x) => x.id !== id)
  }
  advance(ms: number): void {
    const end = this.t + ms
    for (;;) {
      const due = this.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      this.timers = this.timers.filter((x) => x !== due)
      this.t = due.at
      due.fn()
    }
    this.t = end
  }
}

const MAIN: Screen = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  scaleFactor: 1
}
const RIGHT: Screen = {
  id: 2,
  bounds: { x: 1920, y: 0, width: 1280, height: 1024 },
  workArea: { x: 1920, y: 0, width: 1280, height: 984 },
  scaleFactor: 1
}

let clock: FakeClock
let world: World
let cursor: Point
let rnd: number
let states: CatState[]
let cat: Cat

beforeEach(() => {
  clock = new FakeClock()
  world = new World()
  world.setScreens([MAIN], MAIN.id)
  cursor = { x: 800, y: 500 }
  rnd = 0.75 // with these odds the cat chooses to keep sitting, so tests can look at it
  states = []
  cat = new Cat({
    pet,
    world,
    now: clock.now,
    random: () => rnd,
    cursor: () => cursor,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    emit: (s) => states.push(s)
  })
})

describe('Cat', () => {
  it('walks in from the left edge of the main screen and sits on the taskbar', () => {
    cat.start()
    expect(cat.current.anim).toBe('walk')
    expect(cat.current.facing).toBe(1)
    expect(cat.position().x).toBeLessThan(0)

    clock.advance(20_000)
    expect(cat.current.anim).toBe('sit')
    expect(cat.position().y).toBe(1040)
    expect(cat.position().x).toBeGreaterThan(0)
  })

  it('hangs from the cursor when picked up, then falls to the floor where it was dropped', () => {
    cat.start()
    cat.grab()
    expect(cat.current.anim).toBe('dangle')
    cursor = { x: 500, y: 300 }
    expect(cat.position()).toEqual({ x: 500, y: 300 })

    cat.release({ x: 0, y: 0 })
    expect(cat.current.anim).toBe('fall')
    // The feet start below the scruff by the dangle frame's height, so the sprite does not jump.
    expect(cat.position().y).toBeCloseTo(300 + (1 - 0.12) * 24 * 3)

    clock.advance(2000)
    expect(cat.current.anim).toBe('sit')
    expect(cat.position()).toEqual({ x: 500, y: 1040 })
  })

  it('can be tossed sideways but never off the screen', () => {
    cat.start()
    cat.grab()
    cursor = { x: 1800, y: 200 }
    cat.release({ x: 5000, y: -3000 })
    expect(cat.current.facing).toBe(1)
    clock.advance(3000)
    const p = cat.position()
    expect(p.y).toBe(1040)
    expect(p.x).toBeLessThanOrEqual(1920 - 40)
  })

  it('wakes up when clicked', () => {
    cat.start()
    clock.advance(20_000)
    cat.command('sleep')
    expect(cat.current.anim).toBe('sleep')
    cat.click()
    expect(cat.current.anim).toBe('sit')
  })

  it('comes to the cursor', () => {
    cat.start()
    clock.advance(20_000)
    cursor = { x: 1500, y: 600 }
    cat.command('come')
    expect(cat.current.facing).toBe(1)
    clock.advance(15_000)
    expect(cat.position().x).toBeCloseTo(1500)
  })

  it('walks in from the edge of another monitor when called there', () => {
    world.setScreens([MAIN, RIGHT], MAIN.id)
    cat.start()
    clock.advance(20_000)
    cursor = { x: 2400, y: 500 }
    cat.command('come')
    expect(cat.position().y).toBe(984)
    expect(cat.position().x).toBeLessThan(1920) // just off the left edge of the right monitor
    clock.advance(30_000)
    expect(cat.position()).toEqual({ x: expect.closeTo(2400), y: 984 })
  })

  it('moves to the main screen when its monitor is unplugged', () => {
    world.setScreens([MAIN, RIGHT], MAIN.id)
    cat.start()
    cat.grab()
    cursor = { x: 2500, y: 100 }
    cat.release({ x: 0, y: 0 })
    clock.advance(3000)
    expect(cat.position().y).toBe(984)

    world.setScreens([MAIN], MAIN.id)
    cat.screensChanged()
    expect(cat.position()).toEqual({ x: 960, y: 1040 })
  })

  it('stands on the new floor when the taskbar changes height', () => {
    cat.start()
    clock.advance(20_000)
    world.setScreens([{ ...MAIN, workArea: { x: 0, y: 0, width: 1920, height: 1000 } }], MAIN.id)
    cat.screensChanged()
    expect(cat.position().y).toBe(1000)

    world.setScreens([MAIN], MAIN.id)
    cat.screensChanged()
    expect(cat.current.anim).toBe('fall')
    clock.advance(1000)
    expect(cat.position().y).toBe(1040)
  })

  it('ignores commands while hidden and carries on when shown', () => {
    cat.start()
    clock.advance(20_000)
    cat.setHidden(true)
    expect(cat.current.hidden).toBe(true)
    cat.command('sleep')
    expect(cat.current.anim).toBe('sit')
    cat.setHidden(false)
    expect(cat.current.hidden).toBe(false)
    expect(cat.current.anim).toBe('sit')
  })

  it('gets tired while awake and rests while asleep', () => {
    cat.start()
    clock.advance(20_000)
    const awake = cat.energyLevel()
    clock.advance(10 * 60_000)
    expect(cat.energyLevel()).toBeLessThan(awake)

    cat.command('sleep')
    const sleepy = cat.energyLevel()
    clock.advance(30_000)
    expect(cat.energyLevel()).toBeGreaterThan(sleepy)
  })

  it('sends a new state with a higher number on every change', () => {
    cat.start()
    clock.advance(60_000)
    const seqs = states.map((s) => s.seq)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
    expect(new Set(seqs).size).toBe(seqs.length)
  })
})
