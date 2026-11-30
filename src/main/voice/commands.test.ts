import { describe, expect, it } from 'vitest'
import { obeys, parseCommand } from './commands'

const cmd = (text: string): string | null => parseCommand(text, 'Mochi')

describe('parseCommand', () => {
  it('finds short commands, with or without the name and manners', () => {
    expect(cmd('Mochi, roll')).toBe('roll')
    expect(cmd('Mochi can you roll over please')).toBe('roll')
    expect(cmd('sit down')).toBe('sit')
    expect(cmd('Mochi, come here!')).toBe('come')
    expect(cmd('go to sleep, Mochi')).toBe('sleep')
    expect(cmd('Good night Mochi')).toBe('sleep')
    expect(cmd('go away')).toBe('away')
    expect(cmd('Mochi dance!')).toBe('dance')
    expect(cmd('want a treat?')).toBe('treat')
    expect(cmd('dinner time')).toBe('feed')
    expect(cmd("let's play")).toBe('play')
    expect(cmd('Good girl, Mochi')).toBe('praise')
    expect(cmd('I love you Mochi')).toBe('praise')
    expect(cmd('shh')).toBe('stop')
  })

  it('treats just its name as a call', () => {
    expect(cmd('Mochi!')).toBe('name')
    expect(cmd('Hey Mochi')).toBe('name')
  })

  it('leaves longer sentences and unknown words to the soul', () => {
    expect(cmd('Mochi, how was your day? Did you sleep well?')).toBeNull()
    expect(cmd('I had a really long day at school today')).toBeNull()
    expect(cmd('what do you think about cucumbers')).toBeNull()
    expect(cmd('')).toBeNull()
    expect(cmd('...')).toBeNull()
  })

  it('does not trip over names that are regex characters', () => {
    expect(parseCommand('Mr. (Fluff), sit', 'Mr. (Fluff)')).toBe('sit')
  })
})

describe('obeys', () => {
  const stats = { hunger: 30, energy: 70, affection: 80 }

  it('always welcomes praise, food and play', () => {
    for (const c of ['praise', 'name', 'feed', 'treat', 'play'] as const)
      expect(obeys(c, { ...stats, affection: 0 }, 'grumpy', true, () => 0.99)).toBe(true)
  })

  it('listens more when loved and happy, less when sulky', () => {
    const odds = (affection: number, mood: 'happy' | 'sulky' | 'content'): number => {
      let yes = 0
      for (let i = 0; i < 100; i++)
        if (obeys('roll', { ...stats, affection }, mood, false, () => i / 100)) yes++
      return yes
    }
    expect(odds(90, 'happy')).toBeGreaterThan(90)
    expect(odds(50, 'content')).toBeGreaterThan(45)
    expect(odds(50, 'content')).toBeLessThan(55)
    expect(odds(20, 'sulky')).toBeLessThan(10)
  })

  it('a sleepy cat always agrees to sleep', () => {
    expect(obeys('sleep', { ...stats, affection: 10 }, 'sleepy', false, () => 0.99)).toBe(true)
  })
})
