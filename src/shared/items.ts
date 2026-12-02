// Things in the cat's world: toys and snacks JM drops in, and the food that goes in its bowl.
// Each has a 16x16 picture in pets/<pet>/items.png, in this order (one row).

export const ITEM_KINDS = ['fish', 'coffee', 'yarn', 'mouse', 'sock', 'spilled', 'treat'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

/** What JM can give it (a spilled mug only happens; treats come from "Treat"). */
export const GIVABLE: { kind: Exclude<ItemKind, 'spilled' | 'treat'>; label: string }[] = [
  { kind: 'fish', label: 'A fish' },
  { kind: 'coffee', label: 'A mug of coffee' },
  { kind: 'yarn', label: 'A ball of yarn' },
  { kind: 'mouse', label: 'A toy mouse' },
  { kind: 'sock', label: 'A sock' }
]

/** What it does with each: eat it, play with it (bat it about), or carry it off. */
export const ITEM_USE: Record<ItemKind, 'eat' | 'play' | 'carry' | 'push' | 'none'> = {
  fish: 'eat',
  coffee: 'push', // a cat and a mug on a ledge: it goes over the edge
  yarn: 'play',
  mouse: 'play',
  sock: 'carry',
  spilled: 'none',
  treat: 'eat'
}

export const FOODS = ['kibble', 'fish', 'tuna', 'chicken', 'shrimp', 'milk'] as const
export type Food = (typeof FOODS)[number]

export const FOOD_LABELS: Record<Food, string> = {
  kibble: 'Kibble',
  fish: 'Fish',
  tuna: 'Tuna',
  chicken: 'Chicken',
  shrimp: 'Shrimp',
  milk: 'Milk'
}

/** How much each fills it up (hunger it takes away, of 100). */
export const FOOD_FILLS: Record<Food, number> = {
  kibble: 55,
  fish: 65,
  tuna: 70,
  chicken: 70,
  shrimp: 45,
  milk: 30
}

/** Where the bowl and foods sit in items.png: row 1, 20x12 each, bowl first. */
export const BOWL_CELL = { w: 20, h: 12, row: 1 }
/** The bowl of water, after the foods. */
export const WATER_CELL = 7

export function foodCell(food: Food | null): number {
  return food === null ? 0 : FOODS.indexOf(food) + 1
}
