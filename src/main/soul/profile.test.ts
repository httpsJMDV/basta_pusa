import { describe, expect, it } from 'vitest'
import { profileProblems } from '../../shared/petOptions'
import {
  DEFAULT_PROFILE,
  cardFromAi,
  fallbackCard,
  sanitizeProfile,
  upgradeProfile
} from './profile'
import { cardMessages, systemPrompt } from './prompt'

describe('profile', () => {
  it('cleans answers, drops unknown choices, and invents nothing', () => {
    const p = sanitizeProfile({
      name: '   Mochi   the   Great  ',
      gender: 'robot',
      age: 'ancient',
      traits: ['lazy', 'evil', 'lazy', 'shy', 'brave', 'sassy', 'curious'],
      likes: ['naps', 'world domination'],
      reasons: ['just for fun', 'world domination'],
      callsMe: '',
      annoyance: 'extreme'
    })
    expect(p.name).toBe('Mochi the Great')
    expect(p.gender).toBe('secret')
    expect(p.age).toBe('adult')
    expect(p.traits).toEqual(['lazy', 'shy', 'brave', 'sassy'])
    expect(p.likes).toEqual(['naps'])
    expect(p.reasons).toEqual(['just for fun'])
    expect(p.callsMe).toBe('')
    expect(p.annoyance).toBe('medium')
  })

  it('says exactly which answers are still missing', () => {
    const blank = sanitizeProfile({})
    expect(Object.keys(profileProblems(blank)).sort()).toEqual(
      [
        'activities',
        'callsMe',
        'description',
        'dislikes',
        'likes',
        'name',
        'reasons',
        'schedule',
        'traits'
      ].sort()
    )
    expect(profileProblems({ ...DEFAULT_PROFILE, description: 'too short' }).description).toMatch(
      /at least 12/
    )
    expect(profileProblems(DEFAULT_PROFILE)).toEqual({})
  })

  it('fills only the new fields of a profile saved by an older version', () => {
    const old = {
      name: 'Mochi',
      gender: 'girl',
      traits: ['lazy'],
      callsMe: 'JM',
      reasons: ['just for fun']
    }
    const p = upgradeProfile(old)
    expect(p.name).toBe('Mochi')
    expect(p.gender).toBe('girl')
    expect(p.traits).toEqual(['lazy'])
    expect(p.likes).toEqual(DEFAULT_PROFILE.likes)
    expect(p.activities).toEqual(DEFAULT_PROFILE.activities)
    expect(profileProblems(p)).toEqual({})
  })

  it("takes the AI's card but never lets it talk like a person", () => {
    const p = { ...DEFAULT_PROFILE, name: 'Mochi' }
    const c = cardFromAi(
      {
        personality: 'Mochi is a sleepy loaf with opinions.',
        quirks: ['sits on keyboards', '', 'stares at walls'],
        likes: [],
        voice: 'tiny mews',
        first_say: 'Hello JM!',
        first_diary: 'Met JM. Seems fine.'
      },
      p
    )
    expect(c.personality).toBe('Mochi is a sleepy loaf with opinions.')
    expect(c.quirks).toEqual(['sits on keyboards', 'stares at walls'])
    expect(c.likes).toEqual(fallbackCard(p).likes) // empty: filled in
    expect(c.firstSay).toBe('mrrp?') // human words refused
    expect(cardFromAi(null, p)).toEqual(fallbackCard(p))
  })

  it('uses the pet’s pronouns and never guesses JM’s', () => {
    const girl = { ...DEFAULT_PROFILE, gender: 'girl' as const }
    expect(systemPrompt(girl, fallbackCard(girl))).toContain('Use "she" for Mingming')
    expect(systemPrompt(girl, fallbackCard(girl))).toContain('never as he, she or they')
    expect(fallbackCard({ ...DEFAULT_PROFILE, gender: 'secret' }).personality).toContain(
      'They like'
    )
    expect(cardMessages(DEFAULT_PROFILE)[0].content).toContain('never as he, she or they')
    expect(cardMessages(girl)[1].content).toContain('"pet_pronouns":"she/her"')
  })
})
