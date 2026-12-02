import { describe, expect, it } from 'vitest'
import { cleanBirthday, cleanVolume } from './prefs'

describe('settings from the file or the menu', () => {
  it('keeps a real birthday and drops anything else', () => {
    expect(cleanBirthday('12-02')).toBe('12-02')
    expect(cleanBirthday('02-29')).toBe('02-29')
    expect(cleanBirthday('02-30')).toBeNull()
    expect(cleanBirthday('13-01')).toBeNull()
    expect(cleanBirthday('1-2')).toBeNull()
    expect(cleanBirthday(null)).toBeNull()
  })

  it('keeps the volume between 0 and 1, and 0.7 when it is missing', () => {
    expect(cleanVolume(0.4)).toBe(0.4)
    expect(cleanVolume(3)).toBe(1)
    expect(cleanVolume(-1)).toBe(0)
    expect(cleanVolume('loud')).toBe(0.7)
    expect(cleanVolume(undefined)).toBe(0.7)
  })
})
