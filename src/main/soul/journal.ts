import { MOODS, type DiaryEntry, type DiaryStats, type Mood } from '../../shared/types'
import { extractJson } from './plan'
import type { DiaryFacts } from './prompt'
import type { SoulEvent } from './soul'
import { cleanText } from './text'

// The cat's diary. Day by day it keeps a small log of what happened (pets, meals, which apps
// JM used and for how long, late nights, its moods and notes). Every three days the AI turns
// those days into one paragraph in the cat's own voice. Nothing here is sent anywhere until
// an entry is written, and then only these counts and app names, never window titles.

export const ENTRY_EVERY_MS = 3 * 24 * 3_600_000
const DAY_MS = 24 * 3_600_000
const KEEP_DAYS = 14
const NOTES_PER_DAY = 12
const LATE_NIGHT_BEFORE_HOUR = 5 // midnight to 5 AM counts as a late night
const ACTIVE_IF_IDLE_UNDER_MIN = 2

interface Day {
  pets: number
  feeds: number
  treats: number
  tosses: number
  catches: number
  laserGames: number
  talks: number
  activeMin: number
  lateMin: number
  /** Minutes per app. */
  apps: Record<string, number>
  moods: Record<string, number>
  notes: string[]
}

export interface JournalData {
  version: 1
  adoptedAt: number | null
  lastEntryAt: number | null
  /** Oldest first. */
  entries: DiaryEntry[]
  /** Keyed by local date, "2026-11-30". */
  days: Record<string, Day>
}

export const EMPTY_JOURNAL: JournalData = {
  version: 1,
  adoptedAt: null,
  lastEntryAt: null,
  entries: [],
  days: {}
}

const NOT_AN_APP = new Set(['unknown', 'Pusa'])

