import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import {
  ACHIEVEMENTS,
  EMPTY_ACHIEVEMENTS,
  progress,
  type Achievement,
  type AchievementData,
  type Counter
} from '../shared/achievements'
import { FOODS } from '../shared/items'

/** Which counter each thing the cat does adds to. */
const COUNTS: Record<string, Counter> = {
  petted: 'petted',
  talked: 'talks',
  jumped: 'jumps',
  fed: 'meals',
  ate_snack: 'meals',
  hid: 'hides',
  climbed: 'climbs',
  knocked_window: 'windows',
  carried: 'carried',
  caught: 'caught',
  rode: 'rides',
  played: 'played',
  pulled_up: 'pullups',
  knocked_item: 'knocked',
  danced: 'dances',
  paused_video: 'videos',
  spilled: 'spills',
  gift: 'gifts'
}

/**
 * Keeps count of what the cat does and hands out achievements (and with them, skins) when a
 * count reaches its goal. Everything the cat earns, it earns by itself.
 */
export class AchievementTracker {
  private data: AchievementData

  constructor(
    data: AchievementData,
    private readonly persist: (d: AchievementData) => void,
    private readonly onEarn: (a: Achievement) => void,
    private readonly now: () => number = Date.now
  ) {
    this.data = {
      counts: { ...data.counts },
      tasted: [...data.tasted],
      earned: { ...data.earned }
    }
  }

  get(): AchievementData {
    return this.data
  }

  /** Something the cat did (a CatEvent, or 'talked'). `detail` is the food, for meals. */
  record(event: string, detail?: string): void {
    const counter = COUNTS[event]
    if (!counter) return
    if (counter === 'meals' && detail && (FOODS as readonly string[]).includes(detail))
      if (!this.data.tasted.includes(detail)) this.data.tasted.push(detail)
    this.bump(counter, 1)
  }

  /** Minutes spent asleep. */
  addSleep(minutes: number): void {
    this.bump('sleepMinutes', minutes)
  }

  private bump(c: Counter, n: number): void {
    this.data.counts[c] = (this.data.counts[c] ?? 0) + n
    this.check()
    this.persist(this.data)
  }

  /** Hands out whatever has been reached (earning some may complete 'achievements'). */
  private check(): void {
    for (let changed = true; changed;) {
      changed = false
      for (const a of ACHIEVEMENTS) {
        if (this.data.earned[a.id] || progress(this.data, a) < a.goal) continue
        this.data.earned[a.id] = this.now()
        this.data.counts.achievements = ACHIEVEMENTS.filter(
          (x) => x.counter !== 'achievements' && this.data.earned[x.id]
        ).length
        changed = true
        this.onEarn(a)
      }
    }
  }
}

export function loadAchievements(path: string): AchievementData {
  try {
    if (!existsSync(path)) return EMPTY_ACHIEVEMENTS
    const d = JSON.parse(readFileSync(path, 'utf8')) as Partial<AchievementData>
    return { counts: d.counts ?? {}, tasted: d.tasted ?? [], earned: d.earned ?? {} }
  } catch {
    return EMPTY_ACHIEVEMENTS
  }
}

export function saveAchievements(path: string, d: AchievementData): void {
  writeFileSync(path, JSON.stringify(d, null, 2))
}
