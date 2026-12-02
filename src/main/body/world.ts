import { GRAVITY } from '../../shared/motion'
import { intersect, openSpans } from '../../shared/rects'
import type { Point, Rect } from '../../shared/types'

export interface Screen {
  id: number
  bounds: Rect
  /** The screen minus the taskbar. The cat walks on its bottom edge, the top of the taskbar. */
  workArea: Rect
  /** Windows display scaling: 1 = 100%, 1.25 = 125%. */
  scaleFactor: number
}

/** An app window on the desktop, as the cat sees it. Rects are screen DIPs. */
export interface Win {
  id: number
  rect: Rect
  /** 0 is the window in front; higher numbers are further back. */
  z: number
  /** Tells a browser's tabs apart (a hash of the title, never the title itself). */
  tab: number
  browser: boolean
  /** A YouTube tab is in front in this window. */
  youtube: boolean
  /** Fills its whole monitor (maximized with the taskbar hidden, or full screen). */
  full?: boolean
  /** A game or other full-screen app: the cat never climbs into it or plays pranks on it. */
  busy?: boolean
  /** A slideshow filling the screen: JM is presenting. */
  presenting?: boolean
}

/**
 * Something the cat can stand on besides the floor: the top edge of a window ('top'), or a long
 * line seen inside one ('line'), like a panel border in VS Code or a row of videos.
 */
export interface Ledge {
  win: number
  kind: 'top' | 'line'
  x0: number
  x1: number
  y: number
  /** A line inside a browser belongs to the tab it was seen in. */
  tab?: number
}

/** Where the cat stands: its height, and where its middle can go without walking off. */
export interface Ground {
  y: number
  min: number
  max: number
  ledge: Ledge | null
}

/** Lines found inside windows, kept relative to their window so they move with it. */
interface SeenLine {
  win: number
  dx0: number
  dx1: number
  dy: number
  tab?: number
}

/** A vertical edge seen inside a window (a panel divider), for climbing. Screen coordinates. */
export interface Wall {
  win: number
  x: number
  y0: number
  y1: number
}

/** Room a window's top edge needs above it (below the top of the screen) to sit on. */
const HEADROOM = 76
/** The resize border and rounded corners at each end of a window's top edge. */
const EDGE_INSET = 10
/** How close the feet must be to a surface to be standing on it. */
const ON = 2.5

/** The monitors, windows and ledges the cat can live on. Kept free of Electron so it can be tested. */
export class World {
  private screens: Screen[] = []
  private primaryId = 0
  private wins: Win[] = []
  private lines: SeenLine[] = []
  private seenWalls: { win: number; dx: number; dy0: number; dy1: number }[] = []
  /** The playing (or paused) video, relative to its window, in the tab it was seen in. */
  private seenVideo: {
    win: number
    dx: number
    dy: number
    w: number
    h: number
    tab: number
  } | null = null

  setScreens(screens: Screen[], primaryId: number): void {
    if (screens.length === 0) throw new Error('No screens')
    this.screens = screens
    this.primaryId = screens.some((s) => s.id === primaryId) ? primaryId : screens[0].id
  }

  primary(): Screen {
    return this.screens.find((s) => s.id === this.primaryId) ?? this.screens[0]
  }

  /** The screen a point is on, or the nearest one when it is in a gap between screens. */
  screenAt(p: Point): Screen {
    let best = this.screens[0]
    let bestDist = Infinity
    for (const s of this.screens) {
      const d = distanceToRect(p, s.bounds)
      if (d === 0) return s
      if (d < bestDist) {
        best = s
        bestDist = d
      }
    }
    return best
  }

  /** True when a point is on some screen. */
  contains(p: Point): boolean {
    return this.screens.some((s) => distanceToRect(p, s.bounds) === 0)
  }

  floorY(s: Screen): number {
    return s.workArea.y + s.workArea.height
  }

  /** Where the cat's centre can go on a screen without part of it leaving. */
  walkRange(s: Screen, halfWidth: number): [number, number] {
    const min = s.workArea.x + halfWidth
    const max = s.workArea.x + s.workArea.width - halfWidth
    return min <= max
      ? [min, max]
      : [s.workArea.x + s.workArea.width / 2, s.workArea.x + s.workArea.width / 2]
  }

  // ---------- windows ----------

  /**
   * The windows now, front to back. Returns how each one that moved was moved, so a cat standing
   * on it can ride along.
   */
  setWindows(wins: Win[]): Map<number, Point> {
    const moved = new Map<number, Point>()
    const before = new Map(this.wins.map((w) => [w.id, w.rect]))
    for (const w of wins) {
      const old = before.get(w.id)
      if (old && (old.x !== w.rect.x || old.y !== w.rect.y))
        moved.set(w.id, { x: w.rect.x - old.x, y: w.rect.y - old.y })
    }
    this.wins = [...wins].sort((a, b) => a.z - b.z)
    const alive = new Set(this.wins.map((w) => w.id))
    this.lines = this.lines.filter((l) => alive.has(l.win))
    this.seenWalls = this.seenWalls.filter((w) => alive.has(w.win))
    if (this.seenVideo && !alive.has(this.seenVideo.win)) this.seenVideo = null
    return moved
  }

