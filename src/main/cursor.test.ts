import { describe, expect, it } from 'vitest'
import { CursorWatcher, type CursorTick } from './cursor'

describe('CursorWatcher', () => {
  it('reports moves only when the cursor changes, and measures speed and stillness', () => {
    let t = 0
    let p = { x: 0, y: 0 }
    const moves: unknown[] = []
    const ticks: CursorTick[] = []
    const w = new CursorWatcher(
      () => p,
      { move: (q) => moves.push(q), tick: (info) => ticks.push(info) },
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
    expect(ticks[ticks.length - 1].speed).toBeGreaterThan(600)
    expect(ticks[ticks.length - 1].stillMs).toBe(16)

    for (let i = 0; i < 10; i++) {
      t += 16
      w.tick()
    }
    expect(w.velocity(90)).toEqual({ x: 0, y: 0 })
    expect(ticks[ticks.length - 1].stillMs).toBe(176)
  })
})
