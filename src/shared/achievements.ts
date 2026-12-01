// Achievements the cat earns by itself, by what it does. Each one unlocks a skin.

/** What is counted. Most go up by one per event; sleepMinutes by minutes; foods by kinds tried. */
export type Counter =
  | 'petted'
  | 'talks'
  | 'sleepMinutes'
  | 'jumps'
  | 'meals'
  | 'hides'
  | 'climbs'
  | 'windows'
  | 'foods'
  | 'carried'
  | 'caught'
  | 'rides'
  | 'played'
  | 'pullups'
  | 'knocked'
  | 'dances'
  | 'videos'
  | 'spills'
  | 'gifts'
  | 'achievements'

export interface Achievement {
  id: string
  title: string
  /** What the cat has to do, in a few words. */
  how: string
  counter: Counter
  goal: number
  /** The skin it unlocks. */
  skin: string
  skinLabel: string
}

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'gentlecat',
    title: 'Gentlecat',
    how: 'Get petted 100 times',
    counter: 'petted',
    goal: 100,
    skin: 'tuxedo',
    skinLabel: 'Tuxedo'
  },
  {
    id: 'chatterbox',
    title: 'Chatterbox',
    how: 'Be talked to 30 times',
    counter: 'talks',
    goal: 30,
    skin: 'siamese',
    skinLabel: 'Siamese'
  },
  {
    id: 'night-owl',
    title: 'Night owl',
    how: 'Sleep 10 hours in all',
    counter: 'sleepMinutes',
    goal: 600,
    skin: 'gray',
    skinLabel: 'Gray tabby'
  },
  {
    id: 'explorer',
    title: 'Explorer',
    how: 'Jump up onto things 50 times',
    counter: 'jumps',
    goal: 50,
    skin: 'calico',
    skinLabel: 'Calico'
  },
  {
    id: 'royal-feast',
    title: 'Royal feast',
    how: 'Eat 40 meals',
    counter: 'meals',
    goal: 40,
    skin: 'royal',
    skinLabel: 'Crown'
  },
  {
    id: 'shadow',
    title: 'Shadow',
    how: 'Hide inside windows 25 times',
    counter: 'hides',
    goal: 25,
    skin: 'ninja',
    skinLabel: 'Ninja'
  },
  {
    id: 'sky-high',
    title: 'Sky high',
    how: 'Climb 15 walls',
    counter: 'climbs',
    goal: 15,
    skin: 'astronaut',
    skinLabel: 'Astronaut'
  },
  {
    id: 'captain-chaos',
    title: 'Captain chaos',
    how: 'Knock down 10 windows',
    counter: 'windows',
    goal: 10,
    skin: 'pirate',
    skinLabel: 'Pirate'
  },
  {
    id: 'gourmet',
    title: 'Gourmet',
    how: 'Taste all 6 foods',
    counter: 'foods',
    goal: 6,
    skin: 'chef',
    skinLabel: 'Chef'
  },
  {
    id: 'collector',
    title: 'Collector',
    how: 'Carry 20 things in its mouth',
    counter: 'carried',
    goal: 20,
    skin: 'detective',
    skinLabel: 'Detective'
  },
  {
    id: 'magic-paws',
    title: 'Magic paws',
    how: 'Catch the cursor 50 times',
    counter: 'caught',
    goal: 50,
    skin: 'wizard',
    skinLabel: 'Wizard'
  },
  {
    id: 'rodeo',
    title: 'Rodeo',
    how: 'Ride a moving window 10 times',
    counter: 'rides',
    goal: 10,
    skin: 'cowboy',
    skinLabel: 'Cowboy'
  },
  {
    id: 'busy-bee',
    title: 'Busy bee',
    how: 'Play with toys 50 times',
    counter: 'played',
    goal: 50,
    skin: 'bee',
    skinLabel: 'Bee'
  },
  {
    id: 'ribbit',
    title: 'Ribbit',
    how: 'Pull itself up onto edges 20 times',
    counter: 'pullups',
    goal: 20,
    skin: 'frog',
    skinLabel: 'Frog'
  },
  {
    id: 'rebel',
    title: 'Rebel',
    how: 'Push 15 things off ledges',
    counter: 'knocked',
    goal: 15,
    skin: 'punk',
    skinLabel: 'Punk'
  },
  {
    id: 'party-animal',
    title: 'Party animal',
    how: 'Dance 20 times',
    counter: 'dances',
    goal: 20,
    skin: 'party',
    skinLabel: 'Party'
  },
  {
    id: 'dj-paws',
    title: 'DJ Paws',
    how: 'Pause 10 videos',
    counter: 'videos',
    goal: 10,
    skin: 'dj',
    skinLabel: 'DJ'
  },
  {
    id: 'boo',
    title: 'Boo!',
    how: 'Spill 5 mugs of coffee',
    counter: 'spills',
    goal: 5,
    skin: 'ghost',
    skinLabel: 'Ghost'
  },
  {
    id: 'sweetheart',
    title: 'Sweetheart',
    how: 'Bring JM 10 presents',
    counter: 'gifts',
    goal: 10,
    skin: 'angel',
    skinLabel: 'Angel'
  },
  {
    id: 'legend',
    title: 'Legend',
    how: 'Earn 15 other achievements',
    counter: 'achievements',
    goal: 15,
    skin: 'golden',
    skinLabel: 'Golden'
  }
]

/** Saved in AppData (achievements.json). */
export interface AchievementData {
  counts: Partial<Record<Counter, number>>
  /** Foods it has eaten at least once. */
  tasted: string[]
  /** Achievement id → when it was earned (ms). */
  earned: Record<string, number>
}

export const EMPTY_ACHIEVEMENTS: AchievementData = { counts: {}, tasted: [], earned: {} }

/** Skins unlocked by achievements earned. */
export function unlockedSkins(data: AchievementData): Set<string> {
  return new Set(ACHIEVEMENTS.filter((a) => data.earned[a.id]).map((a) => a.skin))
}

export function progress(data: AchievementData, a: Achievement): number {
  return Math.min(
    a.goal,
    a.counter === 'foods' ? data.tasted.length : (data.counts[a.counter] ?? 0)
  )
}
