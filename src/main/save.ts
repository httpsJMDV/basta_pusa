import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Stats } from '../shared/types'
import { START_STATS, clampStats, whileAway } from './body/stats'

interface SaveFile {
  version: 1
  stats: Stats
  savedAt: number
}

/** Stats from the save file, aged by the time the app was closed. A new cat if there is none. */
export function loadStats(path: string, now: number): Stats {
  if (!existsSync(path)) return START_STATS
  try {
    // Strip a byte-order mark, which Windows editors like to add.
    const raw = readFileSync(path, 'utf8')
    const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
    const data = JSON.parse(text) as Partial<SaveFile>
    if (!data.stats || typeof data.savedAt !== 'number') return START_STATS
    return whileAway(clampStats(data.stats), (now - data.savedAt) / 60_000)
  } catch {
    return START_STATS // a broken save should never stop the cat from starting
  }
}

/** Writes to a temp file first, so a crash mid-write cannot leave a half-written save. */
export function saveStats(path: string, stats: Stats, now: number): void {
  mkdirSync(dirname(path), { recursive: true })
  const data: SaveFile = { version: 1, stats, savedAt: now }
  writeFileSync(path + '.tmp', JSON.stringify(data, null, 2))
  renameSync(path + '.tmp', path)
}
