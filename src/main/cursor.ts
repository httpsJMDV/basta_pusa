import type { Point } from '../shared/types'

interface Sample extends Point {
  t: number
}

export interface CursorTick {
  p: Point
  /** Screen pixels per second. */
  speed: number
  /** How long since it last moved, in ms. */
  stillMs: number
}

/**
 * Watches the mouse cursor (JM) across every screen. Electron has no global mouse-move event,
 * so it polls about 60 times a second, which is cheap.
 */
export class CursorWatcher {
  private samples: Sample[] = []
  private movedAt: number
  private handle: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly read: () => Point,
    private readonly on: { move?: (p: Point) => void; tick?: (info: CursorTick) => void },
    private readonly now: () => number = Date.now
  ) {
    this.movedAt = now()
  }

  start(intervalMs = 16): void {
    this.stop()
    this.tick()
    this.handle = setInterval(() => this.tick(), intervalMs)
  }

  stop(): void {
    if (this.handle) clearInterval(this.handle)
    this.handle = null
  }

  tick(): void {
    const p = this.read()
    const t = this.now()
    const last = this.samples[this.samples.length - 1]
    this.samples.push({ x: p.x, y: p.y, t })
    if (this.samples.length > 12) this.samples.shift()
    if (!last || last.x !== p.x || last.y !== p.y) {
      this.movedAt = t
      this.on.move?.(p)
    }
    if (this.on.tick) {
      const v = this.velocity()
      this.on.tick({ p, speed: Math.hypot(v.x, v.y), stillMs: t - this.movedAt })
    }
  }

  last(): Point {
    const s = this.samples[this.samples.length - 1]
    return s ? { x: s.x, y: s.y } : this.read()
  }

  /** Screen pixels per second over the last `windowMs`; zero when the cursor has stopped. */
  velocity(windowMs = 90): Point {
    const end = this.samples[this.samples.length - 1]
    if (!end || this.now() - end.t > windowMs) return { x: 0, y: 0 }
    const start = this.samples.find((s) => end.t - s.t <= windowMs) ?? end
    const dt = (end.t - start.t) / 1000
    if (dt <= 0) return { x: 0, y: 0 }
    return { x: (end.x - start.x) / dt, y: (end.y - start.y) / dt }
  }
}
