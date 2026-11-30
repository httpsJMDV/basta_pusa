import { describe, expect, it } from 'vitest'
import { extractJson, parsePlan } from './plan'

describe('parsePlan', () => {
  it('reads a good reply', () => {
    const plan = parsePlan(
      JSON.stringify({
        mood: 'clingy',
        want: 'attention',
        plan: ['walk_to_cursor', 'sit', 'meow', 'rub_cursor', 'loaf'],
        say: 'mrrp? mew!',
        thought: "JM is ignoring me. I'll sit by the code.",
        diary_add: 'JM coded past 2 AM without petting me.'
      })
    )
    expect(plan).toEqual({
      mood: 'clingy',
      want: 'attention',
      steps: ['walk_to_cursor', 'sit', 'meow', 'rub_cursor', 'loaf'],
      say: 'mrrp? mew!',
      thought: "JM is ignoring me. I'll sit by the code.",
      diaryAdd: 'JM coded past 2 AM without petting me.'
    })
  })

  it('keeps only steps the body knows, tidies their spelling, and caps them at five', () => {
    const plan = parsePlan(
      JSON.stringify({
        mood: 'playful',
        plan: ['Walk to cursor', 'fly', 'zoomies', 'beg-food', 'nap', 'sit', 'stare', 'wander']
      })
    )
    expect(plan?.steps).toEqual(['walk_to_cursor', 'zoomies', 'beg_food', 'nap', 'sit'])
  })

  it('swaps human words for a meow that fits the mood', () => {
    const plan = parsePlan(
      JSON.stringify({ mood: 'hungry', plan: ['beg_food'], say: 'feed me now!' }),
      () => 0
    )
    expect(plan?.say).toBe('meow? MEOW?')
  })

  it('falls back to content for an unknown mood', () => {
    expect(parsePlan(JSON.stringify({ mood: 'ecstatic', plan: ['sit'] }))?.mood).toBe('content')
  })

  it('ignores reasoning around the JSON and refuses unusable replies', () => {
    const wrapped =
      '<think>hmm, the human is idle</think>\n{"mood":"sleepy","plan":["nap"],"say":"mrrh..."}'
    expect(parsePlan(wrapped)?.steps).toEqual(['nap'])
    expect(parsePlan('I am a cat')).toBeNull()
    expect(parsePlan('{"mood":"happy","plan":["fly"]}')).toBeNull() // nothing to do or say
    expect(extractJson('{not json}')).toBeNull()
  })
})

describe('cleanText', () => {
  it('turns odd hyphens into plain ones and squeezes spaces', async () => {
    const { cleanText } = await import('./text')
    const nbHyphen = String.fromCharCode(0x2011)
    expect(cleanText(`head${nbHyphen}butt   time `, 50)).toBe('head-butt time')
    expect(cleanText(42, 50)).toBe('')
  })
})