function dayKey(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function emptyDay(): Day {
  return {
    pets: 0,
    feeds: 0,
    treats: 0,
    tosses: 0,
    catches: 0,
    laserGames: 0,
    talks: 0,
    activeMin: 0,
    lateMin: 0,
    apps: {},
    moods: {},
    notes: []
  }
}

const round1 = (v: number): number => Math.round(v * 10) / 10

export class Journal {
  private dirty = false

  constructor(
    private data: JournalData,
    private readonly save: (d: JournalData) => void
  ) {}

  get snapshot(): JournalData {
    return this.data
  }

  /** Newest first, for the diary window. */
  entries(): DiaryEntry[] {
    return [...this.data.entries].reverse()
  }

  /** Starts the three-day clock the first time the pet moves in. */
  adopt(now: number): void {
    if (this.data.adoptedAt !== null) return
    this.data.adoptedAt = now
    this.flush(true)
  }

  record(e: SoulEvent, now: number): void {
    const d = this.day(now)
    if (e === 'petted' || e === 'rubbed' || e === 'forgave') d.pets++
    else if (e === 'fed') d.feeds++
    else if (e === 'treat') d.treats++
    else if (e === 'tossed') d.tosses++
    else if (e === 'caught') d.catches++
    else if (e === 'laser') d.laserGames++
    else if (e === 'talked')
      d.talks = (d.talks ?? 0) + 1 // days saved before talks existed
    else return
    this.dirty = true
  }

  /** Called once a minute: counts the minute if JM is at the PC, and for which app. */
  sampleMinute(now: number, app: string | null, idleMin: number): void {
    if (idleMin >= ACTIVE_IF_IDLE_UNDER_MIN) return
    const d = this.day(now)
    d.activeMin++
    if (new Date(now).getHours() < LATE_NIGHT_BEFORE_HOUR) d.lateMin++
    if (app && !NOT_AN_APP.has(app)) d.apps[app] = (d.apps[app] ?? 0) + 1
    this.dirty = true
  }

  noteMood(now: number, mood: Mood): void {
    const d = this.day(now)
    d.moods[mood] = (d.moods[mood] ?? 0) + 1
    this.dirty = true
  }

  noteLine(now: number, line: string): void {
    const d = this.day(now)
    const clean = cleanText(line, 140)
    if (!clean || d.notes.includes(clean) || d.notes.length >= NOTES_PER_DAY) return
    d.notes.push(clean)
    this.dirty = true
  }

  /** When the next entry is due, or null before the pet has moved in. */
  nextAt(): number | null {
    const base = this.data.lastEntryAt ?? this.data.adoptedAt
    return base === null ? null : base + ENTRY_EVERY_MS
  }

  isDue(now: number): boolean {
    const next = this.nextAt()
    return next !== null && now >= next
  }

  /** Everything since the last entry (or the adoption), summed up for the AI. */
  facts(now: number): { from: number; facts: DiaryFacts } {
    const from = this.data.lastEntryAt ?? this.data.adoptedAt ?? now - ENTRY_EVERY_MS
    const days = Object.entries(this.data.days)
      .filter(([key]) => key >= dayKey(from) && key <= dayKey(now))
      .map(([, d]) => d)
    const sum = (f: (d: Day) => number): number => days.reduce((n, d) => n + f(d), 0)
    const apps: Record<string, number> = {}
    const moods: Record<string, number> = {}
    for (const d of days) {
      for (const [a, m] of Object.entries(d.apps)) apps[a] = (apps[a] ?? 0) + m
      for (const [m, n] of Object.entries(d.moods)) moods[m] = (moods[m] ?? 0) + n
    }
    const moodOrder = Object.entries(moods)
      .sort((a, b) => b[1] - a[1])
      .map(([m]) => m)
    const stats: DiaryStats = {
      pets: sum((d) => d.pets),
      feeds: sum((d) => d.feeds),
      treats: sum((d) => d.treats),
      tosses: sum((d) => d.tosses),
      catches: sum((d) => d.catches),
      laserGames: sum((d) => d.laserGames),
      talks: sum((d) => d.talks ?? 0),
      activeHours: round1(sum((d) => d.activeMin) / 60),
      lateNightHours: round1(sum((d) => d.lateMin) / 60),
      topApps: Object.entries(apps)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([app, min]) => ({ app, hours: Math.max(0.1, round1(min / 60)) })),
      topMood: (moodOrder[0] as Mood | undefined) ?? null
    }
    const last = this.data.entries[this.data.entries.length - 1]
    return {
      from,
      facts: {
        days: Math.max(1, Math.round((now - from) / DAY_MS)),
        stats,
        moods: moodOrder.slice(0, 4),
        notes: days.flatMap((d) => d.notes).slice(-15),
        lastEntry: last ? last.text.slice(0, 400) : null
      }
    }
  }

  /** Turns the AI's reply into an entry and keeps it; null when the reply is unusable. */
  write(reply: string, now: number): DiaryEntry | null {
    const raw = extractJson(reply) as Record<string, unknown> | null
    const text = cleanText(raw?.entry, 1600)
    if (!raw || text.length < 80) return null
    const { from, facts } = this.facts(now)
    const moodText = cleanText(raw.mood, 20).toLowerCase()
    const entry: DiaryEntry = {
      id: String(now),
      from,
      to: now,
      writtenAt: now,
      title: cleanText(raw.title, 60).replace(/^["']|["']$/g, '') || 'Three days',
      text,
      mood: (MOODS as readonly string[]).includes(moodText)
        ? (moodText as Mood)
        : (facts.stats.topMood ?? 'content'),
      stats: facts.stats
    }
    this.data.entries.push(entry)
    this.data.lastEntryAt = now
    this.prune(now)
    this.flush(true)
    return entry
  }

  /** Saves if anything changed (or always, when forced). */
  flush(force = false): void {
    if (!force && !this.dirty) return
    this.dirty = false
    this.save(this.data)
  }

  private day(now: number): Day {
    const key = dayKey(now)
    return (this.data.days[key] ??= emptyDay())
  }

  private prune(now: number): void {
    const oldest = dayKey(now - KEEP_DAYS * DAY_MS)
    for (const key of Object.keys(this.data.days)) if (key < oldest) delete this.data.days[key]
  }
}

/** Reads a saved journal, keeping only what has the right shape. */
export function journalFrom(raw: unknown): JournalData {
  const j = (raw ?? {}) as Partial<JournalData>
  return {
    version: 1,
    adoptedAt: typeof j.adoptedAt === 'number' ? j.adoptedAt : null,
    lastEntryAt: typeof j.lastEntryAt === 'number' ? j.lastEntryAt : null,
    entries: Array.isArray(j.entries)
      ? j.entries.filter((e) => e && typeof e.text === 'string')
      : [],
    days: j.days && typeof j.days === 'object' ? j.days : {}
  }
}
