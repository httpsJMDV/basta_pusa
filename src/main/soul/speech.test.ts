import { describe, expect, it } from 'vitest'
import { bubbleMs, isCatSpeak, meowFor, meowForMood } from './speech'
import { MOODS } from '../../shared/types'

describe('isCatSpeak', () => {
  it('accepts cat sounds with punctuation and caps', () => {
    for (const s of [
      'meow',
      'mrrp?',
      'MRAOW!',
      'mew... mew...',
      'prrr~',
      'purr',
      'hss!',
      'nyaa!',
      'miaow',
      'mrrrrp',
      'hmph.',
      'zzz',
      '...',
      'mrrp ♡',
      'MEOW? meow?'
    ])
      expect(isCatSpeak(s), s).toBe(true)
  })

  it('refuses human words', () => {
    for (const s of [
      'hello',
      'feed me',
      'I love you',
      'meow, feed me now',
      'home',
      'mom',
      'yes',
      'where are you',
      'JM pls'
    ])
      expect(isCatSpeak(s), s).toBe(false)
  })

  it('every built-in line passes its own check', () => {
    for (const mood of MOODS)
      for (let i = 0; i < 3; i++) expect(isCatSpeak(meowForMood(mood, () => i / 3))).toBe(true)
    for (const m of ['petted', 'caught', 'tossed', 'woken', 'fed', 'begging', 'laser'] as const)
      for (let i = 0; i < 3; i++) expect(isCatSpeak(meowFor(m, () => i / 3))).toBe(true)
  })

  it('keeps longer lines up longer, within limits', () => {
    expect(bubbleMs('mew')).toBeLessThan(bubbleMs('mrrp... MEOW? meow meow!'))
    expect(bubbleMs('m'.repeat(500))).toBe(6000)
  })
})
