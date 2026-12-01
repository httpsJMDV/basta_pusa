import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PetConfig } from '../shared/types'

// The shipped cat: every file its config names is really there.

const DIR = join(process.cwd(), 'pets', 'cat')
const config = JSON.parse(readFileSync(join(DIR, 'config.json'), 'utf8')) as PetConfig

describe('pets/cat', () => {
  it('has every sound file it lists', () => {
    const files = Object.values(config.sounds ?? {}).flat()
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) expect(existsSync(join(DIR, f)), f).toBe(true)
  })

  it('has a recording for each kind of word in a speech bubble, and for petting', () => {
    for (const slot of ['meow', 'loud', 'mew', 'trill', 'purr', 'hiss', 'petting'] as const)
      expect(config.sounds?.[slot]?.length, slot).toBeGreaterThan(0)
  })
})
