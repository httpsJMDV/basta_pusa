import type { Point, Rect } from '../../shared/types'

export interface Screen {
  id: number
  bounds: Rect
  /** The screen minus the taskbar. The cat walks on its bottom edge, the top of the taskbar. */
  workArea: Rect
  /** Windows display scaling: 1 = 100%, 1.25 = 125%. */
  scaleFactor: number
}

/** The monitors the cat can live on. Kept free of Electron so it can be tested. */
export class World {
  private screens: Screen[] = []
  private primaryId = 0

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
}

function distanceToRect(p: Point, r: Rect): number {
  const dx = p.x < r.x ? r.x - p.x : p.x >= r.x + r.width ? p.x - (r.x + r.width - 1) : 0
  const dy = p.y < r.y ? r.y - p.y : p.y >= r.y + r.height ? p.y - (r.y + r.height - 1) : 0
  return Math.hypot(dx, dy)
}
