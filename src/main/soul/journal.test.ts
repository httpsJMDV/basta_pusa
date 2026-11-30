import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILE, fallbackCard } from './profile'
import { journalMessages } from './prompt'
import { EMPTY_JOURNAL, ENTRY_EVERY_MS, Journal, journalFrom, type JournalData } from './journal'

const HOUR = 3_600_000
const START = new Date(2026, 10, 30, 9, 0).getTime() // Nov 30, 9 AM local time

function fresh(): { journal: Journal; saves: JournalData[] } {
  const saves: JournalData[] = []
  const journal = new Journal(structuredClone(EMPTY_JOURNAL), (d) => saves.push(structuredClone(d)))
  return { journal, saves }
}

const REPLY = JSON.stringify({
  title: 'The keyboard is mine',
  entry:
    '*mrrp* Three days in and I have learned the rules of this house. JM lives inside VS Code and forgets that I exist until the evening, so I sat on the taskbar and stared. *prrr~* Petted fourteen times, which is fine, I suppose. Fed twice. Tossed once, and I have not forgotten it. *hss* Two late nights, JM. I counted. Tomorrow I will sit on the keyboard.',
  mood: 'clingy'
})

describe('Journal', () => {
  it('is due three days after the cat moves in, then every three days after each entry', () => {
    const { journal } = fresh()
    expect(journal.nextAt()).toBeNull()
    expect(journal.isDue(START)).toBe(false)
    journal.adopt(START)
    journal.adopt(START + 5 * HOUR) // only the first adoption counts
    expect(journal.nextAt()).toBe(START + ENTRY_EVERY_MS)
    expect(journal.isDue(START + 71 * HOUR)).toBe(false)
    expect(journal.isDue(START + 72 * HOUR)).toBe(true)

    expect(journal.write(REPLY, START + 73 * HOUR)).not.toBeNull()
    expect(journal.isDue(START + 74 * HOUR)).toBe(false)
    expect(journal.nextAt()).toBe(START + 73 * HOUR + ENTRY_EVERY_MS)
  })

  it('counts what happened, the active minutes per app, and late nights', () => {
    const { journal } = fresh()
    journal.adopt(START)
    for (const e of [
      'petted',
      'petted',
      'rubbed',
      'fed',
      'treat',
      'tossed',
      'caught',
      'laser',
      'woken'
    ] as const)
      journal.record(e, START + HOUR)
    for (let m = 0; m < 90; m++) journal.sampleMinute(START + HOUR + m * 60_000, 'VS Code', 0.5)
    for (let m = 0; m < 30; m++) journal.sampleMinute(START + 2 * HOUR + m * 60_000, 'Chrome', 0)
    for (let m = 0; m < 10; m++) journal.sampleMinute(START + 3 * HOUR + m * 60_000, 'Pusa', 0)
    for (let m = 0; m < 30; m++) journal.sampleMinute(START + 4 * HOUR + m * 60_000, 'Chrome', 9) // away
    // 1:30 AM the next night: a late night in Discord.
    for (let m = 0; m < 60; m++)
      journal.sampleMinute(START + 16.5 * HOUR + m * 60_000, 'Discord', 0)
    journal.noteMood(START + HOUR, 'clingy')
    journal.noteMood(START + 2 * HOUR, 'clingy')
    journal.noteMood(START + 3 * HOUR, 'happy')
    journal.noteLine(START + HOUR, 'JM coded all morning.')
    journal.noteLine(START + HOUR, 'JM coded all morning.')

    const { facts } = journal.facts(START + 72 * HOUR)
    expect(facts.days).toBe(3)
    expect(facts.stats).toMatchObject({
      pets: 3,
      feeds: 1,
      treats: 1,
      tosses: 1,
      catches: 1,
      laserGames: 1,
      activeHours: 3.2, // 90 + 30 + 10 + 60 active minutes
      lateNightHours: 1,
      topMood: 'clingy'
    })
    expect(facts.stats.topApps).toEqual([
      { app: 'VS Code', hours: 1.5 },
      { app: 'Discord', hours: 1 },
      { app: 'Chrome', hours: 0.5 }
    ])
    expect(facts.notes).toEqual(['JM coded all morning.'])
    expect(facts.lastEntry).toBeNull()
  })

  it('keeps a good entry with its numbers, and refuses an unusable reply', () => {
    const { journal, saves } = fresh()
    journal.adopt(START)
    journal.record('petted', START + HOUR)
    expect(journal.write('not json at all', START + 72 * HOUR)).toBeNull()
    expect(
      journal.write(
        JSON.stringify({ title: 'x', entry: 'too short', mood: 'happy' }),
        START + 72 * HOUR
      )
    ).toBeNull()

    const entry = journal.write(REPLY, START + 72 * HOUR)!
    expect(entry.title).toBe('The keyboard is mine')
    expect(entry.mood).toBe('clingy')
    expect(entry.from).toBe(START)
    expect(entry.stats.pets).toBe(1)
    expect(journal.entries()[0].id).toBe(entry.id)
    expect(saves[saves.length - 1].entries).toHaveLength(1)

    // The next entry's facts carry the story on from this one.
    expect(journal.facts(START + 145 * HOUR).facts.lastEntry).toContain('Three days in')
  })

  it('saves only when something changed, or when asked to', () => {
    const { journal, saves } = fresh()
    journal.flush()
    expect(saves).toHaveLength(0)
    journal.record('fed', START)
    journal.flush()
    journal.flush()
    expect(saves).toHaveLength(1)
    journal.flush(true)
    expect(saves).toHaveLength(2)
  })

  it('reads a saved journal defensively', () => {
    expect(journalFrom(null)).toEqual(EMPTY_JOURNAL)
    expect(journalFrom({ adoptedAt: 'soon', entries: [{ text: 'ok' }, null, 5], days: 3 })).toEqual(
      {
        ...EMPTY_JOURNAL,
        entries: [{ text: 'ok' }]
      }
    )
  })

  it('asks for one paragraph in the cat’s own voice, with cat sounds, from the facts only', () => {
    const { journal } = fresh()
    journal.adopt(START)
    const { facts } = journal.facts(START + 72 * HOUR)
    const [system, user] = journalMessages(DEFAULT_PROFILE, fallbackCard(DEFAULT_PROFILE), facts)
    expect(system.content).toContain('ONE paragraph')
    expect(system.content).toContain('*mrrp*')
    expect(system.content).toContain('never invent events')
    expect(system.content).toContain('never as he, she or they')
    expect(JSON.parse(user.content)).toMatchObject({ days: 3, times_owner_petted_me: 0 })
  })
})
