import { describe, expect, it } from 'vitest'
import { EMPTY_ACHIEVEMENTS, unlockedSkins, type Achievement } from '../shared/achievements'
import { AchievementTracker } from './achievements'

function tracker(): { t: AchievementTracker; earned: Achievement[] } {
  const earned: Achievement[] = []
  const t = new AchievementTracker(
    EMPTY_ACHIEVEMENTS,
    () => {},
    (a) => earned.push(a),
    () => 5
  )
  return { t, earned }
}

describe('achievements', () => {
  it('are earned by what the cat does, and unlock their skin', () => {
    const { t, earned } = tracker()
    for (let i = 0; i < 99; i++) t.record('petted')
    expect(earned).toEqual([])
    t.record('petted')
    expect(earned.map((a) => a.id)).toEqual(['gentlecat'])
    expect(unlockedSkins(t.get()).has('tuxedo')).toBe(true)
    t.record('petted') // only once
    expect(earned).toHaveLength(1)
  })

  it('Gourmet needs every food, not just many meals', () => {
    const { t, earned } = tracker()
    for (let i = 0; i < 10; i++) t.record('fed', 'kibble')
    expect(earned.some((a) => a.id === 'gourmet')).toBe(false)
    for (const f of ['fish', 'tuna', 'chicken', 'shrimp', 'milk']) t.record('fed', f)
    expect(earned.some((a) => a.id === 'gourmet')).toBe(true)
  })

  it('counts sleep in minutes', () => {
    const { t, earned } = tracker()
    t.addSleep(599)
    expect(earned).toEqual([])
    t.addSleep(1)
    expect(earned.map((a) => a.id)).toEqual(['night-owl'])
  })

  it('Legend comes with fifteen others', () => {
    const { t, earned } = tracker()
    const goals: [string, number][] = [
      ['petted', 100],
      ['talked', 30],
      ['jumped', 50],
      ['fed', 40],
      ['hid', 25],
      ['climbed', 15],
      ['knocked_window', 10],
      ['carried', 20],
      ['caught', 50],
      ['rode', 10],
      ['played', 50],
      ['pulled_up', 20],
      ['knocked_item', 15],
      ['danced', 20],
      ['paused_video', 10]
    ]
    for (const [e, n] of goals) for (let i = 0; i < n; i++) t.record(e)
    expect(earned.map((a) => a.id)).toContain('legend')
  })
})
