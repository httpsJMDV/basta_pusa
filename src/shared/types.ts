// Types shared by the main process (the cat's body) and the overlay windows (what you see).

export type AnimName = 'sit' | 'blink' | 'walk' | 'run' | 'sleep' | 'dangle' | 'fall'

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** One animation in a pet's sheet: frames sit side by side in one row. */
export interface AnimDef {
  /** Image file in the pet folder; defaults to the pet's `sheet`. */
  sheet?: string
  row: number
  /** First column in the row (default 0). */
  start?: number
  frames: number
  fps: number
  /** Default true. */
  loop?: boolean
  /** Point of the frame that sits on the cat's position, 0..1. Defaults to the pet's anchor. */
  anchor?: [number, number]
  /** Only when this sheet uses a different frame size from the pet's. */
  frameWidth?: number
  frameHeight?: number
}

/** pets/<id>/config.json */
export interface PetConfig {
  id: string
  species: string
  /** Placeholder until the first-run setup names the pet. */
  name: string
  frameWidth: number
  frameHeight: number
  /** How many screen pixels one art pixel takes. */
  scale: number
  /** Which way the art faces. */
  facing: 'right' | 'left'
  /** Default anchor: bottom centre, where the feet are. */
  anchor: [number, number]
  /** Screen pixels per second. */
  speed: { walk: number; run: number }
  /** A line about who this pet is, for the AI later. */
  personality: string
  sheet: string
  animations: Partial<Record<AnimName, AnimDef>>
}

/** What the overlays get when they load a pet: its config and the bytes of each sheet. */
export interface PetBundle {
  config: PetConfig
  sheets: Record<string, Uint8Array>
}

/**
 * Where the cat is, as a path over time, so the overlays can animate it smoothly without a
 * message every frame. Positions are screen coordinates (DIPs). The point is the cat's feet,
 * except while held, when it is the scruff under the cursor. Times are Date.now() milliseconds.
 */
export type Motion =
  | { kind: 'still'; x: number; y: number }
  | { kind: 'line'; x: number; y: number; vx: number; t0: number; t1: number }
  | {
      kind: 'fall'
      x: number
      y: number
      vx: number
      vy: number
      t0: number
      floorY: number
      minX: number
      maxX: number
    }
  | { kind: 'held' }

export interface CatState {
  anim: AnimName
  /** 1 = facing right, -1 = facing left. */
  facing: 1 | -1
  motion: Motion
  hidden: boolean
  /** Goes up by one on every change. */
  seq: number
}

/** What the preload script exposes to the overlay as `window.pusa`. */
export interface PusaApi {
  /** This overlay's screen area. */
  bounds(): Promise<Rect>
  loadPet(): Promise<PetBundle>
  catState(): Promise<CatState>
  onCatState(cb: (state: CatState) => void): () => void
  onCursor(cb: (p: Point) => void): () => void
  /** True while the cursor is over the cat, so this window takes the mouse instead of passing it through. */
  setInteractive(on: boolean): void
  grab(): void
  release(): void
  click(): void
  showMenu(): void
}
