import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CatState, PetConfig, Point, Stats } from '../../shared/types'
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
const FLOOR = 1040

let clock: FakeClock
let world: World
let cursor: Point
let rnd: number
let states: CatState[]
let cat: Cat

function makeCat(stats?: Stats): Cat {
  return new Cat({
    pet,
    world,
    now: clock.now,
    random: () => rnd,
    cursor: () => cursor,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    emit: (s) => states.push(s),
    stats
  })
}

/** Move the cursor and let the cat's reflexes see it. */
function move(p: Point, speed = 200, stillMs = 0): void {
  cursor = p
  cat.react({ p, speed, stillMs })
}

/** Walk in, then sit (with rnd 0.75 a content cat keeps choosing to sit). It ends up at x 389. */
function settle(): void {
  cat.start()
  clock.advance(20_000)
}

beforeEach(() => {
  clock = new FakeClock()
  world = new World()
  world.setScreens([MAIN], MAIN.id)
  cursor = { x: 800, y: 500 }
  rnd = 0.75
  states = []
  cat = makeCat()
})

describe('Cat body', () => {
  it('walks in from the left edge of the main screen and sits on the taskbar', () => {
    cat.start()
    expect(cat.current.anim).toBe('walk')
    expect(cat.current.facing).toBe(1)
    expect(cat.position().x).toBeLessThan(0)

    clock.advance(20_000)
    expect(cat.current.anim).toBe('sit')
    expect(cat.position()).toEqual({ x: 389, y: FLOOR })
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
    expect(cat.position()).toEqual({ x: 500, y: FLOOR })
  })

  it('can be tossed sideways but never off the screen, and does not like it', () => {
    cat.start()
    const before = cat.getStats().affection
    cat.grab()
    cursor = { x: 1800, y: 200 }
    cat.release({ x: 5000, y: -3000 })
    expect(cat.current.facing).toBe(1)
    expect(cat.getStats().affection).toBeLessThan(before - 3)
    clock.advance(3000)
    const p = cat.position()
    expect(p.y).toBe(FLOOR)
    expect(p.x).toBeLessThanOrEqual(1920 - 40)
  })

  it('thrown at the side of the screen, it hits it and bounces back off it', () => {
    cat.start()
    const events: string[] = []
    cat = new Cat({
      pet,
      world,
      now: clock.now,
      random: () => rnd,
      cursor: () => cursor,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      emit: (s) => states.push(s),
      onEvent: (e) => events.push(e)
    })
    cat.start()
    cat.grab()
    cursor = { x: 1700, y: 200 }
    cat.release({ x: 1800, y: -600 }) // 900 px/s to the right
    clock.advance(400)
    expect(events).toContain('bonked')
    expect(cat.current.facing).toBe(-1) // coming back off the wall
    clock.advance(3000)
    const p = cat.position()
    expect(p.y).toBe(FLOOR)
    expect(p.x).toBeLessThan(1920 - 60) // it ended up back off the wall, not stuck against it
  })

  it('wakes up when clicked, a little grumpy', () => {
    settle()
    cat.command('sleep')
    expect(cat.current.anim).toBe('sleep')
    const before = cat.getStats().affection
    cat.click()
    expect(cat.current.anim).toBe('sit')
    expect(cat.getStats().affection).toBeLessThan(before)
  })

  it('comes to the cursor and stops beside it', () => {
    settle()
    move({ x: 1500, y: 600 })
    cat.command('come')
    expect(cat.current.facing).toBe(1)
    clock.advance(15_000)
    expect(Math.abs(cat.position().x - 1500)).toBeLessThanOrEqual(40)
  })

  it('walks in from the edge of another monitor when called there', () => {
    world.setScreens([MAIN, RIGHT], MAIN.id)
    settle()
    move({ x: 2400, y: 500 })
    cat.command('come')
    expect(cat.position().y).toBe(984)
    expect(cat.position().x).toBeLessThan(1920) // just off the left edge of the right monitor
    clock.advance(30_000)
    expect(cat.position().y).toBe(984)
    expect(Math.abs(cat.position().x - 2400)).toBeLessThanOrEqual(40)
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
    expect(cat.position()).toEqual({ x: 960, y: FLOOR })
  })

  it('stands on the new floor when the taskbar changes height', () => {
    settle()
    world.setScreens([{ ...MAIN, workArea: { x: 0, y: 0, width: 1920, height: 1000 } }], MAIN.id)
    cat.screensChanged()
    expect(cat.position().y).toBe(1000)

    world.setScreens([MAIN], MAIN.id)
    cat.screensChanged()
    expect(cat.current.anim).toBe('fall')
    clock.advance(1000)
    expect(cat.position().y).toBe(FLOOR)
  })

  it('ignores commands while hidden and carries on when shown', () => {
    settle()
    cat.setHidden(true)
    expect(cat.current.hidden).toBe(true)
    cat.command('sleep')
    expect(cat.current.anim).toBe('sit')
    cat.setHidden(false)
    expect(cat.current.hidden).toBe(false)
    expect(cat.current.anim).toBe('sit')
  })

  it('gets tired and hungry while awake, and rests while asleep', () => {
    settle()
    const awake = cat.getStats()
    clock.advance(10 * 60_000)
    expect(cat.getStats().energy).toBeLessThan(awake.energy)
    expect(cat.getStats().hunger).toBeGreaterThan(awake.hunger)

    cat.command('sleep')
    const sleepy = cat.getStats().energy
    clock.advance(30_000)
    expect(cat.getStats().energy).toBeGreaterThan(sleepy)
  })

  it('sends a new state with a higher number on every change', () => {
    cat.start()
    clock.advance(60_000)
    const seqs = states.map((s) => s.seq)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
    expect(new Set(seqs).size).toBe(seqs.length)
  })
})

