import { describe, expect, it } from 'vitest'
import { DragTracker } from './drag'

describe('picking things up', () => {
  it('press on the cat and move: grab; let go: release with the speed it was moving', () => {
    const d = new DragTracker()
    expect(d.step(0, { x: 100, y: 100 }, false, 'cat')).toBeNull()
    expect(d.step(16, { x: 100, y: 100 }, true, 'cat')).toBeNull() // pressed
    expect(d.step(32, { x: 103, y: 100 }, true, 'cat')).toBeNull() // not far enough yet
    expect(d.step(48, { x: 110, y: 100 }, true, 'cat')).toEqual({ do: 'grab', target: 'cat' })
    expect(d.holding).toBe(true)
    d.step(64, { x: 130, y: 100 }, true, null)
    const out = d.step(80, { x: 150, y: 100 }, false, null)
    expect(out?.do).toBe('release')
    if (out?.do === 'release') expect(out.velocity.x).toBeGreaterThan(500)
    expect(d.holding).toBe(false)
  })

  it('press and let go without moving is a pat', () => {
    const d = new DragTracker()
    d.step(0, { x: 5, y: 5 }, true, 'cat')
    expect(d.step(16, { x: 5, y: 5 }, false, 'cat')).toEqual({ do: 'pat' })
  })

  it('a press that started somewhere else and slid over the cat does nothing', () => {
    const d = new DragTracker()
    d.step(0, { x: 0, y: 0 }, true, null) // pressed on the app behind
    expect(d.step(16, { x: 50, y: 0 }, true, 'cat')).toBeNull()
    expect(d.step(32, { x: 50, y: 0 }, false, 'cat')).toBeNull()
  })

  it('a toy can be picked up and thrown too, but clicking it is not a pat', () => {
    const d = new DragTracker()
    d.step(0, { x: 0, y: 0 }, true, 7)
    expect(d.step(16, { x: 20, y: 0 }, true, 7)).toEqual({ do: 'grab', target: 7 })
    expect(d.step(32, { x: 40, y: 0 }, false, null)?.do).toBe('release')
    d.step(48, { x: 40, y: 0 }, true, 7)
    expect(d.step(64, { x: 40, y: 0 }, false, 7)).toBeNull()
  })

  it('stops carrying a toy the cat snatched', () => {
    const d = new DragTracker()
    d.step(0, { x: 0, y: 0 }, true, 7)
    d.step(16, { x: 20, y: 0 }, true, 7)
    d.cancel()
    expect(d.holding).toBe(false)
    expect(d.step(32, { x: 20, y: 0 }, false, null)).toBeNull()
  })
})