  windows(): readonly Win[] {
    return this.wins
  }

  win(id: number): Win | undefined {
    return this.wins.find((w) => w.id === id)
  }

  /** The window in front at a point, if any. */
  windowAt(p: Point): Win | undefined {
    return this.wins.find((w) => inside(p, w.rect))
  }

  /**
   * Lines just seen inside windows on the part of the desktop in `seen` (screen coordinates).
   * They replace the old lines there that could be seen too. Old lines that could not (under
   * a window in front, in a tab not showing, on another monitor) are kept for when they show.
   */
  setLines(found: Ledge[], seen: Rect): void {
    const open = this.openLedges(0)
    const kept = this.lines.filter((l) => {
      const w = this.win(l.win)
      if (!w) return false
      if (l.tab !== undefined && l.tab !== w.tab) return true // another tab
      const x0 = w.rect.x + l.dx0
      const x1 = w.rect.x + l.dx1
      const y = w.rect.y + l.dy
      if (!intersect({ x: x0, y: y - 1, width: x1 - x0, height: 2 }, seen)) return true
      const shown = open
        .filter((o) => o.win === l.win && o.kind === 'line' && Math.abs(o.y - y) < 0.5)
        .reduce((sum, o) => sum + Math.max(0, Math.min(o.x1, x1) - Math.max(o.x0, x0)), 0)
      return shown < 0.6 * (x1 - x0) // mostly hidden: it could not be seen, so keep it
    })
    const fresh: SeenLine[] = []
    for (const l of found) {
      const w = this.win(l.win)
      if (!w) continue
      fresh.push({
        win: l.win,
        dx0: l.x0 - w.rect.x,
        dx1: l.x1 - w.rect.x,
        dy: l.y - w.rect.y,
        tab: l.tab
      })
    }
    const merged = [
      ...kept.filter(
        (k) =>
          !fresh.some(
            (f) => f.win === k.win && Math.abs(f.dy - k.dy) <= 3 && f.dx0 < k.dx1 && k.dx0 < f.dx1
          )
      ),
      ...fresh
    ]
    this.lines = merged.slice(-300)
  }

  /**
   * Every surface whole: window tops with room above them, and the lines seen inside windows
   * (only in the tab they were seen in). Parts may be hidden behind other windows.
   */
  ledges(minLength = 0): Ledge[] {
    const out: Ledge[] = []
    for (const w of this.wins) {
      if (w.busy) continue
      const top = w.rect.y
      const s = this.screenAt({ x: w.rect.x + w.rect.width / 2, y: top })
      if (top - HEADROOM < s.workArea.y || top >= this.floorY(s) - 4) continue
      out.push({
        win: w.id,
        kind: 'top',
        x0: w.rect.x + EDGE_INSET,
        x1: w.rect.x + w.rect.width - EDGE_INSET,
        y: top
      })
    }
    for (const l of this.lines) {
      const w = this.win(l.win)
      if (!w || w.busy || (l.tab !== undefined && l.tab !== w.tab)) continue
      out.push({
        win: l.win,
        kind: 'line',
        x0: w.rect.x + l.dx0,
        x1: w.rect.x + l.dx1,
        y: w.rect.y + l.dy,
        tab: l.tab
      })
    }
    // The bottom edge of a video is somewhere to sit (to reach its middle and pat it).
    const v = this.video()
    if (v)
      out.push({
        win: v.win,
        kind: 'line',
        x0: v.rect.x,
        x1: v.rect.x + v.rect.width,
        y: v.rect.y + v.rect.height
      })
    return out.filter((l) => l.x1 - l.x0 >= minLength)
  }

  /** Walls just seen (they replace the ones before), kept relative to their windows. */
  setWalls(found: Wall[]): void {
    this.seenWalls = []
    for (const w of found) {
      const win = this.win(w.win)
      if (win && !win.busy)
        this.seenWalls.push({
          win: w.win,
          dx: w.x - win.rect.x,
          dy0: w.y0 - win.rect.y,
          dy1: w.y1 - win.rect.y
        })
    }
  }

  /** The video seen playing in a window (null: forget it). */
  setVideo(v: { win: number; rect: Rect } | null): void {
    const w = v && this.win(v.win)
    this.seenVideo = w
      ? {
          win: w.id,
          dx: v.rect.x - w.rect.x,
          dy: v.rect.y - w.rect.y,
          w: v.rect.width,
          h: v.rect.height,
          tab: w.tab
        }
      : null
  }

