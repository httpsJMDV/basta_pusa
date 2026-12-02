import { Container, Graphics, Text } from 'pixi.js'
import type { Bowl, Point } from '../../shared/types'

// Little pixel-art extras drawn around the cat, in the same chunky pixels as the cat itself.

const INK = 0x2b2236
const CREAM = 0xfbf0e1

const Z = ['zzzz', '..z.', '.z..', 'zzzz']
const HEART = ['.hh.hh.', 'hhhhhhh', 'hhhhhhh', '.hhhhh.', '..hhh..', '...h...']
const BUBBLE = [
  '..kkkkkkkkkkk..',
  '.kwwwwwwwwwwwk.',
  'kwwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwwk',
  'kwwwwwwwwwwwwwk',
  '.kwwwwwwwwwwwk.',
  '..kkkkkwkkkkk..',
  '......kwk......',
  '.......k.......'
]
const FISH = ['..ffff..f', '.ffffffff', 'fkffffff.', '.ffffffff', '..ffff..f']
/** "Take a break": a glass of water. */
const GLASS = ['.kkkkkkk.', '.kaaAaak.', '.kaAaaak.', '.kaaaaak.', '..kkkkk..']
/** "Go to bed": a crescent moon and a little star. */
const MOON = ['...mmm..s', '..mm.....', '..mm...s.', '..mm.....', '...mmm...']
const ICONS = { food: FISH, break: GLASS, sleep: MOON }
const BOWL_FULL = ['...cccccc...', '.kcccccccck.', 'kbllbbbbbbbk', '.kbbbbbbbbk.', '..kkkkkkkk..']
const BOWL_EMPTY = ['............', '.kddddddddk.', 'kbllbbbbbbbk', '.kbbbbbbbbk.', '..kkkkkkkk..']
const COLORS: Record<string, number> = {
  k: INK,
  w: CREAM,
  z: INK,
  h: 0xff5d7a,
  f: 0x6fa8dc,
  c: 0x9b5f3a,
  d: 0x3d4f7a,
  b: 0x5b8bd0,
  l: 0x9cc0ee,
  a: 0x6fbff0,
  A: 0xd8f1ff,
  m: 0xf5c842,
  s: 0xf5c842
}

/**
 * A letter grid as pixels `px` wide. With `rim`, a light edge goes round it so it reads on
 * dark wallpapers too. The pivot is the bottom centre.
 */
export function drawPixels(
  grid: string[],
  px: number,
  rim = false,
  colors: Record<string, number> = {}
): Graphics {
  const g = new Graphics()
  const on = (x: number, y: number): boolean => (grid[y]?.[x] ?? '.') !== '.'
  const h = grid.length
  const w = grid[0].length
  if (rim) {
    for (let y = -1; y <= h; y++)
      for (let x = -1; x <= w; x++) {
        if (on(x, y)) continue
        let near = false
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) near ||= on(x + dx, y + dy)
        if (near) g.rect(x * px, y * px, px, px).fill({ color: CREAM, alpha: 0.85 })
      }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ch = grid[y][x]
      if (ch !== '.') g.rect(x * px, y * px, px, px).fill(colors[ch] ?? COLORS[ch] ?? INK)
    }
  g.pivot.set((w * px) / 2, h * px)
  return g
}

function overlay(base: string[], top: string[], ox: number, oy: number): string[] {
  return base.map((row, y) =>
    [...row]
      .map((ch, x) => ((top[y - oy]?.[x - ox] ?? '.') !== '.' ? top[y - oy][x - ox] : ch))
      .join('')
  )
}

interface Particle {
  g: Graphics
  born: number
  x: number
  y: number
  sway: number
}

interface ParticleStyle {
  grid: string[]
  everyMs: number
  lifeMs: number
  rise: number
  drift: number
  /** Art pixel size relative to the cat's. */
  size: number
}

/** Small things that float up and fade: z's while asleep, hearts while purring. */
export class Particles {
  private parts: Particle[] = []
  private nextAt = 0

  constructor(
    private readonly layer: Container,
    private readonly style: ParticleStyle
  ) {}

  /** Call every frame while it should be emitting; it spaces them out itself. */
  emitFrom(x: number, y: number, scale: number, t: number): void {
    if (t < this.nextAt) return
    this.nextAt = t + this.style.everyMs * (0.8 + Math.random() * 0.4)
    const g = drawPixels(this.style.grid, Math.max(2, Math.round(scale * this.style.size)), true)
    const jitter = (Math.random() - 0.5) * scale * 4
    g.position.set(x + jitter, y)
    this.layer.addChild(g)
    this.parts.push({ g, born: t, x: x + jitter, y, sway: Math.random() * Math.PI * 2 })
  }

