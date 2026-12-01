import { Container, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js'
import { BOWL_CELL, ITEM_KINDS, foodCell, type ItemKind } from '../../shared/items'
import { positionAt } from '../../shared/motion'
import type { Bowl, ItemView, PetBundle, Point } from '../../shared/types'

// Toys, snacks and the food bowl, drawn from the pet's items.png (pixel art, like the cat).

export interface ThingTextures {
  things: Record<ItemKind, Texture>
  /** Empty, then one per food (see foodCell). */
  bowls: Texture[]
}

export async function loadThings(bundle: PetBundle): Promise<ThingTextures | null> {
  const file = bundle.config.items
  const bytes = file ? bundle.sheets[file] : undefined
  if (!bytes) return null
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  const source = new ImageSource({ resource: bitmap, scaleMode: 'nearest' })
  const cut = (x: number, y: number, w: number, h: number): Texture =>
    new Texture({ source, frame: new Rectangle(x, y, w, h) })
  const things = Object.fromEntries(
    ITEM_KINDS.map((k, i) => [k, cut(i * 16, 0, 16, 16)])
  ) as Record<ItemKind, Texture>
  const bowls = Array.from({ length: 7 }, (_, i) =>
    cut(i * BOWL_CELL.w, 16, BOWL_CELL.w, BOWL_CELL.h)
  )
  return { things, bowls }
}

/** Things that tumble as they fall (a yarn ball rolls instead). */
const TUMBLES: ItemKind[] = ['coffee', 'sock', 'mouse', 'fish']

export class ThingsView {
  private readonly sprites = new Map<number, Sprite>()
  private readonly bowl: Sprite

  constructor(
    private readonly tex: ThingTextures,
    /** Behind the cat: things lying about, and the bowl. */
    private readonly back: Container,
    /** In front of the cat: what is in its mouth. */
    private readonly front: Container
  ) {
    this.bowl = new Sprite(tex.bowls[0])
    this.bowl.anchor.set(0.5, 1)
    this.bowl.visible = false
    back.addChildAt(this.bowl, 0)
  }

  /**
   * `mouth` is where the cat's mouth is on this overlay (and which way it faces), for a carried
   * thing; null when the cat is not drawn here.
   */
  update(
    items: ItemView[],
    bowl: Bowl | null,
    origin: Point,
    scale: number,
    now: number,
    cursor: Point,
    mouth: { x: number; y: number; flip: number } | null
  ): void {
    this.bowl.visible = bowl !== null
    if (bowl) {
      this.bowl.texture = this.tex.bowls[bowl.full ? foodCell(bowl.food) : 0]
      this.bowl.scale.set(scale)
      this.bowl.position.set(bowl.x - origin.x, bowl.y - origin.y)
    }

    const seen = new Set<number>()
    for (const it of items) {
      seen.add(it.id)
      let s = this.sprites.get(it.id)
      if (!s) {
        s = new Sprite(this.tex.things[it.kind])
        this.sprites.set(it.id, s)
      }
      s.texture = this.tex.things[it.kind]
      const layer = it.carried ? this.front : this.back
      if (s.parent !== layer) layer.addChild(s)
      if (it.carried) {
        s.visible = mouth !== null
        if (!mouth) continue
        s.anchor.set(0.5, 0.55)
        s.scale.set(scale * 0.8 * mouth.flip, scale * 0.8)
        s.rotation = 0
        s.position.set(mouth.x, mouth.y)
        continue
      }
      s.visible = true
      s.anchor.set(0.5, 1)
      s.scale.set(scale)
      const p = positionAt(it.motion, now, cursor)
      s.position.set(p.x - origin.x, p.y - origin.y)
      // Tumbling (or rolling) through the air; still once it lands.
      const m = it.motion
      if (m.kind === 'fall' && now < m.t0 + 4000 && p.y < m.floorY - 0.5) {
        s.anchor.set(0.5, 0.5)
        s.y -= 8 * scale
        const spin = TUMBLES.includes(it.kind) ? 9 : 6
        s.rotation = ((now - m.t0) / 1000) * spin * (m.vx < 0 ? -1 : 1)
      } else s.rotation = 0
    }
    for (const [id, s] of this.sprites)
      if (!seen.has(id)) {
        s.destroy()
        this.sprites.delete(id)
      }
  }

  destroy(): void {
    for (const s of this.sprites.values()) s.destroy()
    this.sprites.clear()
    this.bowl.destroy()
  }
}
