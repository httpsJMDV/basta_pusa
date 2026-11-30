import { beforeEach, describe, expect, it } from 'vitest'
import type { Mood, Stats, TalkState } from '../../shared/types'
import type { BodyPlan, CatCommand } from '../body/cat'
import type { SoulPlan } from '../soul/plan'
import { Talk, isRealSpeech } from './talk'

let shown: TalkState[]
let commands: CatCommand[]
let said: string[]
let plans: BodyPlan[]
let heard: string[]
let feelings: { stats: Stats; mood: Mood; asleep: boolean }
let awake: boolean
let transcript: string | Error
let answer: SoulPlan | null
let chatted: string[]

function talk(): Talk {
  return new Talk({
    petName: () => 'Mochi',
    transcribe: async () => {
      if (transcript instanceof Error) throw transcript
      return transcript
    },
    feelings: () => feelings,
    mindAwake: () => awake,
    command: (c) => commands.push(c),
    laserOn: () => false,
    saying: () => 'mrrp!',
    say: (t) => said.push(t),
    takePlan: (p) => plans.push(p),
    chat: async (s) => {
      chatted.push(s)
      return answer
    },
    heard: (s) => heard.push(s),
    random: () => 0.5,
    show: (s) => shown.push(s)
  })
}

beforeEach(() => {
  shown = []
  commands = []
  said = []
  plans = []
  heard = []
  chatted = []
  feelings = { stats: { hunger: 20, energy: 70, affection: 80 }, mood: 'happy', asleep: false }
  awake = true
  transcript = 'Mochi, roll over.'
  answer = {
    mood: 'happy',
    want: 'attention',
    steps: ['meow', 'walk_to_cursor'],
    say: 'mrrp? prrr~',
    thought: 'You remembered me!',
    diaryAdd: ''
  }
})

describe('Talk', () => {
  it('hears a spoken command and does the trick', async () => {
    await talk().fromAudio(new Uint8Array([1]), 'audio/webm')
    expect(commands).toEqual(['roll'])
    expect(heard).toEqual(['Mochi, roll over.'])
    expect(shown.map((s) => s.phase)).toEqual(['hearing', 'done'])
    expect(shown[1]).toEqual({
      phase: 'done',
      heard: 'Mochi, roll over.',
      reply: 'mrrp!',
      kind: 'command'
    })
    expect(chatted).toEqual([]) // no AI needed for a trick
  })

  it('refuses a trick when it is not in the mood', async () => {
    feelings = { stats: { hunger: 20, energy: 70, affection: 10 }, mood: 'sulky', asleep: false }
    await talk().fromText('sit')
    expect(commands).toEqual(['refuse'])
    expect(shown[0]).toMatchObject({ kind: 'refused' })
  })

  it('sends free talk to the soul and says the answer straight away', async () => {
    await talk().fromText('Mochi, how was your day?')
    expect(chatted).toEqual(['Mochi, how was your day?'])
    expect(said).toEqual(['mrrp? prrr~'])
    expect(plans).toEqual([{ mood: 'happy', steps: ['walk_to_cursor'], say: '' }])
    expect(shown.map((s) => s.phase)).toEqual(['thinking', 'done'])
  })

  it('mumbles sleepily instead of chatting while the mind is out', async () => {
    awake = false
    await talk().fromText('what are you dreaming about?')
    expect(chatted).toEqual([])
    expect(said).toEqual(['mrrh... zzz'])
    expect(shown[0]).toMatchObject({ kind: 'sleepy' })
  })

  it('still does tricks while the mind is out (they need no AI)', async () => {
    awake = false
    await talk().fromText('come here')
    expect(commands).toEqual(['come'])
  })

  it('explains when it could not hear, without guessing', async () => {
    transcript = new Error('offline')
    await talk().fromAudio(new Uint8Array([1]), 'audio/webm')
    expect(shown[1]).toMatchObject({ phase: 'error' })
    transcript = 'Thank you.'
    shown = []
    await talk().fromAudio(new Uint8Array([1]), 'audio/webm')
    expect(shown[1]).toMatchObject({ phase: 'error' })
    expect(commands).toEqual([])
  })
})

describe('isRealSpeech', () => {
  it("ignores Whisper's stock phrases for silence", () => {
    expect(isRealSpeech('Thank you.')).toBe(false)
    expect(isRealSpeech(' you ')).toBe(false)
    expect(isRealSpeech('...')).toBe(false)
    expect(isRealSpeech('Thank you, Mochi')).toBe(true)
    expect(isRealSpeech('roll over')).toBe(true)
  })
})
