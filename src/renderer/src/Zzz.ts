import { Container, Graphics } from 'pixi.js'

// A pixel "z": dark letter with a light rim so it shows on dark and light wallpapers.
const LETTER = ['zzzz', '..z.', '.z..', 'zzzz']
const INK = 0x2b2236
const RIM = 0xfbf0e1
const LIFE_MS = 2600
const EVERY_MS = 1300

interface Particle {
  g: Graphics
  born: number
  x: number
  y: number
  sway: number
}

/** The little z's that float up while the cat sleeps. */
export class Zzz {
  private parts: Particle[] = []
  private nextAt = 0

  constructor(private readonly layer: Container) {}

  /** Call every frame while asleep; it spaces the z's out itself. */
  emitFrom(x: number, y: number, scale: number, t: number): void {
    if (t < this.nextAt) return
    this.nextAt = t + EVERY_MS
    const g = drawLetter(Math.max(2, Math.round(scale * 0.8)))
    g.position.set(x, y)
    this.layer.addChild(g)
    this.parts.push({ g, born: t, x, y, sway: Math.random() * Math.PI * 2 })
  }

  update(t: number): void {
    this.parts = this.parts.filter((p) => {
      const age = (t - p.born) / LIFE_MS
      if (age >= 1) {
        p.g.destroy()
        return false
      }
      p.g.position.set(p.x + Math.sin(p.sway + age * 5) * 6 + age * 14, p.y - age * 46)
      p.g.scale.set(0.7 + age * 0.5)
      p.g.alpha = age < 0.6 ? 1 : 1 - (age - 0.6) / 0.4
      return true
    })
  }

  clear(): void {
    for (const p of this.parts) p.g.destroy()
    this.parts = []
    this.nextAt = 0
  }

  destroy(): void {
    this.clear()
  }
}

function drawLetter(px: number): Graphics {
  const g = new Graphics()
  const on = (x: number, y: number): boolean => LETTER[y]?.[x] === 'z'
  const h = LETTER.length
  const w = LETTER[0].length
  for (let y = -1; y <= h; y++)
    for (let x = -1; x <= w; x++) {
      if (on(x, y)) continue
      let near = false
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near ||= on(x + dx, y + dy)
      if (near) g.rect(x * px, y * px, px, px).fill({ color: RIM, alpha: 0.85 })
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (on(x, y)) g.rect(x * px, y * px, px, px).fill(INK)
  g.pivot.set((w * px) / 2, (h * px) / 2)
  return g
}
