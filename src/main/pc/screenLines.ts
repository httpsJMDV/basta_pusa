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
/** And the edge really seen must add up to this share of the shortest line. */
const MIN_SEEN = 0.6

/**
 * Finds long horizontal edges: rows where the colour above and below differ, all along. An
 * edge between two areas (or a thin rule) shows on two or three rows next to each other; those
 * become one line.
 */
export function findLines(img: Bitmap, o: FindOptions): Line[] {
  const { data, width, height } = img
  // Strong enough that JM can see it too: no hanging off lines nobody can see.
  const threshold = (o.threshold ?? 16) * 3 // compared as a sum over the three colours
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
    let lastEdge = -1 // the last real (seen) edge pixel in it
    let seen = 0 // known pixels in the run
    let edges = 0 // of those, edge pixels
    let hiddenFrom = -1 // where the hidden stretch the run is crossing began
    const close = (): void => {
      // Most of a line's length must really be seen: a scrap of edge beside a hidden area (the
      // cat itself) must not pass for a line running under it.
      const long = lastEdge - start + 1 >= o.minLength && edges >= o.minLength * MIN_SEEN
      if (start >= 0 && long && seen > 0 && edges / seen >= MIN_FILL)
        raw.push({ x0: start, x1: lastEdge + 1, y })
      start = -1
      seen = 0
      edges = 0
      hiddenFrom = -1
    }
    for (let x = 0; x < width; x++) {
      if (unknown[x]) {
        // Hidden: a run may cross it, but only if the edge carries on just past the far side.
        if (start >= 0 && hiddenFrom < 0) hiddenFrom = x
        continue
      }
      const a = above + x * 4
      const b = below + x * 4
      const d =
        Math.abs(data[a] - data[b]) +
        Math.abs(data[a + 1] - data[b + 1]) +
        Math.abs(data[a + 2] - data[b + 2])
      const edge = d >= threshold
      if (start >= 0 || edge) seen++
      if (edge) edges++
      if (edge) {
        if (start < 0) start = x
        lastEdge = x
        hiddenFrom = -1
      } else if (start >= 0) {
        // Just past a hidden stretch, the gap counts from its far side.
        const gap = hiddenFrom >= 0 ? x - (unknownEnd(unknown, hiddenFrom) - 1) : x - lastEdge
        if (gap > MAX_GAP) close()
      }
    }
    close()
  }
  return merge(raw)
}

/** The first pixel after the hidden stretch that starts at `from`. */
function unknownEnd(unknown: Uint8Array, from: number): number {
  let x = from
  while (x < unknown.length && unknown[x]) x++
  return x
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

export interface Wall {
  x: number
  y0: number
  y1: number
}

/**
 * Long straight vertical edges (panel dividers, the sides of things), for the cat to climb: the
 * same search as for lines, on the picture turned on its side.
 */
export function findWalls(img: Bitmap, o: FindOptions): Wall[] {
  const { data, width, height } = img
  const turned = new Uint8Array(data.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4
      const to = (x * height + y) * 4
      turned[to] = data[from]
      turned[to + 1] = data[from + 1]
      turned[to + 2] = data[from + 2]
      turned[to + 3] = data[from + 3]
    }
  const ignore = (o.ignore ?? []).map((r) => ({ x: r.y, y: r.x, width: r.height, height: r.width }))
  return findLines(
    { data: turned, width: height, height: width },
    { ...o, ignore, rows: undefined }
  ).map((l) => ({ x: l.y, y0: l.x0, y1: l.x1 }))
}

/** Block size for spotting movement between two looks, in bitmap pixels. */
const BLOCK = 16

/**
 * The playing video: the biggest patch of the screen that changed between two looks (a
 * video keeps changing; a page around it does not). Null when nothing that big moved.
 */
export function findMovingBox(
  before: Bitmap,
  now: Bitmap,
  o: { minWidth: number; minHeight: number; ignore?: Rect[] }
): Rect | null {
  if (before.width !== now.width || before.height !== now.height) return null
  const cols = Math.floor(now.width / BLOCK)
  const rows = Math.floor(now.height / BLOCK)
  const changed = new Uint8Array(cols * rows)
  const ignored = (x: number, y: number): boolean =>
    (o.ignore ?? []).some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)
  for (let by = 0; by < rows; by++)
    for (let bx = 0; bx < cols; bx++) {
      const cx = bx * BLOCK + BLOCK / 2
      const cy = by * BLOCK + BLOCK / 2
      if (ignored(cx, cy)) continue // the cat itself moves; that is not a video
      let diff = 0
      let n = 0
      for (let y = by * BLOCK; y < (by + 1) * BLOCK; y += 4)
        for (let x = bx * BLOCK; x < (bx + 1) * BLOCK; x += 4) {
          const i = (y * now.width + x) * 4
          diff +=
            Math.abs(now.data[i] - before.data[i]) +
            Math.abs(now.data[i + 1] - before.data[i + 1]) +
            Math.abs(now.data[i + 2] - before.data[i + 2])
          n++
        }
      if (diff / n > 24) changed[by * cols + bx] = 1
    }
  // The biggest group of changed blocks touching each other.
  const seen = new Uint8Array(cols * rows)
  let best: { x0: number; y0: number; x1: number; y1: number; count: number } | null = null
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || seen[start]) continue
    const box = { x0: cols, y0: rows, x1: 0, y1: 0, count: 0 }
    const stack = [start]
    seen[start] = 1
    while (stack.length) {
      const k = stack.pop()!
      const x = k % cols
      const y = Math.floor(k / cols)
      box.count++
      box.x0 = Math.min(box.x0, x)
      box.y0 = Math.min(box.y0, y)
      box.x1 = Math.max(box.x1, x)
      box.y1 = Math.max(box.y1, y)
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1]
      ]) {
        const nk = ny * cols + nx
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen[nk] || !changed[nk]) continue
        seen[nk] = 1
        stack.push(nk)
      }
    }
    if (!best || box.count > best.count) best = box
  }
  if (!best) return null
  const width = (best.x1 - best.x0 + 1) * BLOCK
  const height = (best.y1 - best.y0 + 1) * BLOCK
  const filled = best.count / ((best.x1 - best.x0 + 1) * (best.y1 - best.y0 + 1))
  if (width < o.minWidth || height < o.minHeight || filled < 0.45) return null
  return { x: best.x0 * BLOCK, y: best.y0 * BLOCK, width, height }
}
