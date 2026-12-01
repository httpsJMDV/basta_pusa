import type { Rect } from '../../shared/types'

// Long straight horizontal lines on the screen, for the cat to stand on: panel borders in VS
// Code, the edge of a video, a row of thumbnails. The screen image is only looked at in memory
// to find them, then dropped; it is never kept or sent anywhere.

export interface Bitmap {
  /** BGRA, 4 bytes a pixel, rows top to bottom. */
  data: Uint8Array
  width: number
  height: number
}

export interface Line {
  x0: number
  x1: number
  y: number
}

export interface FindOptions {
  /** Shortest line worth standing on, in bitmap pixels. */
  minLength: number
  /** How different the rows above and below must be (0-255) to count as an edge. */
  threshold?: number
  /** Areas to ignore (the cat itself, its bubbles, this app's windows). */
  ignore?: Rect[]
  /** Rows to look at, [from, to). */
  rows?: [number, number]
}

/** Gaps this wide in an edge (anti-aliasing, a cursor, an icon) do not break it. */
const MAX_GAP = 6
/** Of the pixels along a line that can be seen, this many must be edge. */
const MIN_FILL = 0.88

/**
 * Finds long horizontal edges: rows where the colour above and below differ, all along. An
 * edge between two areas (or a thin rule) shows on two or three rows next to each other; those
 * become one line.
 */
export function findLines(img: Bitmap, o: FindOptions): Line[] {
  const { data, width, height } = img
  const threshold = (o.threshold ?? 11) * 3 // compared as a sum over the three colours
  const [r0, r1] = o.rows ?? [0, height]
  const ignore = (o.ignore ?? []).map((r) => ({
    x0: Math.floor(r.x),
    x1: Math.ceil(r.x + r.width),
    y0: Math.floor(r.y),
    y1: Math.ceil(r.y + r.height)
  }))
  const raw: Line[] = []
  const unknown = new Uint8Array(width)
  for (let y = Math.max(1, r0); y < Math.min(height - 1, r1); y++) {
    unknown.fill(0)
    for (const r of ignore)
      if (y >= r.y0 && y < r.y1)
        for (let x = Math.max(0, r.x0); x < Math.min(width, r.x1); x++) unknown[x] = 1
    const above = (y - 1) * width * 4
    const below = (y + 1) * width * 4
    let start = -1 // where the current run began
    let lastEdge = -1
    let seen = 0 // known pixels in the run
    let edges = 0 // of those, edge pixels
    const close = (): void => {
      if (start >= 0 && lastEdge - start + 1 >= o.minLength && seen > 0 && edges / seen >= MIN_FILL)
        raw.push({ x0: start, x1: lastEdge + 1, y })
      start = -1
      seen = 0
      edges = 0
    }
    for (let x = 0; x < width; x++) {
      let edge: boolean
      if (unknown[x]) {
        edge = start >= 0 // hidden: bridges a run but counts for nothing
      } else {
        const a = above + x * 4
        const b = below + x * 4
        const d =
          Math.abs(data[a] - data[b]) +
          Math.abs(data[a + 1] - data[b + 1]) +
          Math.abs(data[a + 2] - data[b + 2])
        edge = d >= threshold
        if (start >= 0 || edge) seen++
        if (edge) edges++
      }
      if (edge) {
        if (start < 0) start = x
        lastEdge = x
      } else if (start >= 0 && x - lastEdge > MAX_GAP) {
        close()
      }
    }
    close()
  }
  return merge(raw)
}

/** Lines on rows next to each other that overlap are one edge: keep one, at the middle row. */
function merge(lines: Line[]): Line[] {
  const out: (Line & { rows: number[] })[] = []
  for (const l of lines) {
    const same = out.find(
      (m) =>
        l.y - m.rows[m.rows.length - 1] <= 2 &&
        Math.min(m.x1, l.x1) - Math.max(m.x0, l.x0) > 0.5 * Math.min(m.x1 - m.x0, l.x1 - l.x0)
    )
    if (same) {
      same.rows.push(l.y)
      same.x0 = Math.min(same.x0, l.x0)
      same.x1 = Math.max(same.x1, l.x1)
    } else out.push({ ...l, rows: [l.y] })
  }
  return out.map((m) => ({ x0: m.x0, x1: m.x1, y: m.rows[Math.floor((m.rows.length - 1) / 2)] }))
}

/**
 * Keeps only lines seen twice in a row, so moving pictures (a playing video, an animation) do
 * not turn into ledges that vanish under the cat.
 */
export class SteadyLines {
  private last: Line[] = []

  update(found: Line[]): Line[] {
    const steady = found.filter((l) => this.last.some((p) => alike(p, l)))
    this.last = found
    return steady
  }

  reset(): void {
    this.last = []
  }
}

function alike(a: Line, b: Line): boolean {
  if (Math.abs(a.y - b.y) > 2) return false
  const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  return overlap >= 0.8 * Math.min(a.x1 - a.x0, b.x1 - b.x0)
}
