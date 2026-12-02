import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { positionAt } from '../../shared/motion'
import type { CatState, PetConfig, Point } from '../../shared/types'
import { Cat } from './cat'
import { World, type Screen, type Win } from './world'

// The cat among app windows: standing on them, riding along, falling off, hiding inside.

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

function win(id: number, z: number, x: number, y: number, width: number, height: number): Win {
  return { id, z, rect: { x, y, width, height }, tab: 0, browser: false, youtube: false }
}

let clock: FakeClock
let world: World
let cursor: Point
let rnd: number
let states: CatState[]
let cat: Cat

const last = (): CatState => states[states.length - 1]
const where = (): Point => positionAt(last().motion, clock.now(), cursor)

beforeEach(() => {
  clock = new FakeClock()
  world = new World()
  world.setScreens([MAIN], 1)
  cursor = { x: 1800, y: 100 }
  rnd = 0.99 // no exploring unless a test wants it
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

/** Drop the cat from the scruff at `p` with no throw. */
function dropAt(p: Point): void {
  cursor = p
  cat.grab()
  cat.release({ x: 0, y: 0 })
  clock.advance(3000)
}

describe('world ledges', () => {
  it('uses window tops with room above, not maximized ones', () => {
    world.setWindows([win(1, 0, 0, 0, 1920, 1040), win(2, 1, 300, 500, 800, 400)])
    const tops = world.ledges().filter((l) => l.kind === 'top')
    expect(tops.map((l) => l.win)).toEqual([2])
  })

  it('splits a ledge where a window in front covers it', () => {
    world.setWindows([win(1, 0, 600, 300, 200, 600), win(2, 1, 300, 500, 800, 400)])
    const open = world.openLedges(50).filter((l) => l.win === 2)
    expect(open).toHaveLength(2)
    expect(open[0].x1).toBe(600)
    expect(open[1].x0).toBe(800)
  })

  it('keeps lines seen inside a window with that window when it moves', () => {
    world.setWindows([win(1, 0, 100, 100, 1000, 800)])
    world.setLines([{ win: 1, kind: 'line', x0: 200, x1: 900, y: 600 }], MAIN.bounds)
    const moved = world.setWindows([win(1, 0, 150, 120, 1000, 800)])
    expect(moved.get(1)).toEqual({ x: 50, y: 20 })
    expect(world.ledges().find((l) => l.kind === 'line')).toMatchObject({
      x0: 250,
      x1: 950,
      y: 620
    })
  })
})

describe('the cat on windows', () => {
  beforeEach(() => {
    world.setWindows([win(7, 0, 400, 600, 900, 300)])
  })

  it('dropped above a window lands on its top edge', () => {
    dropAt({ x: 800, y: 300 })
    expect(where().y).toBeCloseTo(600, 0)
    expect(last().motion.kind).toBe('still')
  })

  it('rides along when its window moves', () => {
    dropAt({ x: 800, y: 300 })
    const before = where()
    const moved = world.setWindows([win(7, 0, 500, 550, 900, 300)])
    cat.surfacesChanged(moved)
    expect(where().x).toBeCloseTo(before.x + 100, 0)
    expect(where().y).toBeCloseTo(550, 0)
  })

  it('falls to the floor when its window is closed or minimized', () => {
    dropAt({ x: 800, y: 300 })
    cat.surfacesChanged(world.setWindows([]))
    expect(last().anim).toBe('fall')
    clock.advance(3000)
    expect(where().y).toBeCloseTo(FLOOR, 0)
  })

  it('is hidden inside its window when another window comes in front, and only naps or sits', () => {
    dropAt({ x: 800, y: 300 })
    cat.surfacesChanged(
      world.setWindows([win(9, 0, 300, 200, 1200, 800), win(7, 1, 400, 600, 900, 300)])
    )
    expect(last().cover.length).toBeGreaterThan(0)
    expect(cat.doing()).toContain('hidden inside a window')
    clock.advance(60_000)
    expect(['sit', 'sleep', 'blink', 'watch']).toContain(last().anim)
    expect(where().y).toBeCloseTo(600, 0) // still in its window, not wandering off
  })

  it('goes for a walk and jumps up onto a window within reach', () => {
    world.setWindows([win(7, 0, 400, 880, 900, 300)]) // top 160 above the floor
    dropAt({ x: 200, y: 900 })
    rnd = 0.01 // explore, and pick the first option
    let up = false
    for (let i = 0; i < 40 && !up; i++) {
      clock.advance(2000)
      up = Math.abs(where().y - 880) < 1
    }
    expect(up).toBe(true)
  })
})

describe('lines inside windows', () => {
  const browserWin = (tab: number, z = 0): Win => ({
    ...win(5, z, 0, 0, 1920, 1040),
    browser: true,
    tab
  })

  it('drops a line that is in plain view but no longer seen, keeps one under a window', () => {
    world.setWindows([win(1, 0, 100, 100, 1000, 800)])
    world.setLines([{ win: 1, kind: 'line', x0: 200, x1: 900, y: 600 }], MAIN.bounds)
    world.setLines([], MAIN.bounds)
    expect(world.ledges().filter((l) => l.kind === 'line')).toHaveLength(0)

    world.setLines([{ win: 1, kind: 'line', x0: 200, x1: 900, y: 600 }], MAIN.bounds)
    world.setWindows([win(2, 0, 0, 0, 1920, 1040), win(1, 1, 100, 100, 1000, 800)])
    world.setLines([], MAIN.bounds) // covered now, so it could not be seen
    expect(world.ledges().filter((l) => l.kind === 'line')).toHaveLength(1)
  })

  it('stays in its tab when JM switches tabs, hidden, and is there again on coming back', () => {
    world.setWindows([browserWin(111)])
    world.setLines([{ win: 5, kind: 'line', x0: 300, x1: 1500, y: 500, tab: 111 }], MAIN.bounds)
    dropAt({ x: 800, y: 300 })
    expect(where().y).toBeCloseTo(500, 0)

    cat.surfacesChanged(world.setWindows([browserWin(222)])) // another tab in front
    expect(where().y).toBeCloseTo(500, 0) // did not fall
    expect(last().cover.length).toBe(1)
    expect(cat.doing()).toContain('hidden inside a window')

    cat.surfacesChanged(world.setWindows([browserWin(111)])) // back to its tab
    expect(last().cover).toEqual([])
    expect(where().y).toBeCloseTo(500, 0)
  })
})

describe('mischief', () => {
  let calls: string[]
  let allowed: boolean
  let typing: boolean
  let seenAt: () => number

  function naughtyCat(): void {
    calls = []
    states = []
    cat = new Cat({
      pet,
      world,
      now: clock.now,
      random: () => rnd,
      cursor: () => cursor,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      emit: (s) => states.push(s),
      mischief: {
        allowed: () => allowed,
        idleSeconds: () => 60, // JM has been ignoring it
        typing: () => typing,
        minimize: (id) => (calls.push(`minimize ${id}`), true),
        restore: (id) => (calls.push(`restore ${id}`), true),
        isDown: () => true,
        playPause: () => void calls.push('playPause'),
        videoSeenAt: () => seenAt()
      }
    })
  }

  beforeEach(() => {
    allowed = true
    typing = false
    seenAt = () => 0
    rnd = 0.01
    naughtyCat()
  })

  /** A maximized window with a line high up near its minimize button, the cat on that line. */
  function onLineNearButton(w: Win = win(3, 0, 0, 0, 1920, 1040)): void {
    world.setWindows([w])
    world.setLines(
      [{ win: w.id, kind: 'line', x0: 1500, x1: 1900, y: 220, tab: w.tab }],
      MAIN.bounds
    )
    rnd = 0.99
    dropAt({ x: 1700, y: 120 })
    expect(where().y).toBeCloseTo(220, 0)
    rnd = 0.01
  }

  it('swipes its window down, falls when it is gone, and brings it back later', () => {
    onLineNearButton()
    for (let i = 0; i < 20 && !calls.length; i++) clock.advance(1000)
    expect(calls).toEqual(['minimize 3'])
    cat.surfacesChanged(world.setWindows([])) // Windows hid it
    clock.advance(5000)
    expect(where().y).toBeCloseTo(FLOOR, 0)
    clock.advance(130_000)
    expect(calls).toContain('restore 3')
  })

  it('goes to the video, pats its middle to pause it, then pats it again to play', () => {
    const yt: Win = { ...win(4, 0, 0, 0, 1920, 1040), browser: true, youtube: true, tab: 9 }
    world.setWindows([yt])
    world.setVideo({ win: 4, rect: { x: 1400, y: 100, width: 480, height: 270 } })
    // A line below the video for the cat to start from.
    world.setLines([{ win: 4, kind: 'line', x0: 1450, x1: 1900, y: 420, tab: 9 }], MAIN.bounds)
    rnd = 0.99
    dropAt({ x: 1700, y: 300 })
    rnd = 0.01
    clock.advance(60_000)
    expect(calls.filter((c) => c === 'playPause')).toHaveLength(2)
    expect(calls.some((c) => c.startsWith('minimize'))).toBe(false)
  })

  it('climbs from the floor, line by line, up to the minimize button and swipes it', () => {
    world.setWindows([win(3, 0, 0, 0, 1920, 1040)])
    world.setLines(
      [890, 740, 590, 440, 290, 160].map((y) => ({
        win: 3,
        kind: 'line' as const,
        x0: 1500,
        x1: 1900,
        y
      })),
      MAIN.bounds
    )
    rnd = 0.99
    dropAt({ x: 1700, y: 1000 })
    expect(where().y).toBeCloseTo(FLOOR, 0)
    rnd = 0.01
    const heights = new Set<number>()
    for (let i = 0; i < 120 && !calls.includes('minimize 3'); i++) {
      clock.advance(1000)
      heights.add(Math.round(where().y))
    }
    expect(calls).toContain('minimize 3')
    expect([...heights].some((h) => h <= 300)).toBe(true) // it really went up there
  })

  it('JM can have it all back at once, and then it leaves the windows alone for a while', () => {
    world.setWindows([win(3, 0, 0, 0, 1920, 1040)])
    // Lines it can climb, so it can always get back up to the minimize button.
    world.setLines(
      [890, 740, 590, 440, 290, 160].map((y) => ({
        win: 3,
        kind: 'line' as const,
        x0: 1500,
        x1: 1900,
        y
      })),
      MAIN.bounds
    )
    rnd = 0.99
    dropAt({ x: 1700, y: 1000 })
    rnd = 0.01
    for (let i = 0; i < 120 && !calls.includes('minimize 3'); i++) clock.advance(1000)
    expect(calls).toEqual(['minimize 3'])
    expect(cat.mess()).toEqual({ windows: 1, video: false })
    expect(cat.bringBackAll()).toBe(1)
    expect(calls).toEqual(['minimize 3', 'restore 3'])
    expect(cat.mess()).toEqual({ windows: 0, video: false })
    // Longer than its usual rest between pranks (8 to 18 minutes): it leaves the window alone.
    clock.advance(19 * 60_000)
    expect(calls).toEqual(['minimize 3', 'restore 3'])
  })

  it('never presses play on a video JM already played again', () => {
    const yt: Win = { ...win(4, 0, 0, 0, 1920, 1040), browser: true, youtube: true, tab: 9 }
    world.setWindows([yt])
    world.setVideo({ win: 4, rect: { x: 1400, y: 100, width: 480, height: 270 } })
    world.setLines([{ win: 4, kind: 'line', x0: 1450, x1: 1900, y: 420, tab: 9 }], MAIN.bounds)
    seenAt = () => clock.now() // the video keeps moving: JM pressed play again
    rnd = 0.99
    dropAt({ x: 1700, y: 300 })
    rnd = 0.01
    clock.advance(60_000)
    expect(calls.filter((c) => c === 'playPause')).toHaveLength(1)
  })

  it('leaves a video alone unless it is a real YouTube tab', () => {
    const ad: Win = { ...win(4, 0, 0, 0, 1920, 1040), browser: true, youtube: false, tab: 9 }
    world.setWindows([ad])
    world.setVideo({ win: 4, rect: { x: 1400, y: 100, width: 480, height: 270 } })
    world.setLines([{ win: 4, kind: 'line', x0: 1450, x1: 1900, y: 420, tab: 9 }], MAIN.bounds)
    rnd = 0.99
    dropAt({ x: 1700, y: 300 })
    rnd = 0.01
    clock.advance(60_000)
    expect(calls).not.toContain('playPause')
  })

  it('does nothing when JM turned mischief off, or is typing', () => {
    allowed = false
    onLineNearButton()
    clock.advance(30_000)
    expect(calls).toEqual([])
    allowed = true
    typing = true
    clock.advance(30_000)
    expect(calls).toEqual([])
  })
})

describe('games and other full-screen apps', () => {
  it('gives the cat nothing to climb in them', () => {
    const game: Win = { ...win(8, 0, 0, 0, 1920, 1080), full: true, busy: true }
    world.setWindows([game, win(2, 1, 300, 500, 800, 400)])
    world.setLines([{ win: 8, kind: 'line', x0: 100, x1: 900, y: 400 }], MAIN.bounds)
    expect(world.ledges().filter((l) => l.win === 8)).toEqual([])
  })
})

describe('going up', () => {
  beforeEach(() => {
    world.setWindows([win(3, 0, 0, 0, 1920, 1040)]) // maximized: no top edge to use
    rnd = 0.99
  })

  function goesUpTo(y: number): string[] {
    world.setLines([{ win: 3, kind: 'line', x0: 300, x1: 1500, y }], MAIN.bounds)
    dropAt({ x: 900, y: 1000 })
    rnd = 0.01 // explore, first option
    const anims: string[] = []
    // Until it stands up there (hanging from the edge, its paws are already at that height).
    const busy = (): boolean => ['hang', 'climb', 'pounce', 'crouch'].includes(last().anim)
    for (let i = 0; i < 160 && (Math.abs(where().y - y) > 1 || busy()); i++) {
      clock.advance(100)
      if (anims[anims.length - 1] !== last().anim) anims.push(last().anim)
    }
    expect(where().y).toBeCloseTo(y, 0)
    return anims
  }

  it('jumps up onto a line in reach: crouch, leap, land', () => {
    const anims = goesUpTo(FLOOR - 150)
    expect(anims).toContain('crouch')
    expect(anims).toContain('pounce')
    expect(anims).not.toContain('hang')
  })

  it('a bit too high to land on: leaps, hangs on the edge, and pulls itself up', () => {
    const anims = goesUpTo(FLOOR - 230)
    expect(anims.indexOf('hang')).toBeGreaterThan(anims.indexOf('pounce'))
    expect(anims.indexOf('climb')).toBeGreaterThan(anims.indexOf('hang'))
  })

  it('never jumps further up than it can reach, however many lines there are', () => {
    world.setLines(
      [
        { win: 3, kind: 'line', x0: 300, x1: 1500, y: 100 },
        { win: 3, kind: 'line', x0: 300, x1: 1500, y: 850 }
      ],
      MAIN.bounds
    )
    dropAt({ x: 900, y: 1000 })
    rnd = 0.01
    let highest = FLOOR
    for (let i = 0; i < 200; i++) {
      clock.advance(100)
      highest = Math.min(highest, where().y)
    }
    expect(highest).toBeGreaterThan(800) // only the line at 850 was in reach
  })
})

describe('climbing a wall', () => {
  it('climbs a divider paw over paw up to a line too high to jump to', () => {
    world.setWindows([win(3, 0, 0, 0, 1920, 1040)])
    world.setLines([{ win: 3, kind: 'line', x0: 600, x1: 1200, y: 560 }], MAIN.bounds) // 480 up
    world.setWalls([{ win: 3, x: 900, y0: 540, y1: 1040 }])
    rnd = 0.99
    dropAt({ x: 800, y: 1000 })
    rnd = 0.01
    const anims = new Set<string>()
    let up = false
    for (let i = 0; i < 300 && !up; i++) {
      clock.advance(100)
      anims.add(last().anim)
      up = Math.abs(where().y - 560) < 1 && !['climb', 'crouch'].includes(last().anim)
    }
    expect(anims.has('climb')).toBe(true)
    expect(up).toBe(true)
    expect(where().x).toBeGreaterThan(850)
  })
})