  update(t: number): void {
    this.parts = this.parts.filter((p) => {
      const age = (t - p.born) / this.style.lifeMs
      if (age >= 1) {
        p.g.destroy()
        return false
      }
      const s = this.style
      p.g.position.set(p.x + Math.sin(p.sway + age * 5) * 5 + age * s.drift, p.y - age * s.rise)
      p.g.scale.set(0.7 + age * 0.5)
      p.g.alpha = age < 0.6 ? 1 : 1 - (age - 0.6) / 0.4
      return true
    })
  }

  get active(): boolean {
    return this.parts.length > 0
  }

  clear(): void {
    for (const p of this.parts) p.g.destroy()
    this.parts = []
    this.nextAt = 0
  }
}

export const zzzStyle: ParticleStyle = {
  grid: Z,
  everyMs: 1300,
  lifeMs: 2600,
  rise: 46,
  drift: 14,
  size: 0.8
}

export const heartStyle: ParticleStyle = {
  grid: HEART,
  everyMs: 450,
  lifeMs: 1400,
  rise: 54,
  drift: 0,
  size: 0.6
}

/** A speech bubble with a fish: "feed me". Pops up for a few seconds now and then. */
export class FoodBubble {
  private g: Graphics | null = null
  private px = 0
  private icon: keyof typeof ICONS = 'food'

  constructor(private readonly layer: Container) {}

  update(
    show: boolean,
    x: number,
    y: number,
    scale: number,
    t: number,
    icon: keyof typeof ICONS = 'food'
  ): void {
    const cycle = t % 9000
    const visible = show && cycle < 3500
    const px = Math.max(2, Math.round(scale * 0.8))
    if (visible && (!this.g || this.px !== px || this.icon !== icon)) {
      this.g?.destroy()
      this.g = drawPixels(overlay(BUBBLE, ICONS[icon], 3, 2), px)
      this.px = px
      this.icon = icon
      this.layer.addChild(this.g)
    }
    if (!this.g) return
    this.g.visible = visible
    if (!visible) return
    const pop = Math.min(1, cycle / 180) // grows in quickly
    this.g.scale.set(pop)
    this.g.position.set(x, y + Math.sin(t / 300) * 2)
  }

  get active(): boolean {
    return this.g?.visible ?? false
  }

  destroy(): void {
    this.g?.destroy()
    this.g = null
  }
}

/** The food bowl on the floor. */
export class BowlView {
  private g: Graphics | null = null
  private key = ''

  constructor(private readonly layer: Container) {}

  update(bowl: Bowl | null, origin: Point, scale: number): void {
    const key = bowl ? `${bowl.full}:${scale}` : ''
    if (key !== this.key) {
      this.g?.destroy()
      this.g = null
      this.key = key
      if (bowl) {
        this.g = drawPixels(bowl.full ? BOWL_FULL : BOWL_EMPTY, scale)
        this.layer.addChildAt(this.g, 0)
      }
    }
    if (bowl && this.g) this.g.position.set(bowl.x - origin.x, bowl.y - origin.y)
  }

  destroy(): void {
    this.g?.destroy()
    this.g = null
  }
}

/** The red laser dot, drawn just off the cursor tip during laser play. */
export class LaserDot {
  private readonly trail = new Graphics()
  private readonly dot = new Graphics()
  private points: { x: number; y: number; t: number }[] = []

  constructor(layer: Container) {
    // The dot: a wide soft glow, a tighter one, a hot core and a white-hot centre.
    this.dot.circle(0, 0, 16).fill({ color: 0xff1f3d, alpha: 0.1 })
    this.dot.circle(0, 0, 10).fill({ color: 0xff1f3d, alpha: 0.22 })
    this.dot.circle(0, 0, 5.5).fill({ color: 0xff2443 })
    this.dot.circle(0, 0, 3).fill({ color: 0xff8a9a })
    this.dot.circle(0, 0, 1.4).fill({ color: 0xffffff })
    this.dot.visible = false
    this.trail.visible = false
    layer.addChild(this.trail, this.dot)
  }

  update(on: boolean, p: Point): void {
    this.dot.visible = on
    this.trail.visible = on
    if (!on) {
      this.points = []
      return
    }
    const now = performance.now()
    const at = { x: p.x + 6, y: p.y + 10, t: now }
    this.dot.position.set(at.x, at.y)
    // A slow pulse, like a real laser pointer's shimmer.
    this.dot.scale.set(1 + Math.sin(now / 90) * 0.06)
    // The trail: where it was in the last fifth of a second, fading out.
    const last = this.points[this.points.length - 1]
    if (!last || Math.hypot(last.x - at.x, last.y - at.y) > 1) this.points.push(at)
    this.points = this.points.filter((q) => now - q.t < 200)
    this.trail.clear()
    this.points.forEach((q) => {
      const k = 1 - (now - q.t) / 200
      this.trail.circle(q.x, q.y, 1.5 + 3.5 * k).fill({ color: 0xff1f3d, alpha: 0.35 * k })
    })
  }