describe('Cat reflexes', () => {
  it('watches the cursor and turns to face it', () => {
    settle()
    move({ x: 689, y: 900 })
    expect(cat.current.anim).toBe('watch')
    expect(cat.current.facing).toBe(1)
    move({ x: 89, y: 900 })
    expect(cat.current.facing).toBe(-1)
    move({ x: 89, y: 900 }, 0, 3000) // the cursor has rested a while: stop staring
    expect(cat.current.anim).toBe('sit')
  })

  it('pounces on the cursor when it darts past, then waits before pouncing again', () => {
    settle()
    move({ x: 589, y: 900 }, 1500)
    expect(cat.current.anim).toBe('crouch')
    expect(cat.current.facing).toBe(1)

    clock.advance(800)
    expect(cat.current.anim).toBe('pounce')
    const m = cat.current.motion
    expect(m.kind === 'fall' && m.vy < 0).toBe(true) // jumping up
    expect(cat.position().y).toBeLessThan(FLOOR)

    clock.advance(1000)
    expect(cat.position()).toEqual({ x: 589, y: FLOOR })
    expect(cat.current.anim).toBe('purr') // caught it

    clock.advance(1500)
    move({ x: 300, y: 900 }, 1500)
    expect(cat.current.anim).not.toBe('crouch')
  })

  it('does not pounce when tired', () => {
    cat = makeCat({ hunger: 20, energy: 20, affection: 60 })
    settle()
    move({ x: 589, y: 900 }, 1500)
    expect(cat.current.anim).not.toBe('crouch')
  })

  it('rubs against the cursor when it rests beside the cat, and stops when it leaves', () => {
    settle()
    const before = cat.getStats().affection
    move({ x: 450, y: 1000 }, 0, 1200)
    clock.advance(1000)
    expect(cat.current.anim).toBe('rub')
    expect(cat.current.facing).toBe(1)
    expect(cat.getStats().affection).toBeGreaterThan(before)

    move({ x: 900, y: 500 })
    expect(cat.current.anim).not.toBe('rub')
  })

  it('purrs when stroked, and keeps purring while the stroking goes on', () => {
    settle()
    const before = cat.getStats().affection
    cat.stroke(100)
    expect(cat.current.anim).toBe('sit')
    cat.stroke(150)
    expect(cat.current.anim).toBe('purr')

    clock.advance(1800)
    cat.stroke(100)
    clock.advance(1800)
    expect(cat.current.anim).toBe('purr')
    expect(cat.getStats().affection).toBeGreaterThan(before + 2)

    clock.advance(2500)
    expect(cat.current.anim).toBe('sit')
  })

  it('purrs when patted, but quick repeat clicks do not count twice', () => {
    settle()
    const before = cat.getStats().affection
    cat.click()
    cat.click()
    cat.click()
    expect(cat.current.anim).toBe('purr')
    expect(cat.getStats().affection).toBeCloseTo(before + 2, 0)
  })

  it('sulks with its back turned when it feels unloved, until petted a lot', () => {
    cat = makeCat({ hunger: 20, energy: 80, affection: 10 })
    settle()
    expect(cat.current.anim).toBe('sulk')
    move({ x: 689, y: 900 })
    expect(cat.current.anim).toBe('sulk') // ignores the cursor

    cat.stroke(300)
    expect(cat.current.anim).toBe('sulk')
    cat.stroke(350)
    expect(cat.current.anim).toBe('purr')
    expect(cat.getStats().affection).toBeGreaterThan(15)
  })

  it('follows the cursor around when it loves JM', () => {
    cat = makeCat({ hunger: 20, energy: 80, affection: 90 })
    settle()
    expect(['walk', 'run']).toContain(cat.current.anim) // chose to come over
    move({ x: 1500, y: 600 })
    expect(cat.current.anim).toBe('run') // far away now: hurries after it
    clock.advance(10_000)
    expect(Math.abs(cat.position().x - 1440)).toBeLessThanOrEqual(1)
  })
})

