import type { Point } from '../shared/types'

// Picking things up with the mouse (the cat, or a toy), worked out from the real mouse button
// and cursor (read from Windows about 60 times a second) rather than from the browser's pointer
// events, which are not reliable in a see-through, click-through window.

/** How far the cursor must move with the button down before it counts as picking up. */
const START_PX = 4
/** The toss speed comes from the cursor's last this-many ms. */
const TRAIL_MS = 100

/** What is under the cursor: the cat, a toy or snack (by id), or nothing of ours. */
export type DragTarget = 'cat' | number | null

export type DragAction =
  | { do: 'grab'; target: Exclude<DragTarget, null> }
  | { do: 'release'; target: Exclude<DragTarget, null>; velocity: Point }
  | { do: 'pat' }
  | null

export class DragTracker {
  private wasDown = false
  private press: { at: Point; target: Exclude<DragTarget, null> } | null = null
  private dragging = false
  private trail: { p: Point; t: number }[] = []

  /** True while it is carrying something (the cat or a toy). */
  get holding(): boolean {
    return this.dragging
  }

  /**
   * One look at the mouse: where it is, whether the main button is down, and what is under it.
   * Says what to do, if anything.
   */
  step(now: number, p: Point, down: boolean, over: DragTarget): DragAction {
    this.trail.push({ p, t: now })
    this.trail = this.trail.filter((s) => now - s.t <= TRAIL_MS)
    let action: DragAction = null
    // A press only counts if it starts on something of ours (not dragged over it from elsewhere).
    if (down && !this.wasDown && over !== null) this.press = { at: p, target: over }
    if (this.press && down && !this.dragging) {
      if (Math.hypot(p.x - this.press.at.x, p.y - this.press.at.y) > START_PX) {
        this.dragging = true
        action = { do: 'grab', target: this.press.target }
      }
    }
    if (this.press && !down) {
      const target = this.press.target
      action = this.dragging
        ? { do: 'release', target, velocity: this.velocity() }
        : target === 'cat'
          ? { do: 'pat' }
          : null
      this.press = null
      this.dragging = false
    }
    this.wasDown = down
    return action
  }

  /** It was taken out of JM's hand (the cat snatched the toy): stop carrying it. */
  cancel(): void {
    this.press = null
    this.dragging = false
  }

  /** Screen pixels a second, over the last moment of the drag. */
  private velocity(): Point {
    const a = this.trail[0]
    const b = this.trail[this.trail.length - 1]
    if (!a || !b || b.t <= a.t) return { x: 0, y: 0 }
    const dt = (b.t - a.t) / 1000
    return { x: (b.p.x - a.p.x) / dt, y: (b.p.y - a.p.y) / dt }
  }
}
