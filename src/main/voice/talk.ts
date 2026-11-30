import type { Mood, Stats, TalkState } from '../../shared/types'
import type { BodyPlan, CatCommand } from '../body/cat'
import type { SoulPlan } from '../soul/plan'
import { obeys, parseCommand, type VoiceCommand } from './commands'

// One turn of talking to the cat. What JM said (heard by Whisper, or typed) is first checked
// for a short command, which the body does right away if it feels like it. Anything else goes
// to the soul, which answers in character, in cat sounds.

export interface TalkDeps {
  petName(): string
  /** Speech to text (Groq Whisper). */
  transcribe(audio: Uint8Array, mime: string): Promise<string>
  /** The cat's feelings right now, for whether it obeys. */
  feelings(): { stats: Stats; mood: Mood; asleep: boolean }
  mindAwake(): boolean
  command(c: CatCommand): void
  laserOn(): boolean
  /** What the cat is saying right now (after a command), for the talk bar. */
  saying(): string
  say(text: string): void
  takePlan(p: BodyPlan): void
  chat(said: string): Promise<SoulPlan | null>
  /** Remember that JM talked (soul report and diary). */
  heard(said: string): void
  random(): number
  show(state: TalkState): void
}

const TO_BODY: Record<VoiceCommand, CatCommand> = {
  sit: 'sit',
  roll: 'roll',
  come: 'come',
  sleep: 'sleep',
  away: 'away',
  dance: 'dance',
  feed: 'feed',
  treat: 'treat',
  play: 'laser',
  praise: 'praise',
  name: 'name',
  stop: 'sit'
}

export class Talk {
  private busy = false

  constructor(private readonly d: TalkDeps) {}

  /** Audio from the mic: hear it, then handle it like typed text. */
  async fromAudio(audio: Uint8Array, mime: string): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.d.show({ phase: 'hearing' })
    let text: string
    try {
      text = (await this.d.transcribe(audio, mime)).trim()
    } catch {
      this.busy = false
      this.d.show({ phase: 'error', message: "Couldn't hear you just now. Try typing instead." })
      return
    }
    this.busy = false
    if (!isRealSpeech(text)) {
      this.d.show({ phase: 'error', message: "Didn't catch that. Try again a little closer." })
      return
    }
    await this.fromText(text)
  }

  async fromText(raw: string): Promise<void> {
    const said = raw.replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!said || this.busy) return
    this.busy = true
    try {
      this.d.heard(said)
      const command = parseCommand(said, this.d.petName())
      if (command) return this.obey(said, command)

      // Free talk needs the mind. Asleep (no quota) or offline: a sleepy mumble instead.
      if (!this.d.mindAwake()) {
        this.d.say('mrrh... zzz')
        this.d.show({ phase: 'done', heard: said, reply: 'mrrh... zzz', kind: 'sleepy' })
        return
      }
      this.d.show({ phase: 'thinking', heard: said })
      const plan = await this.d.chat(said)
      if (!plan) {
        this.d.say('mrrp?')
        this.d.show({ phase: 'done', heard: said, reply: 'mrrp?', kind: 'chat' })
        return
      }
      // Say the answer now, then act on it (a "meow" step would only repeat it).
      if (plan.say) this.d.say(plan.say)
      this.d.takePlan({ mood: plan.mood, steps: plan.steps.filter((s) => s !== 'meow'), say: '' })
      this.d.show({ phase: 'done', heard: said, reply: plan.say, kind: 'chat' })
    } finally {
      this.busy = false
    }
  }

  private obey(said: string, command: VoiceCommand): void {
    if (command === 'play' && this.d.laserOn()) {
      this.d.show({ phase: 'done', heard: said, reply: '', kind: 'command' })
      return
    }
    const f = this.d.feelings()
    const yes = obeys(command, f.stats, f.mood, f.asleep, this.d.random)
    this.d.command(yes ? TO_BODY[command] : 'refuse')
    this.d.show({
      phase: 'done',
      heard: said,
      reply: this.d.saying(),
      kind: yes ? 'command' : 'refused'
    })
  }
}

/**
 * Whisper sometimes "hears" a stock phrase in silence or noise ("Thank you.", "you"). Those,
 * and lines with no letters at all, count as nothing said.
 */
export function isRealSpeech(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/[^a-z' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return false
  const ghosts = [
    'thank you',
    'thanks for watching',
    'you',
    'bye',
    'thank you for watching',
    'okay'
  ]
  return !ghosts.includes(t)
}
