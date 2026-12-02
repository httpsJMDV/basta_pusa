import { describe, expect, it } from 'vitest'
import { soundsFor } from './meowSounds'

const kinds = (t: string): string[] => soundsFor(t).map((c) => c.kind)

describe('soundsFor', () => {
  it('turns each cat word into a sound', () => {
    expect(kinds('meow')).toEqual(['meow'])
    expect(kinds('mrrp?')).toEqual(['trill'])
    expect(kinds('MRAOW!')).toEqual(['meow'])
    expect(kinds('mew... mew...')).toEqual(['mew', 'mew'])
    expect(kinds('prrr~')).toEqual(['purr'])
    expect(kinds('hss!')).toEqual(['hiss'])
    expect(kinds('hmph.')).toEqual(['mrr'])
    expect(kinds('nya!')).toEqual(['mew'])
  })

  it('stays quiet for snores and punctuation, and never plays more than three', () => {
    expect(kinds('zzz')).toEqual([])
    expect(kinds('...')).toEqual([])
    expect(kinds('meow meow meow meow meow')).toHaveLength(3)
  })

  it('knows loud words and questions', () => {
    expect(soundsFor('MEOW')[0]).toEqual({ kind: 'meow', loud: true, question: false })
    expect(soundsFor('mrrp?')[0]).toEqual({ kind: 'trill', loud: false, question: true })
  })
})

describe('chirps', () => {
  it('"brrp!" is the happy little chirp', () => {
    expect(soundsFor('brrp! brrp!').map((c) => c.kind)).toEqual(['chirp', 'chirp'])
  })
})
