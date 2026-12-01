import { describe, expect, it } from 'vitest'
import { isSkinChoice, resolveSkin, seasonalSkin } from './skins'

describe('skins', () => {
  it('follows the Philippine seasons', () => {
    expect(seasonalSkin(new Date(2026, 11, 1))).toBe('christmas')
    expect(seasonalSkin(new Date(2027, 0, 5))).toBe('christmas')
    expect(seasonalSkin(new Date(2026, 9, 20))).toBe('halloween')
    expect(seasonalSkin(new Date(2026, 10, 2))).toBe('halloween')
    expect(seasonalSkin(new Date(2027, 1, 10))).toBe('valentine')
    expect(seasonalSkin(new Date(2027, 3, 1))).toBe('summer')
    expect(seasonalSkin(new Date(2027, 6, 1))).toBe('classic')
  })

  it('keeps a skin JM picked, whatever the date', () => {
    expect(resolveSkin('halloween', new Date(2026, 11, 25))).toBe('halloween')
    expect(resolveSkin('seasonal', new Date(2026, 11, 25))).toBe('christmas')
  })

  it('knows its skins, and nothing else', () => {
    expect(isSkinChoice('christmas')).toBe(true)
    expect(isSkinChoice('pixel')).toBe(false)
    expect(isSkinChoice(undefined)).toBe(false)
  })
})
