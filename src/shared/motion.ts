import type { Motion, Point } from './types'

/** Screen pixels per second squared. */
export const GRAVITY = 2600

/** Where a motion puts the cat at time `t`. A held cat hangs from the cursor. */
export function positionAt(m: Motion, t: number, cursor: Point): Point {
  switch (m.kind) {
    case 'still':
      return { x: m.x, y: m.y }
    case 'held':
      return { x: cursor.x, y: cursor.y }
    case 'line': {
      const s = (Math.min(Math.max(t, m.t0), m.t1) - m.t0) / 1000
      return { x: m.x + m.vx * s, y: m.y + (m.vy ?? 0) * s }
    }
    case 'fall': {
      const total = fallSeconds(m)
      const s = Math.min(Math.max(t - m.t0, 0) / 1000, total)
      const x = Math.min(Math.max(m.x + m.vx * s, m.minX), m.maxX)
      // Exactly on the floor once landed, not a rounding error above it.
      const y = s >= total ? m.floorY : Math.min(m.y + m.vy * s + 0.5 * GRAVITY * s * s, m.floorY)
      return { x, y }
    }
  }
}

/**
 * Seconds until a falling (or jumping) cat reaches the floor. A jump starts on the floor with
 * an upward speed (vy below zero), goes up, and comes back down.
 */
export function fallSeconds(m: Extract<Motion, { kind: 'fall' }>): number {
  const drop = m.floorY - m.y
  const disc = m.vy * m.vy + 2 * GRAVITY * drop
  if (disc < 0) return 0
  return Math.max(0, (-m.vy + Math.sqrt(disc)) / GRAVITY)
}

/**
 * Seconds until a fall flying sideways reaches a side wall (minX or maxX), or Infinity if it
 * lands first or is hardly moving sideways (slower than `minSpeed`).
 */
export function wallSeconds(m: Extract<Motion, { kind: 'fall' }>, minSpeed = 0): number {
  if (Math.abs(m.vx) <= Math.max(minSpeed, 1e-6)) return Infinity
  const t = ((m.vx > 0 ? m.maxX : m.minX) - m.x) / m.vx
  return t >= 0 && t < fallSeconds(m) ? t : Infinity
}

/** True while the cat's position is changing on its own. */
export function isMoving(m: Motion, t: number): boolean {
  if (m.kind === 'line') return t < m.t1
  if (m.kind === 'fall') return t < m.t0 + fallSeconds(m) * 1000
  return m.kind === 'held'
}