describe('Cat food and play', () => {
  it('walks to the bowl, eats, and the empty bowl goes away later', () => {
    settle()
    cat.command('feed')
    expect(cat.current.bowl?.full).toBe(true)
    clock.advance(2000)
    expect(cat.current.anim).toBe('eat')
    const bowl = cat.current.bowl!
    // Mouth over the bowl: 9 art pixels in front of the feet at scale 3.
    expect(bowl.x - cat.position().x).toBeCloseTo(27)

    clock.advance(7000)
    expect(cat.getStats().hunger).toBeLessThan(1)
    expect(cat.current.bowl?.full).toBe(false)
    expect(cat.current.anim).toBe('purr')

    clock.advance(16_000)
    expect(cat.current.bowl).toBeNull()
  })

  it('asks for food when hungry', () => {
    cat = makeCat({ hunger: 85, energy: 80, affection: 60 })
    cat.start()
    expect(cat.current.need).toBe('food')
  })

  it('loves a treat', () => {
    cat = makeCat({ hunger: 50, energy: 80, affection: 50 })
    settle()
    cat.command('treat')
    // A real treat drops in beside it; it goes over and eats it.
    expect(states[states.length - 1].items.some((i) => i.kind === 'treat')).toBe(true)
    clock.advance(10_000)
    expect(states[states.length - 1].items.some((i) => i.kind === 'treat')).toBe(false)
    expect(cat.getStats().hunger).toBeLessThan(40)
    expect(cat.getStats().affection).toBeGreaterThan(53)
  })

  it('will not take a fifth treat in ten minutes', () => {
    cat = makeCat({ hunger: 50, energy: 80, affection: 50 })
    settle()
    for (let i = 0; i < 4; i++) {
      cat.command('treat')
      clock.advance(10_000)
    }
    cat.command('treat')
    expect(states[states.length - 1].items.some((i) => i.kind === 'treat')).toBe(false)
    expect(cat.current.anim).toBe('sulk')
  })

  it('chases the laser dot and pounces on it, for a minute', () => {
    settle()
    cat.command('laser')
    expect(cat.current.laser).toBe(true)

    move({ x: 1500, y: 1000 })
    expect(cat.current.anim).toBe('run')
    clock.advance(3000)
    const x = cat.position().x
    move({ x: x + 100, y: 1000 })
    expect(cat.current.anim).toBe('crouch')

    clock.advance(61_000)
    move({ x: 1000, y: 1000 })
    expect(cat.current.laser).toBe(false)
  })
})

