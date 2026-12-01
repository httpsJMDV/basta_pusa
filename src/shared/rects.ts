import type { Rect } from './types'

// Rectangle maths for windows: what part of something is left showing when windows in front
// cover bits of it.

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const r = Math.min(a.x + a.width, b.x + b.width)
  const bt = Math.min(a.y + a.height, b.y + b.height)
  return r > x && bt > y ? { x, y, width: r - x, height: bt - y } : null
}

/** What is left of `r` after cutting out every cover, as non-overlapping rectangles. */
export function subtract(r: Rect, covers: readonly Rect[]): Rect[] {
  let pieces: Rect[] = [r]
  for (const c of covers) {
    const next: Rect[] = []
    for (const p of pieces) {
      const hole = intersect(p, c)
      if (!hole) {
        next.push(p)
        continue
      }
      // Up to four bands around the hole: above, below, left, right.
      const top = hole.y - p.y
      const bottom = p.y + p.height - (hole.y + hole.height)
      const left = hole.x - p.x
      const right = p.x + p.width - (hole.x + hole.width)
      if (top > 0) next.push({ x: p.x, y: p.y, width: p.width, height: top })
      if (bottom > 0) next.push({ x: p.x, y: hole.y + hole.height, width: p.width, height: bottom })
      if (left > 0) next.push({ x: p.x, y: hole.y, width: left, height: hole.height })
      if (right > 0)
        next.push({ x: hole.x + hole.width, y: hole.y, width: right, height: hole.height })
    }
    pieces = next
  }
  return pieces
}

/** How much of `r` (0 to 1) still shows with these covers in front of it. */
export function shownFraction(r: Rect, covers: readonly Rect[]): number {
  const whole = r.width * r.height
  if (whole <= 0) return 0
  return subtract(r, covers).reduce((sum, p) => sum + p.width * p.height, 0) / whole
}

/** Parts of the span [x0, x1] not inside any of the covered spans. */
export function openSpans(x0: number, x1: number, covered: [number, number][]): [number, number][] {
  let spans: [number, number][] = [[x0, x1]]
  for (const [a, b] of covered) {
    const next: [number, number][] = []
    for (const [s, e] of spans) {
      if (b <= s || a >= e) next.push([s, e])
      else {
        if (a > s) next.push([s, a])
        if (b < e) next.push([b, e])
      }
    }
    spans = next
  }
  return spans
}
