import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { positionAt } from '../../shared/motion'
import type { CatState, PetConfig, Point, Stats } from '../../shared/types'
import { Cat, type CatEvent } from './cat'
import { World, type Screen, type Win } from './world'

// Toys and snacks: they fall like things do, and the cat eats, bats, carries and pushes them.

const pet = JSON.parse(
  readFileSync(resolve(__dirname, '../../../pets/cat/config.json'), 'utf8')
) as PetConfig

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
const FLOOR = 1040
const win = (id: number, z: number, x: number, y: number, w: number, h: number): Win => ({
  id,
  z,
  rect: { x, y, width: w, height: h },
  tab: 0,
  browser: false,
  youtube: false
})

let clock: FakeClock
let world: World
let cursor: Point
let rnd: number
let states: CatState[]
let events: [CatEvent, string | undefined][]
let cat: Cat

const last = (): CatState => states[states.length - 1]
const where = (): Point => positionAt(last().motion, clock.now(), cursor)
const thing = (kind: string): Point | null => {
  const it = last().items.find((i) => i.kind === kind && !i.carried)
  return it ? positionAt(it.motion, clock.now(), cursor) : null
}

function makeCat(stats?: Stats): void {
  states = []
  events = []
  cat = new Cat({
    pet,
    world,
    now: clock.now,
    random: () => rnd,
    cursor: () => cursor,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    emit: (s) => states.push(s),
    stats,
    onEvent: (e, d) => events.push([e, d])
  })
}

function dropCatAt(p: Point): void {
  cursor = p
  cat.grab()
  cat.release({ x: 0, y: 0 })
  clock.advance(3000)
}

beforeEach(() => {
  clock = new FakeClock()
  world = new World()
  world.setScreens([MAIN], 1)
  cursor = { x: 1800, y: 100 }
  rnd = 0.99
  makeCat()
})

describe('things', () => {
  it('fall from where they are dropped onto the window below', () => {
    world.setWindows([win(4, 0, 300, 600, 900, 300)])
    cat.give('yarn', { x: 700, y: 200 })
    clock.advance(2000)
    expect(thing('yarn')!.y).toBeCloseTo(600, 0)
  })

  it('a mug of coffee that falls far spills', () => {
    cat.give('coffee', { x: 700, y: 300 })
    clock.advance(2000)
    expect(thing('spilled')!.y).toBeCloseTo(FLOOR, 0)
    expect(events.map(([e]) => e)).toContain('spilled')
  })

  it('fall again when the window they rest on is closed', () => {
    world.setWindows([win(4, 0, 300, 600, 900, 300)])
    cat.give('sock', { x: 700, y: 400 })
    clock.advance(2000)
    cat.surfacesChanged(world.setWindows([]))
    clock.advance(2000)
    expect(thing('sock')!.y).toBeCloseTo(FLOOR, 0)
  })
})

describe('the cat and things', () => {
  it('a hungry cat goes and eats a fish lying near it', () => {
    makeCat({ hunger: 80, energy: 60, affection: 60 })
    dropCatAt({ x: 600, y: 900 })
    cat.give('fish', { x: 760, y: 800 })
    rnd = 0.01
    clock.advance(20_000)
    expect(events.some(([e, d]) => e === 'ate_snack' && d === 'fish')).toBe(true)
    expect(thing('fish')).toBeNull()
  })

  it('pushes a mug off the ledge it shares, after a look at JM', () => {
    world.setWindows([win(4, 0, 300, 600, 600, 300)])
    dropCatAt({ x: 700, y: 400 }) // onto the window's top
    expect(where().y).toBeCloseTo(600, 0)
    cat.give('coffee', { x: 820, y: 500 }) // near the right end
    clock.advance(2000)
    rnd = 0.01
    clock.advance(25_000)
    expect(events.map(([e]) => e)).toContain('knocked_item')
    expect(thing('spilled') ?? thing('coffee')).not.toBeNull()
    expect((thing('spilled') ?? thing('coffee'))!.y).toBeGreaterThan(600)
  })

  it('picks a sock up in its mouth and puts it down again', () => {
    dropCatAt({ x: 600, y: 900 })
    cat.give('sock', { x: 720, y: 900 })
    clock.advance(2000)
    rnd = 0.01
    let carried = false
    for (let i = 0; i < 300 && !carried; i++) {
      clock.advance(100)
      carried = last().items.some((it) => it.carried)
    }
    expect(carried).toBe(true)
    clock.advance(60_000)
    expect(last().items.some((it) => it.carried)).toBe(false)
    expect(thing('sock')).not.toBeNull()
  })

  it('eats whatever food was put in its bowl, and says which', () => {
    makeCat({ hunger: 90, energy: 60, affection: 60 })
    dropCatAt({ x: 600, y: 900 })
    cat.feedWith('tuna')
    expect(last().bowl?.food).toBe('tuna')
    clock.advance(20_000)
    expect(events).toContainEqual(['fed', 'tuna'])
  })
})

