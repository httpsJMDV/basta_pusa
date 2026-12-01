// What JM said about the cat in setup (traits, likes, dislikes) turned into how it behaves: each
// is a nudge (a multiplier, 1 = an average cat) on the odds of what it chooses to do.

export interface Temper {
  /** Going for walks, jumping up onto things, climbing. */
  explore: number
  /** Toys, pouncing, zoomies. */
  play: number
  /** Naps. */
  sleep: number
  /** Following JM about. */
  follow: number
  /** Sulking with its back turned. */
  sulk: number
  /** Knocking windows down, pausing videos, pushing things off ledges. */
  mischief: number
  /** Going for food (and begging). */
  food: number
  /** Staying out of sight inside a window. */
  hide: number
  /** How much being petted pleases it. */
  pettable: number
  /** How much it minds being picked up. */
  carry: number
  /** Meowing on its own. */
  chatty: number
}

export const AVERAGE: Temper = {
  explore: 1,
  play: 1,
  sleep: 1,
  follow: 1,
  sulk: 1,
  mischief: 1,
  food: 1,
  hide: 1,
  pettable: 1,
  carry: 1,
  chatty: 1
}

const NUDGES: Record<string, Partial<Temper>> = {
  // traits
  clingy: { follow: 2.2, pettable: 1.3, hide: 0.7 },
  lazy: { sleep: 1.8, explore: 0.6, play: 0.7 },
  sassy: { sulk: 1.4, mischief: 1.3 },
  chaotic: { mischief: 1.8, play: 1.4, explore: 1.4 },
  shy: { explore: 0.8, follow: 0.6, hide: 1.8, chatty: 0.7 },
  dramatic: { chatty: 1.6, sulk: 1.3 },
  curious: { explore: 1.8, play: 1.1 },
  gentle: { mischief: 0.4, pettable: 1.2 },
  greedy: { food: 1.8 },
  brave: { explore: 1.3, hide: 0.7 },
  grumpy: { sulk: 1.6, follow: 0.7, pettable: 0.8 },
  silly: { play: 1.5, chatty: 1.2 },
  // likes
  treats: { food: 1.2 },
  naps: { sleep: 1.3 },
  boxes: { hide: 1.3 },
  sunbeams: { sleep: 1.1 },
  'chasing things': { play: 1.4 },
  'being petted': { pettable: 1.4 },
  'watching birds': { explore: 1.1 },
  'knocking things over': { mischief: 1.6 },
  'warm laptops': { follow: 1.2 },
  keyboards: { follow: 1.2 },
  // dislikes (prefixed, so "mornings" the like is not "mornings" the dislike)
  'no:being picked up': { carry: 2 },
  'no:being ignored': { follow: 1.2, sulk: 1.2 },
  'no:cold floors': { explore: 1.2 },
  'no:loud noises': { hide: 1.2 }
}

/** How a cat with these traits, likes and dislikes leans. Every value stays within 0.3-3. */
export function temperOf(p: { traits: string[]; likes: string[]; dislikes: string[] }): Temper {
  const t: Temper = { ...AVERAGE }
  const keys = [...p.traits, ...p.likes, ...p.dislikes.map((d) => `no:${d}`)]
  for (const k of keys)
    for (const [field, n] of Object.entries(NUDGES[k] ?? {}) as [keyof Temper, number][])
      t[field] *= n
  for (const field of Object.keys(t) as (keyof Temper)[])
    t[field] = Math.min(3, Math.max(0.3, t[field]))
  return t
}
