import { describe, expect, it } from 'vitest'
import { GRAVITY, fallSeconds, isMoving, positionAt, wallSeconds } from './motion'
import { pixelScale } from './pet'

const cursor = { x: 10, y: 20 }

describe('wallSeconds', () => {
  const fall = {
    kind: 'fall' as const,
    x: 800,
    y: 0,
    vy: 0,
    t0: 0,
    floorY: 400,
    minX: 50,
    maxX: 900
  }
  it('says when a sideways throw reaches the side wall before landing', () => {
    expect(wallSeconds({ ...fall, vx: 500 })).toBeCloseTo(0.2)
    expect(wallSeconds({ ...fall, vx: -1500 })).toBeCloseTo(0.5)
  })
  it('no wall: it lands first, or is barely moving sideways', () => {
    expect(wallSeconds({ ...fall, vx: -100 })).toBe(Infinity) // lands after ~0.55 s, 55 px on
    expect(wallSeconds({ ...fall, vx: 90 }, 120)).toBe(Infinity)
    expect(wallSeconds({ ...fall, vx: 0 })).toBe(Infinity)
  })
})

describe('positionAt', () => {
  it('walks in a straight line and stops at the end time', () => {
    const m = { kind: 'line' as const, x: 100, y: 500, vx: 50, t0: 1000, t1: 3000 }
    expect(positionAt(m, 1000, cursor)).toEqual({ x: 100, y: 500 })
    expect(positionAt(m, 2000, cursor)).toEqual({ x: 150, y: 500 })
    expect(positionAt(m, 9000, cursor)).toEqual({ x: 200, y: 500 })
    expect(positionAt(m, 0, cursor)).toEqual({ x: 100, y: 500 })
  })

  it('follows the cursor while held', () => {
    expect(positionAt({ kind: 'held' }, 0, cursor)).toEqual(cursor)
  })

  it('falls to the floor and stays there, inside the side walls', () => {
    const m = {
      kind: 'fall' as const,
      x: 100,
      y: 0,
      vx: -1000,
      vy: 0,
      t0: 0,
      floorY: 400,
      minX: 50,
      maxX: 900
    }
    const s = fallSeconds(m)
    expect(s).toBeCloseTo(Math.sqrt((2 * 400) / GRAVITY))
    expect(positionAt(m, s * 1000 + 5000, cursor)).toEqual({ x: 50, y: 400 })
    expect(isMoving(m, s * 500)).toBe(true)
    expect(isMoving(m, s * 1000 + 1)).toBe(false)
  })

  it('lands at once when dropped below the floor', () => {
    expect(
      fallSeconds({
        kind: 'fall',
        x: 0,
        y: 500,
        vx: 0,
        vy: 0,
        t0: 0,
        floorY: 400,
        minX: 0,
        maxX: 1
      })
    ).toBe(0)
  })
})

describe('pixelScale', () => {
  it('rounds so each art pixel covers whole screen pixels', () => {
    expect(pixelScale(3, 1)).toBe(3)
    expect(pixelScale(3, 1.25) * 1.25).toBe(4)
    expect(pixelScale(3, 1.5) * 1.5).toBe(5)
  })
})
