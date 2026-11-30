import { describe, expect, it } from 'vitest'
import { CursorWatcher } from './cursor'

describe('CursorWatcher', () => {
  it('reports moves only when the cursor changes, and measures how fast it went', () => {
    let t = 0
    let p = { x: 0, y: 0 }
    const moves: unknown[] = []
    const w = new CursorWatcher(
      () => p,
      (q) => moves.push(q),
      () => t
    )
    w.tick()
    for (let i = 1; i <= 5; i++) {
      t += 16
      p = { x: i * 16, y: 0 } // 1000 px per second
      w.tick()
    }
    t += 16
    w.tick() // stood still for one tick
    expect(moves).toHaveLength(6)
    expect(w.velocity(90).x).toBeGreaterThan(600)

    for (let i = 0; i < 10; i++) {
      t += 16
      w.tick()
    }
    expect(w.velocity(90)).toEqual({ x: 0, y: 0 })
  })
})