  /** Where the video is now, if it is in that window and its tab is showing. */
  video(win?: number): { win: number; rect: Rect } | null {
    const v = this.seenVideo
    const w = v && this.win(v.win)
    if (!v || !w || w.busy || w.tab !== v.tab || (win !== undefined && win !== v.win)) return null
    return { win: v.win, rect: { x: w.rect.x + v.dx, y: w.rect.y + v.dy, width: v.w, height: v.h } }
  }

  /** Walls to climb, where their windows are now. */
  walls(): Wall[] {
    const out: Wall[] = []
    for (const w of this.seenWalls) {
      const win = this.win(w.win)
      if (win)
        out.push({
          win: w.win,
          x: win.rect.x + w.dx,
          y0: win.rect.y + w.dy0,
          y1: win.rect.y + w.dy1
        })
    }
    return out
  }

  /** The parts of ledges that can be seen: not covered (just above or below) by a window in front. */
  openLedges(minLength: number): Ledge[] {
    const out: Ledge[] = []
    for (const l of this.ledges(minLength)) {
      const z = this.win(l.win)?.z ?? 0
      const covered: [number, number][] = []
      for (const w of this.wins) {
        if (w.z >= z) break
        const r = w.rect
        const rows = l.y - 3 >= r.y && l.y - 3 < r.y + r.height
        const below = l.y + 3 >= r.y && l.y + 3 < r.y + r.height
        if (rows || below) covered.push([r.x, r.x + r.width])
      }
      for (const [a, b] of openSpans(l.x0, l.x1, covered))
        if (b - a >= minLength) out.push({ ...l, x0: a, x1: b })
    }
    return out
  }

  /** What the cat at `p` is standing on, or null when it is in the air. */
  groundAt(p: Point, half: number): Ground | null {
    const s = this.screenAt(p)
    const floor = this.floorY(s)
    if (Math.abs(p.y - floor) <= ON) {
      const [min, max] = this.walkRange(s, half)
      return { y: floor, min, max, ledge: null }
    }
    const l = this.ledges().find((l) => Math.abs(l.y - p.y) <= ON && p.x >= l.x0 && p.x <= l.x1)
    return l ? ledgeGround(l, half) : null
  }

  /** The floor of a screen as ground. */
  floorGround(s: Screen, half: number): Ground {
    const [min, max] = this.walkRange(s, half)
    return { y: this.floorY(s), min, max, ledge: null }
  }

  /**
   * Where a jump or fall from `from` with speed (vx, vy) comes down: the first open ledge its
   * path crosses on the way down, or the floor.
   */
  landing(
    from: Point,
    vx: number,
    vy: number,
    minX: number,
    maxX: number,
    half: number
  ): { y: number; ledge: Ledge | null } {
    const floor = this.floorY(this.screenAt(from))
    const ledges = this.openLedges(half * 1.2).filter((l) => l.y < floor - ON)
    const dt = 1 / 240
    let prevY = from.y
    for (let t = dt; t < 6; t += dt) {
      const x = Math.min(Math.max(from.x + vx * t, minX), maxX)
      const y = from.y + vy * t + 0.5 * GRAVITY * t * t
      if (y >= floor) break
      if (vy + GRAVITY * t > 0) {
        const hit = ledges.find((l) => prevY < l.y && y >= l.y && x >= l.x0 && x <= l.x1)
        if (hit) return { y: hit.y, ledge: hit }
      }
      prevY = y
    }
    return { y: floor, ledge: null }
  }

  /** Windows in front of the one a ledge belongs to: they hide the cat where they overlap it. */
  coverFor(ledge: Ledge | null, area: Rect): Rect[] {
    if (!ledge) return []
    const z = this.win(ledge.win)?.z ?? 0
    const out: Rect[] = []
    for (const w of this.wins) {
      if (w.z >= z) break
      const part = intersect(w.rect, area)
      if (part) out.push(part)
    }
    return out
  }
}

export function ledgeGround(l: Ledge, half: number): Ground {
  const min = l.x0 + half * 0.3
  const max = l.x1 - half * 0.3
  return min <= max
    ? { y: l.y, min, max, ledge: l }
    : { y: l.y, min: (l.x0 + l.x1) / 2, max: (l.x0 + l.x1) / 2, ledge: l }
}

export function sameLedge(a: Ledge | null, b: Ledge | null): boolean {
  if (!a || !b) return a === b
  return a.win === b.win && a.kind === b.kind && Math.abs(a.y - b.y) <= ON
}

function inside(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height
}

function distanceToRect(p: Point, r: Rect): number {
  const dx = p.x < r.x ? r.x - p.x : p.x >= r.x + r.width ? p.x - (r.x + r.width - 1) : 0
  const dy = p.y < r.y ? r.y - p.y : p.y >= r.y + r.height ? p.y - (r.y + r.height - 1) : 0
  return Math.hypot(dx, dy)
}
