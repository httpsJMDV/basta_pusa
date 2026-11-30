import { beforeEach, describe, expect, it } from 'vitest'
import type { MindState } from '../../shared/types'
import { AllPoolsBusy, GroqOffline, type ChatMessage, type Purpose, type QuotaStatus } from './groq'
import type { SoulPlan } from './plan'
import { DEFAULT_PROFILE, fallbackCard } from './profile'
import { EMPTY_MEMORY, Soul, type SoulMemory } from './soul'

/** Timers that only fire when the test moves time forward (async callbacks are awaited). */
class FakeClock {
  t = Date.UTC(2026, 10, 30, 6, 0)
  private timers: { at: number; fn: () => void; id: number }[] = []
  private nextId = 0
  now = (): number => this.t
  setTimer = (fn: () => void, ms: number): number => {
    const id = ++this.nextId
    this.timers.push({ at: this.t + ms, fn, id })
    return id
  }
  clearTimer = (id: unknown): void => {
    this.timers = this.timers.filter((x) => x.id !== id)
  }
  get pending(): number[] {
    return this.timers.map((x) => x.at - this.t)
  }
  async advance(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      const due = this.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      this.timers = this.timers.filter((x) => x !== due)
      this.t = due.at
      due.fn()
      await new Promise((r) => setTimeout(r, 0)) // let the async think finish
    }
    this.t = end
  }
}

const REPLY = JSON.stringify({
  mood: 'clingy',
  want: 'attention',
  plan: ['walk_to_cursor', 'sit'],
  say: 'mrrp?',
  thought: 'Where is JM going?',
  diary_add: 'JM worked all morning.'
})

let clock: FakeClock
let asked: { purpose: Purpose; messages: ChatMessage[] }[]
let answer: () => Promise<string>
let plans: SoulPlan[]
let saved: SoulMemory[]
let quota: QuotaStatus
let minds: [MindState, number | null][]
let soul: Soul

const OK: QuotaStatus = {
  level: 'ok',
  retryAt: null,
  requestsLeft: 900,
  usablePools: 6,
  totalPools: 6
}

function makeSoul(memory: SoulMemory = { ...EMPTY_MEMORY, diary: [] }): Soul {
  return new Soul(
    {
      now: clock.now,
      random: () => 0.5,
      ask: (purpose, messages) => {
        asked.push({ purpose, messages })
        return answer()
      },
      profile: () => DEFAULT_PROFILE,
      card: () => fallbackCard(DEFAULT_PROFILE),
      read: () => ({
        idleMin: 1,
        app: 'VS Code',
        stats: { hunger: 40, energy: 60, affection: 70 },
        doing: 'sitting'
      }),
      onPlan: (p) => plans.push(p),
      saveMemory: (m) => saved.push(structuredClone(m)),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      intervalMin: () => 4,
      quota: () => quota,
      onMind: (state, until) => minds.push([state, until])
    },
    memory
  )
}

beforeEach(() => {
  clock = new FakeClock()
  asked = []
  answer = async () => REPLY
  plans = []
  saved = []
  quota = OK
  minds = []
  soul = makeSoul()
})

describe('Soul', () => {
  it('thinks a few seconds after starting, then every few minutes', async () => {
    soul.start(4000)
    await clock.advance(4000)
    expect(plans).toHaveLength(1)
    expect(plans[0].steps).toEqual(['walk_to_cursor', 'sit'])
    await clock.advance(5 * 60_000)
    expect(plans).toHaveLength(2)
  })

  it('sends a short report with the app, the stats and what happened', async () => {
    soul.start(1000)
    soul.note('petted')
    soul.note('petted')
    soul.note('fed')
    await clock.advance(5000)
    const report = JSON.parse(asked[0].messages[1].content)
    expect(report.human.app).toBe('VS Code')
    expect(report.human.last_pet_min).toBe(0)
    expect(report.cat).toEqual({ doing: 'sitting', hunger: 40, energy: 60, love: 70 })
    expect(report.events).toEqual(['JM petted me (x2)', 'JM fed me'])
    expect(asked[0].messages[0].content).toContain('ONLY cat sounds')
  })

  it('keeps a dated diary and remembers the last thought', async () => {
    soul.start(1000)
    await clock.advance(1000)
    const m = saved[saved.length - 1]
    expect(m.diary).toEqual(['Nov 30: JM worked all morning.'])
    expect(m.lastThought).toBe('Where is JM going?')
    expect(m.lastMood).toBe('clingy')
  })

  it('thinks again soon after something big, but never twice within 90 seconds', async () => {
    soul.start(1000)
    await clock.advance(1000)
    soul.note('tossed')
    await clock.advance(10_000)
    expect(plans).toHaveLength(1) // too soon after the last thought
    await clock.advance(85_000)
    expect(plans).toHaveLength(2)
  })

  it('notices JM coming back after a break, and being ignored for long', async () => {
    soul.start(60_000)
    soul.observe(25)
    soul.observe(0.2)
    clock.t += 46 * 60_000
    soul.observe(0.5)
    await clock.advance(5000)
    const events = JSON.parse(asked[0].messages[1].content).events
    expect(events).toEqual([
      'JM came back after 25 min away',
      'JM has not paid me attention for 46 min'
    ])
  })

  it('waits for the earliest free key when every pool is resting', async () => {
    answer = async () => {
      throw new AllPoolsBusy(clock.t + 20 * 60_000)
    }
    soul.start(1000)
    await clock.advance(1000)
    expect(Math.min(...clock.pending)).toBeGreaterThan(17 * 60_000)
  })

  it('does not think while paused', async () => {
    soul.start(1000)
    soul.setPaused(true)
    await clock.advance(10 * 60_000)
    expect(asked).toHaveLength(0)
    soul.setPaused(false)
    await clock.advance(5000)
    expect(asked).toHaveLength(1)
  })

  it('folds a long diary into a few lines with the bigger model', async () => {
    const full = {
      ...EMPTY_MEMORY,
      diary: Array.from({ length: 10 }, (_, i) => `Nov ${i + 1}: day ${i}`)
    }
    soul = makeSoul(full)
    let calls = 0
    answer = async () =>
      ++calls === 1 ? REPLY : JSON.stringify({ diary: ['JM works late.', 'JM feeds me at noon.'] })
    soul.start(1000)
    await clock.advance(1000)
    await clock.advance(0)
    expect(asked[1].purpose).toBe('talk')
    expect(soul.remembered.diary).toEqual(['JM works late.', 'JM feeds me at noon.'])
  })
})

