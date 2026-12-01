import { describe, expect, it } from 'vitest'
import { intersect, openSpans, shownFraction, subtract } from './rects'

const R = { x: 0, y: 0, width: 100, height: 100 }

describe('rects', () => {
  it('intersects, or says they do not touch', () => {
    expect(intersect(R, { x: 50, y: 50, width: 100, height: 100 })).toEqual({
      x: 50,
      y: 50,
      width: 50,
      height: 50
    })
    expect(intersect(R, { x: 100, y: 0, width: 10, height: 10 })).toBeNull()
  })

  it('cuts a hole out of the middle as four bands that add up to the rest', () => {
    const pieces = subtract(R, [{ x: 25, y: 25, width: 50, height: 50 }])
    expect(pieces).toHaveLength(4)
    expect(pieces.reduce((s, p) => s + p.width * p.height, 0)).toBe(100 * 100 - 50 * 50)
  })

  it('leaves nothing when fully covered, and everything when the cover is elsewhere', () => {
    expect(subtract(R, [{ x: -10, y: -10, width: 200, height: 200 }])).toEqual([])
    expect(subtract(R, [{ x: 300, y: 0, width: 10, height: 10 }])).toEqual([R])
  })

  it('measures how much still shows with overlapping covers', () => {
    const covers = [
      { x: 0, y: 0, width: 50, height: 100 },
      { x: 25, y: 0, width: 50, height: 100 } // overlaps the first
    ]
    expect(shownFraction(R, covers)).toBeCloseTo(0.25)
  })

  it('finds the open parts of a span', () => {
    expect(
      openSpans(0, 100, [
        [10, 20],
        [50, 120]
      ])
    ).toEqual([
      [0, 10],
      [20, 50]
    ])
  })
})