describe('physics', () => {
  it('a ball of yarn dropped from high up bounces, then rolls on', () => {
    cat.give('yarn', { x: 700, y: 200 })
    const falls = new Set<unknown>()
    for (let i = 0; i < 80; i++) {
      clock.advance(50)
      const it = last().items.find((x) => x.kind === 'yarn')!
      if (it.motion.kind === 'fall') falls.add(it.motion)
    }
    expect(falls.size).toBeGreaterThanOrEqual(2) // the drop, and at least one bounce
    expect(thing('yarn')!.y).toBeCloseTo(FLOOR, 0)
  })

  it('a sock barely bounces and stays about where it fell', () => {
    cat.give('sock', { x: 700, y: 900 })
    clock.advance(3000)
    expect(Math.abs(thing('sock')!.x - 700)).toBeLessThan(5)
  })

  it('a thing that lands against another pushes it along', () => {
    cat.give('sock', { x: 700, y: 1000 })
    clock.advance(2000)
    cat.give('fish', { x: 704, y: 1000 })
    clock.advance(3000)
    expect(Math.abs(thing('sock')!.x - 700)).toBeGreaterThan(10)
  })

  it('the cat bounces after a long fall, then lands in a soft crouch', () => {
    cursor = { x: 700, y: 300 }
    cat.grab()
    cat.release({ x: 0, y: 0 })
    const anims: string[] = []
    let falls = 0
    let lastMotion: unknown = null
    for (let i = 0; i < 80; i++) {
      clock.advance(25)
      const s = last()
      if (s.motion !== lastMotion && s.motion.kind === 'fall') falls++
      lastMotion = s.motion
      if (anims[anims.length - 1] !== s.anim) anims.push(s.anim)
    }
    expect(falls).toBe(2)
    expect(anims).toContain('crouch')
    expect(where().y).toBeCloseTo(FLOOR, 0)
  })
})

describe('the toy mouse', () => {
  it('gets pounced on, hugged and bunny-kicked, then swatted away', () => {
    dropCatAt({ x: 600, y: 900 })
    cat.give('mouse', { x: 720, y: 1000 })
    clock.advance(2000)
    rnd = 0.01
    const anims = new Set<string>()
    for (let i = 0; i < 300; i++) {
      clock.advance(100)
      anims.add(last().anim)
    }
    expect(anims.has('kick')).toBe(true)
    expect(events.map(([e]) => e)).toContain('played')
    expect(last().items.some((it) => it.kind === 'mouse' && !it.carried)).toBe(true)
  })
})

describe('limits and little lives', () => {
  it('too tired to dance: it yawns and lies down instead', () => {
    makeCat({ hunger: 20, energy: 5, affection: 60 })
    dropCatAt({ x: 600, y: 900 })
    cat.command('dance')
    expect(last().anim).toBe('yawn')
    clock.advance(2500)
    expect(last().anim).toBe('sleep')
  })

  it('rolling over near the end of a ledge, it rolls right off', () => {
    world.setWindows([win(4, 0, 300, 600, 400, 300)]) // top from 310 to 690
    dropCatAt({ x: 660, y: 400 })
    expect(where().y).toBeCloseTo(600, 0)
    cat.command('roll') // it faces right, towards the end
    clock.advance(6000)
    expect(where().y).toBeCloseTo(FLOOR, 0)
  })

  it('reminds JM to take a break, until JM does', () => {
    dropCatAt({ x: 600, y: 900 })
    cat.remind('break')
    expect(last().need).toBe('break')
    cat.stopReminding()
    expect(last().need).toBeNull()
  })

  it('after a meal it usually has a drink from a water bowl beside it', () => {
    makeCat({ hunger: 90, energy: 60, affection: 60 })
    dropCatAt({ x: 600, y: 900 })
    rnd = 0.3
    cat.feedWith('kibble')
    clock.advance(15_000)
    expect(last().water).not.toBeNull()
  })
})

describe('playing with JM', () => {
  it('JM picks a toy up and drops it: it falls from the cursor', () => {
    cat.give('yarn', { x: 700, y: 1000 })
    clock.advance(3000)
    const id = last().items.find((i) => i.kind === 'yarn')!.id
    expect(cat.grabThing(id)).toBe(true)
    expect(last().items.find((i) => i.id === id)!.motion.kind).toBe('held')
    cursor = { x: 900, y: 500 }
    cat.releaseThing({ x: 0, y: 0 })
    clock.advance(4000)
    expect(thing('yarn')!.y).toBeCloseTo(FLOOR, 0)
  })

  it('a toy thrown at the side of the screen bounces back off it', () => {
    cat.give('yarn', { x: 700, y: 1000 })
    clock.advance(3000)
    const id = last().items.find((i) => i.kind === 'yarn')!.id
    cat.grabThing(id)
    cursor = { x: 1600, y: 500 }
    cat.releaseThing({ x: 1600, y: 0 }) // 960 px/s to the right
    clock.advance(6000)
    const at = thing('yarn')!
    expect(at.y).toBeCloseTo(FLOOR, 0)
    expect(at.x).toBeLessThan(1920 - 30)
  })

  it('a toy mouse dangled just above it gets snatched out of JM’s hand and bunny-kicked', () => {
    dropCatAt({ x: 600, y: 900 })
    cat.give('mouse', { x: 1500, y: 1000 })
    clock.advance(3000)
    const id = last().items.find((i) => i.kind === 'mouse')!.id
    cat.grabThing(id)
    cursor = { x: 640, y: 960 }
    let snatched = false
    for (let i = 0; i < 80 && !snatched; i++) {
      cat.react({ p: cursor, speed: 0, stillMs: 0 })
      clock.advance(50)
      snatched = cat.takeSnatch()
    }
    expect(snatched).toBe(true)
    expect(last().items.some((i) => i.motion.kind === 'held')).toBe(false)
    clock.advance(1500)
    expect(last().anim).toBe('kick')
  })
})