describe('Cat and its soul', () => {
  it('follows a plan step by step, then goes back to its own choices', () => {
    settle()
    move({ x: 1200, y: 900 })
    cat.takePlan({ mood: 'clingy', steps: ['walk_to_cursor', 'meow', 'loaf'], say: 'mrrp?' })
    expect(cat.mood()).toBe('clingy')
    expect(['walk', 'run']).toContain(cat.current.anim)
    clock.advance(25_000)
    expect(Math.abs(cat.position().x - 1200)).toBeLessThanOrEqual(40)
    expect(states.some((s) => s.say?.text === 'mrrp?')).toBe(true) // said the soul's line
    expect(cat.current.anim).toBe('sit') // loafing
  })

  it('says the line straight away when the plan has no meow step', () => {
    settle()
    cat.takePlan({ mood: 'happy', steps: ['sit'], say: 'prrr~' })
    expect(cat.current.say?.text).toBe('prrr~')
    expect(cat.current.say!.until).toBeGreaterThan(clock.now())
    clock.advance(10_000)
    expect(cat.current.say).toBeNull()
  })

  it('keeps napping when the soul says nap, and wakes when it wants something else', () => {
    settle()
    cat.command('sleep')
    cat.takePlan({ mood: 'sleepy', steps: ['nap'], say: '' })
    expect(cat.current.anim).toBe('sleep')
    cat.takePlan({ mood: 'playful', steps: ['zoomies'], say: '' })
    expect(cat.current.anim).toBe('run')
  })

  it('finishes what it is doing before starting the plan', () => {
    settle()
    cat.command('feed')
    clock.advance(2000)
    expect(cat.current.anim).toBe('eat')
    cat.takePlan({ mood: 'happy', steps: ['wander'], say: '' })
    expect(cat.current.anim).toBe('eat')
  })

  it('tells the soul what happens to it, and meows about it on its own', () => {
    const events: string[] = []
    cat = new Cat({
      pet,
      world,
      now: clock.now,
      random: () => 0, // always chatty
      cursor: () => cursor,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      emit: (s) => states.push(s),
      onEvent: (e) => events.push(e)
    })
    cat.start()
    clock.advance(20_000)
    cat.click()
    expect(events).toContain('petted')
    expect(cat.current.say?.text).toMatch(/pr|mrrp/)
    cat.grab()
    cursor = { x: 900, y: 200 }
    cat.release({ x: 3000, y: 0 })
    expect(events).toEqual(['petted', 'picked_up', 'tossed'])
    expect(cat.current.say?.text).toBe('MRAOW!')
  })

  it('says hello: comes over in the morning, dances on a party day', () => {
    settle()
    cat.greet('morning')
    expect(cat.current.say?.text).toBe('mrrrow~ mrrp!')
    expect(['walk', 'run']).toContain(cat.current.anim) // on its way over to JM
    clock.advance(20_000)
    cat.greet('party')
    expect(cat.current.anim).toBe('dance')
  })

  it('a sleeping cat sleeps on when JM is back from a short break', () => {
    settle()
    cat.command('sleep')
    cat.greet('back')
    expect(cat.current.anim).toBe('sleep')
  })

  it('describes what it is doing for the soul', () => {
    settle()
    expect(cat.doing()).toBe('sitting')
    cat.command('sleep')
    expect(cat.doing()).toBe('sleeping')
  })
})

describe('Cat when the mind runs out', () => {
  const BED_X = 1920 - 44 - 44 // right edge of the screen, minus its half width twice

  it('walks to its bed and sleeps there until the mind is back', () => {
    settle()
    cat.setMind('asleep')
    expect(cat.current.bed).toEqual({ x: BED_X, y: FLOOR })
    expect(['walk', 'run']).toContain(cat.current.anim)
    clock.advance(60_000)
    expect(cat.current.anim).toBe('sleep')
    expect(cat.position()).toEqual({ x: BED_X, y: FLOOR })
    expect(cat.doing()).toBe('sleeping in its bed')
  })

  it('goes back to bed after being woken or carried off', () => {
    settle()
    cat.setMind('asleep')
    clock.advance(60_000)
    cat.click()
    expect(cat.current.anim).toBe('sit')
    clock.advance(30_000)
    expect(cat.current.anim).toBe('sleep')
    expect(cat.position().x).toBe(BED_X)

    cat.grab()
    cursor = { x: 600, y: 400 }
    cat.release({ x: 0, y: 0 })
    clock.advance(60_000)
    expect(cat.current.anim).toBe('sleep')
    expect(cat.position().x).toBe(BED_X)
  })

  it('wakes with a stretch and puts the bed away', () => {
    settle()
    cat.setMind('asleep')
    clock.advance(60_000)
    cat.setMind('awake')
    expect(cat.current.anim).toBe('stretch')
    expect(cat.current.bed).not.toBeNull()
    clock.advance(2000)
    expect(cat.current.anim).toBe('sit')
    expect(cat.current.bed).toBeNull()
  })

  it('finishes eating before it goes to bed', () => {
    settle()
    cat.command('feed')
    clock.advance(2000)
    cat.setMind('offline')
    expect(cat.current.anim).toBe('eat')
    clock.advance(60_000)
    expect(cat.current.anim).toBe('sleep')
    expect(cat.position().x).toBe(BED_X)
  })

  it('gets drowsy and yawns when the quota runs low', () => {
    settle()
    cat.setMind('drowsy')
    expect(cat.current.drowsy).toBe(true)
    clock.advance(10_000)
    expect(states.some((s) => s.anim === 'yawn')).toBe(true)
    cat.setMind('awake')
    expect(cat.current.drowsy).toBe(false)
  })
})