describe('Soul and the quota', () => {
  it('goes to sleep when every key is used up for a while, and wakes when one is back', async () => {
    const retryAt = clock.t + 1000 + 20 * 60_000
    answer = async () => {
      throw new AllPoolsBusy(retryAt)
    }
    soul.start(1000)
    await clock.advance(1000)
    expect(minds).toEqual([['asleep', retryAt]])
    expect(soul.mindState).toEqual({ state: 'asleep', until: retryAt })
    expect(clock.pending).toEqual([20 * 60_000 + 3000]) // tries again just after, not before

    answer = async () => REPLY
    await clock.advance(20 * 60_000 + 3000)
    expect(minds[minds.length - 1]).toEqual(['awake', null])
    expect(plans).toHaveLength(1)
  })

  it('spends no request finding out again what it already knows is empty', async () => {
    quota = {
      ...OK,
      level: 'empty',
      retryAt: clock.t + 1000 + 10 * 60_000,
      requestsLeft: 0,
      usablePools: 0
    }
    soul.start(1000)
    await clock.advance(1000)
    expect(asked).toHaveLength(0)
    expect(minds[0][0]).toBe('asleep')
  })

  it('just waits out a short rest without going to bed', async () => {
    answer = async () => {
      throw new AllPoolsBusy(clock.t + 20_000)
    }
    soul.start(1000)
    await clock.advance(1000)
    expect(minds).toEqual([])
    expect(clock.pending[0]).toBeLessThan(25_000)
  })

  it('gets drowsy and thinks less often when the quota runs low', async () => {
    quota = { ...OK, level: 'low', requestsLeft: 30 }
    soul.start(1000)
    await clock.advance(1000)
    expect(minds).toEqual([['drowsy', null]])
    await clock.advance(6 * 60_000)
    expect(asked).toHaveLength(1) // would have thought again by now if awake
    await clock.advance(6 * 60_000)
    expect(asked).toHaveLength(2)
  })

  it('naps while offline and looks for the internet again every two minutes', async () => {
    answer = async () => {
      throw new GroqOffline()
    }
    soul.start(1000)
    await clock.advance(1000)
    expect(minds).toEqual([['offline', null]])
    await clock.advance(2 * 60_000)
    expect(asked).toHaveLength(2)
    answer = async () => REPLY
    await clock.advance(2 * 60_000)
    expect(minds[minds.length - 1]).toEqual(['awake', null])
  })
})

describe('Soul talking with JM', () => {
  const ANSWER = JSON.stringify({
    mood: 'happy',
    want: 'attention',
    plan: ['walk_to_cursor', 'sit'],
    say: 'mrrp? prrr~',
    thought: 'You noticed me!',
    diary_add: 'JM asked how my day was.'
  })

  it('answers with the bigger model, in cat sounds, from what JM said', async () => {
    answer = async () => ANSWER
    const plan = await soul.chat('  How was your   day, Mingming? ')
    expect(plan?.say).toBe('mrrp? prrr~')
    expect(asked[0].purpose).toBe('talk')
    const report = JSON.parse(asked[0].messages[1].content)
    expect(report.owner_said).toBe('How was your day, Mingming?')
    expect(asked[0].messages[0].content).toContain('talking to Mingming directly')
    expect(soul.remembered.diary[0]).toContain('JM asked how my day was.')
  })

  it('remembers being talked to in the next report', async () => {
    answer = async () => ANSWER
    soul.heard('good morning') // the talk handler records it, then asks
    await soul.chat('good morning')
    answer = async () => REPLY
    soul.start(1000)
    await clock.advance(1000)
    expect(JSON.parse(asked[1].messages[1].content).events).toContain(
      'JM said to me: "good morning"'
    )
  })

  it('stays quiet while the mind sleeps, and survives a failed request', async () => {
    answer = async () => {
      throw new AllPoolsBusy(clock.t + 20 * 60_000)
    }
    soul.start(1000)
    await clock.advance(1000) // the mind goes to sleep
    expect(await soul.chat('hello?')).toBeNull()
    expect(asked).toHaveLength(1) // no request spent on the chat

    const awake = makeSoul()
    answer = async () => {
      throw new Error('boom')
    }
    expect(await awake.chat('hello')).toBeNull()
  })
})
