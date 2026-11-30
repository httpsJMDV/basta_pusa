// Types shared by the main process (the cat's body) and the overlay windows (what you see).

export type AnimName =
  | 'sit'
  | 'blink'
  | 'watch' // sitting, eyes on the cursor
  | 'walk'
  | 'run'
  | 'sleep'
  | 'dangle'
  | 'fall'
  | 'purr' // happy eyes, hearts
  | 'crouch' // wiggling before a pounce
  | 'pounce'
  | 'rub' // leaning on the cursor
  | 'eat'
  | 'sulk' // back turned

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
  /**
   * Top of the head, in art pixels from the anchor, as drawn facing right. Hearts, z's and
   * bubbles start here.
   */
  head?: [number, number]
  /** Eating only: where the mouth is, so the cat stands with it over the bowl. */
  mouth?: [number, number]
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

/** Things the cat uses that are drawn next to it. */
export interface Bowl {
  x: number
  y: number
  full: boolean
}

export interface CatState {
  anim: AnimName
  /** 1 = facing right, -1 = facing left. */
  facing: 1 | -1
  motion: Motion
  hidden: boolean
  /** Shows a bubble above its head asking for something. */
  need: 'food' | null
  bowl: Bowl | null
  /** Laser play: a red dot is drawn at the cursor and the cat chases it. */
  laser: boolean
  /** Goes up by one on every change. */
  seq: number
}

/** 0 to 100 each. Hunger goes up as it gets hungry. */
export interface Stats {
  hunger: number
  energy: number
  affection: number
}

export type Mood = 'happy' | 'clingy' | 'playful' | 'sleepy' | 'hungry' | 'sulky' | 'content'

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
  /** The cursor moved this many pixels across the cat without clicking: petting. */
  stroke(distance: number): void
  showMenu(): void
}
