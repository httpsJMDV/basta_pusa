import type { AnimDef, AnimName, PetConfig } from './types'

/**
 * Screen pixels per art pixel on a monitor with this scale factor, rounded so every art pixel
 * covers a whole number of real pixels. Keeps pixel art crisp at 125% or 150% Windows scaling.
 */
export function pixelScale(scale: number, scaleFactor: number): number {
  return Math.max(1, Math.round(scale * scaleFactor)) / scaleFactor
}

/** When a pet's sheet has no frames for an animation, use the next one in its list. */
const FALLBACKS: Record<AnimName, AnimName[]> = {
  sit: [],
  blink: ['sit'],
  walk: ['sit'],
  run: ['walk', 'sit'],
  watch: ['sit'],
  sleep: ['sit'],
  dangle: ['fall', 'sit'],
  fall: ['dangle', 'sit'],
  purr: ['sit'],
  crouch: ['sit'],
  pounce: ['fall', 'walk', 'sit'],
  rub: ['purr', 'sit'],
  eat: ['sit'],
  sulk: ['sit'],
  yawn: ['blink', 'sit'],
  stretch: ['crouch', 'sit'],
  roll: ['sleep', 'sit'],
  dance: ['purr', 'sit'],
  hang: ['dangle', 'fall', 'sit'],
  climb: ['crouch', 'sit'],
  kick: ['roll', 'sit'],
  groom: ['blink', 'sit'],
  scratch: ['blink', 'sit'],
  knead: ['purr', 'sit'],
  loaf: ['sleep', 'sit']
}

/** How big the cat is drawn: screen pixels per art pixel (before Windows display scaling). */
export const SIZES = { small: 2, medium: 3, large: 4 } as const
export type CatSize = keyof typeof SIZES

export function resolveAnim(pet: PetConfig, name: AnimName): { name: AnimName; def: AnimDef } {
  for (const n of [name, ...FALLBACKS[name]]) {
    const def = pet.animations[n]
    if (def) return { name: n, def }
  }
  throw new Error(`Pet "${pet.id}" has no "sit" animation`)
}

export function anchorOf(pet: PetConfig, name: AnimName): [number, number] {
  return resolveAnim(pet, name).def.anchor ?? pet.anchor
}

/** Top of the head in art pixels from the anchor (facing right). */
export function headOf(pet: PetConfig, name: AnimName): [number, number] {
  const { def } = resolveAnim(pet, name)
  return def.head ?? [0, -Math.round((def.frameHeight ?? pet.frameHeight) * 0.8)]
}

/** How far in front of its feet the cat's mouth is while eating, in art pixels. */
export function mouthReach(pet: PetConfig): number {
  return pet.animations.eat?.mouth?.[0] ?? Math.round(pet.frameWidth * 0.3)
}
