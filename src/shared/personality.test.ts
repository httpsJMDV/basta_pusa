import { describe, expect, it } from 'vitest'
import { AVERAGE, temperOf } from './personality'

describe('personality', () => {
  it('an empty profile is an average cat', () => {
    expect(temperOf({ traits: [], likes: [], dislikes: [] })).toEqual(AVERAGE)
  })

  it('traits, likes and dislikes all lean it their way', () => {
    const t = temperOf({
      traits: ['lazy', 'chaotic'],
      likes: ['knocking things over'],
      dislikes: ['being picked up']
    })
    expect(t.sleep).toBeGreaterThan(1.5)
    expect(t.mischief).toBeGreaterThan(2.5)
    expect(t.carry).toBe(2)
  })

  it('never goes to extremes', () => {
    const t = temperOf({
      traits: ['chaotic', 'sassy'],
      likes: ['knocking things over'],
      dislikes: []
    })
    expect(t.mischief).toBeLessThanOrEqual(3)
    const g = temperOf({ traits: ['gentle', 'gentle', 'gentle'], likes: [], dislikes: [] })
    expect(g.mischief).toBeGreaterThanOrEqual(0.3)
  })
})
