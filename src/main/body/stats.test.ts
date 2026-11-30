import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadStats, saveStats } from '../save'
import { START_STATS, drift, moodOf, whileAway } from './stats'

describe('stats', () => {
  it('get hungrier and more tired while busy, and rest while asleep', () => {
    const busy = drift(START_STATS, 60, 'busy')
    expect(busy.hunger).toBeGreaterThan(START_STATS.hunger)
    expect(busy.energy).toBeLessThan(START_STATS.energy)
    expect(drift(busy, 10, 'sleep').energy).toBeGreaterThan(busy.energy)
  })

  it('stay between 0 and 100', () => {
    const s = drift(START_STATS, 10_000, 'busy')
    expect(s).toEqual({ hunger: 100, energy: 0, affection: 0 })
  })

  it('while the PC is off: rested, hungrier, missed JM a little, at most 12 hours worth', () => {
    const back = whileAway({ hunger: 10, energy: 20, affection: 80 }, 8 * 60)
    expect(back.energy).toBe(100)
    expect(back.hunger).toBeGreaterThan(40)
    expect(back.affection).toBeLessThan(80)
    expect(whileAway(START_STATS, 99 * 60)).toEqual(whileAway(START_STATS, 12 * 60))
  })

  it('turn into a mood', () => {
    expect(moodOf({ hunger: 20, energy: 80, affection: 10 })).toBe('sulky')
    expect(moodOf({ hunger: 90, energy: 80, affection: 60 })).toBe('hungry')
    expect(moodOf({ hunger: 20, energy: 10, affection: 60 })).toBe('sleepy')
    expect(moodOf({ hunger: 20, energy: 60, affection: 90 })).toBe('clingy')
    expect(moodOf({ hunger: 20, energy: 90, affection: 60 })).toBe('playful')
  })
})

describe('save file', () => {
  let dir = ''
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('brings the cat back as it was, aged by the time away', () => {
    dir = mkdtempSync(join(tmpdir(), 'pusa-'))
    const path = join(dir, 'save.json')
    const now = 1_000_000_000
    saveStats(path, { hunger: 10, energy: 50, affection: 70 }, now)
    expect(loadStats(path, now)).toEqual({ hunger: 10, energy: 50, affection: 70 })
    const nextDay = loadStats(path, now + 10 * 3600_000)
    expect(nextDay.hunger).toBeGreaterThan(50)
    expect(nextDay.energy).toBe(100)
  })

  it('starts a new cat when there is no save or it is broken', () => {
    dir = mkdtempSync(join(tmpdir(), 'pusa-'))
    expect(loadStats(join(dir, 'missing.json'), 0)).toEqual(START_STATS)
    writeFileSync(join(dir, 'bad.json'), '{ not json')
    expect(loadStats(join(dir, 'bad.json'), 0)).toEqual(START_STATS)
  })

  it('reads a save that a Windows editor wrote with a byte-order mark', () => {
    dir = mkdtempSync(join(tmpdir(), 'pusa-'))
    const path = join(dir, 'save.json')
    const stats = { hunger: 85, energy: 50, affection: 70 }
    const bom = String.fromCharCode(0xfeff)
    writeFileSync(path, bom + JSON.stringify({ version: 1, stats, savedAt: 5 }))
    expect(loadStats(path, 5)).toEqual(stats)
  })
})