  destroy(): void {
    this.trail.destroy()
    this.dot.destroy()
  }
}

/** What the cat says: cat sounds in a small speech bubble with a tail, popping in. */
export class SpeechBubble {
  private box: Container | null = null
  private text = ''
  private shownAt = 0

  constructor(private readonly layer: Container) {}

  update(text: string | null, x: number, y: number, t: number): void {
    if (!text) {
      if (this.box) this.box.visible = false
      this.text = ''
      return
    }
    if (text !== this.text || !this.box) {
      this.box?.destroy({ children: true })
      this.box = build(text)
      this.layer.addChild(this.box)
      this.text = text
      this.shownAt = t
    }
    const pop = Math.min(1, (t - this.shownAt) / 160)
    this.box.visible = true
    this.box.scale.set(0.5 + 0.5 * easeOut(pop))
    this.box.position.set(Math.round(x), Math.round(y + Math.sin(t / 420) * 1.5))
  }

  get active(): boolean {
    return this.box?.visible ?? false
  }

  destroy(): void {
    this.box?.destroy({ children: true })
    this.box = null
  }
}

function easeOut(v: number): number {
  return 1 - (1 - v) * (1 - v)
}

function build(text: string): Container {
  const label = new Text({
    text,
    style: { fontFamily: 'Segoe UI, sans-serif', fontSize: 14, fontWeight: '700', fill: INK }
  })
  label.resolution = Math.max(2, window.devicePixelRatio)
  const padX = 9
  const padY = 4
  const w = Math.ceil(label.width) + padX * 2
  const h = Math.ceil(label.height) + padY * 2
  const tail = 6
  const g = new Graphics()
  // Outline drawn as a slightly bigger shape behind, so corners stay crisp like the pixel art.
  g.roundRect(-2, -2, w + 4, h + 4, 7).fill(INK)
  g.poly([w / 2 - tail - 1, h, w / 2 + tail + 1, h, w / 2, h + tail + 3]).fill(INK)
  g.roundRect(0, 0, w, h, 5).fill(CREAM)
  g.poly([w / 2 - tail + 1, h - 1, w / 2 + tail - 1, h - 1, w / 2, h + tail]).fill(CREAM)
  label.position.set(padX, padY)
  const box = new Container()
  box.addChild(g, label)
  box.pivot.set(w / 2, h + tail + 3) // the tail's tip sits on the cat's head
  return box
}

// A round cushion bed. The back sits behind the cat and the front rim in front of it, so the
// sleeping cat looks tucked in.
const BED_BACK = [
  '..........kkkkkkkkkk..........',
  '......kkkkrrrrrrrrrrkkkk......',
  '...kkkrrrrllllllllllrrrrkkk...',
  '.kkrrrllllllllllllllllllrrrkk.',
  'krrrllllllllllllllllllllllrrrk'
]
const BED_FRONT = [
  'krrrrrrrrrrrrrrrrrrrrrrrrrrrrk',
  '.krrhrrrrrrrrrrrrrrrrrrrrhrrk.',
  '..kkkkkkkkkkkkkkkkkkkkkkkkkk..'
]
const BED_COLORS: Record<string, number> = { r: 0x6d5a9e, l: 0xb9a8e0, h: 0xd9cff2 }

/** How far (in art pixels) the cat sinks into the bed: the front rim's height. */
export const BED_LIFT = BED_FRONT.length

/** The bed, out while the AI mind sleeps. */
export class BedView {
  private back: Graphics | null = null
  private front: Graphics | null = null
  private px = 0

  constructor(
    private readonly backLayer: Container,
    private readonly frontLayer: Container
  ) {}

  update(bed: Point | null, origin: Point, scale: number): void {
    if (!bed) return this.destroy()
    if (!this.back || this.px !== scale) {
      this.destroy()
      this.px = scale
      this.back = drawPixels(BED_BACK, scale, false, BED_COLORS)
      this.front = drawPixels(BED_FRONT, scale, false, BED_COLORS)
      this.backLayer.addChildAt(this.back, 0)
      this.frontLayer.addChildAt(this.front, 0)
    }
    const x = bed.x - origin.x
    const y = bed.y - origin.y
    this.front!.position.set(x, y)
    this.back.position.set(x, y - BED_FRONT.length * scale)
  }

  destroy(): void {
    this.back?.destroy()
    this.front?.destroy()
    this.back = null
    this.front = null
  }
}
