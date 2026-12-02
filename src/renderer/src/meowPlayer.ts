import { soundsFor, type SoundCue, type SoundKind } from '../../shared/meowSounds'
import type { PetBundle, SoundSlot } from '../../shared/types'

// Cat sounds. Real recordings from the pet folder (pets/cat/sounds) come first: a random clip of
// the right kind, a little faster or slower each time so repeats never sound copied, rising at
// the end for a question. If a kind has no clip, it is made on the spot with Web Audio instead:
// a meow is a buzzy voice gliding while its vowel moves from "ee" to "ow" (two formant filters);
// a trill flutters; a purr is a low rumble; a hiss is filtered noise.

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
let clips: Partial<Record<SoundSlot, AudioBuffer[]>> = {}
/** The pet's voice settings (pets/<pet>/config.json "voice"). */
let petVoice = { pitch: 1, purrPitch: 1, volume: 1 }
/** JM's volume setting: 0.7 is how it always sounded, 1 a little louder, 0 silent. */
let master = 1

export function setVolume(v: number): void {
  master = Math.min(1, Math.max(0, v)) / 0.7
}
const lastPick: Partial<Record<SoundSlot, number>> = {}

/** Recordings are levelled to about -20 dB; this brings them in line with the made-up sounds. */
const CLIP_GAIN = 3.2

const SLOT_OF: Record<SoundKind, SoundSlot> = {
  meow: 'meow',
  mew: 'mew',
  trill: 'trill',
  purr: 'purr',
  hiss: 'hiss',
  mrr: 'trill', // a short, low trill
  chirp: 'chirp'
}

function audio(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function whiteNoise(ac: AudioContext): AudioBuffer {
  if (noise) return noise
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return noise
}

/** Decodes the pet's recordings. Any that fail are skipped (the made-up sound stands in). */
export async function loadSounds(bundle: PetBundle): Promise<void> {
  const ac = audio()
  const v = bundle.config.voice ?? {}
  petVoice = { pitch: v.pitch ?? 1, purrPitch: v.purrPitch ?? 1, volume: v.volume ?? 1 }
  const out: Partial<Record<SoundSlot, AudioBuffer[]>> = {}
  for (const [slot, files] of Object.entries(bundle.config.sounds ?? {}) as [
    SoundSlot,
    string[]
  ][]) {
    const list: AudioBuffer[] = []
    for (const file of files) {
      const bytes = bundle.sounds[file]
      if (!bytes) continue
      try {
        list.push(await ac.decodeAudioData(new Uint8Array(bytes).buffer))
      } catch {
        console.warn(`[sound] could not decode ${file}`)
      }
    }
    if (list.length > 0) out[slot] = list
  }
  clips = out
}

/** A random clip of a kind, never the same one twice in a row. */
function pick(slot: SoundSlot): AudioBuffer | null {
  const list = clips[slot]
  if (!list?.length) return null
  let i = Math.floor(Math.random() * list.length)
  if (list.length > 1 && i === lastPick[slot]) i = (i + 1) % list.length
  lastPick[slot] = i
  return list[i]
}

/** Plays the sounds for a speech bubble ("mrrp? MEOW!"), one after another. */
export function playSay(text: string, loudness = 0.18): void {
  const volume = loudness * master
  if (volume <= 0) return
  const cues = soundsFor(text)
  if (cues.length === 0) return
  const ac = audio()
  let t = ac.currentTime + 0.03
  for (const cue of cues) t = (playClip(ac, cue, t, volume) ?? play(ac, cue, t, volume)) + 0.12
}

/** Plays a recording for this cue and returns when it ends, or null when there is none. */
function playClip(ac: AudioContext, cue: SoundCue, t0: number, volume: number): number | null {
  const loud = cue.kind === 'meow' && cue.loud && clips.loud ? 'loud' : null
  const buf = pick(loud ?? SLOT_OF[cue.kind])
  if (!buf) return null
  const mrr = cue.kind === 'mrr'
  const pitch = cue.kind === 'purr' ? petVoice.purrPitch : petVoice.pitch
  const rate = pitch * (mrr ? 0.88 : 1) * (0.95 + Math.random() * 0.1)
  const length = mrr ? Math.min(0.5, buf.duration) : buf.duration
  const dur = length / rate
  const end = t0 + dur

  const src = ac.createBufferSource()
  src.buffer = buf
  src.playbackRate.setValueAtTime(rate, t0)
  if (cue.question) {
    src.playbackRate.setValueAtTime(rate, t0 + dur * 0.55)
    src.playbackRate.linearRampToValueAtTime(rate * 1.14, end)
  }
  // Shouted words are only a little louder: a small cat, not a yowling one.
  const vol = volume * CLIP_GAIN * petVoice.volume * (cue.loud ? 1.1 : 1) * (mrr ? 0.7 : 1)
  const out = ac.createGain()
  out.gain.setValueAtTime(vol, t0)
  if (mrr) {
    out.gain.setValueAtTime(vol, end - 0.08)
    out.gain.linearRampToValueAtTime(0, end)
  }
  src.connect(out).connect(ac.destination)
  src.start(t0, 0, length)
  return end
}

let purring: { src: AudioBufferSourceNode; gain: GainNode } | null = null

/** A soft purr loop while the cat is being stroked. It fades in and out. */
export function setPurring(on: boolean, sleepy: boolean, volume = 0.18): void {
  if (on === (purring !== null)) return
  const ac = audio()
  const now = ac.currentTime
  if (on) {
    const buf = pick(sleepy && clips.pettingSleepy ? 'pettingSleepy' : 'petting')
    if (!buf) return
    const src = ac.createBufferSource()
    src.buffer = buf
    src.loop = true
    src.playbackRate.value = petVoice.purrPitch
    const gain = ac.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(volume * master * CLIP_GAIN * petVoice.volume, now + 0.6)
    src.connect(gain).connect(ac.destination)
    src.start(now, Math.random() * buf.duration)
    purring = { src, gain }
  } else if (purring) {
    const { src, gain } = purring
    purring = null
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    gain.gain.linearRampToValueAtTime(0, now + 0.8)
    src.stop(now + 0.85)
  }
}

function play(ac: AudioContext, cue: SoundCue, t0: number, volume: number): number {
  const vol = volume * (cue.loud ? 1.5 : 1)
  switch (cue.kind) {
    case 'meow': {
      const dur = cue.loud ? 0.75 : 0.55
      const pitch: [number, number, number] = cue.question
        ? [500, 640, 820]
        : cue.loud
          ? [560, 900, 420]
          : [520, 780, 430]
      return voice(ac, t0, dur, pitch, [350, 2200], [760, 1150], vol, 0)
    }
    case 'mew': {
      const pitch: [number, number, number] = cue.question ? [780, 900, 1080] : [820, 1000, 760]
      return voice(ac, t0, 0.28, pitch, [480, 2100], [560, 1800], vol * 0.9, 0)
    }
    case 'trill': {
      const pitch: [number, number, number] = cue.question ? [470, 560, 760] : [480, 640, 600]
      return voice(ac, t0, 0.32, pitch, [420, 1600], [560, 1400], vol, 28)
    }
    case 'chirp':
      return voice(ac, t0, 0.16, [700, 1000, 900], [480, 2100], [560, 1800], vol * 0.8, 30)
    case 'mrr':
      return voice(ac, t0, 0.26, [300, 340, 280], [380, 1100], [400, 1000], vol * 0.8, 22)
    case 'purr':
      return rumble(ac, t0, 1.1, vol * 1.6)
    case 'hiss':
      return hiss(ac, t0, cue.loud ? 0.8 : 0.55, vol * 0.9)
  }
}

/** A short voiced sound: a sawtooth through two moving formants, with an optional flutter. */
function voice(
  ac: AudioContext,
  t0: number,
  dur: number,
  [p0, p1, p2]: [number, number, number],
  [f1a, f2a]: [number, number],
  [f1b, f2b]: [number, number],
  vol: number,
  flutterHz: number
): number {
  const end = t0 + dur
  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(p0, t0)
  osc.frequency.linearRampToValueAtTime(p1, t0 + dur * 0.35)
  osc.frequency.linearRampToValueAtTime(p2, end)

  // A little vibrato makes it sound alive rather than electronic.
  const vib = ac.createOscillator()
  const vibDepth = ac.createGain()
  vib.frequency.value = 6
  vibDepth.gain.value = p1 * 0.02
  vib.connect(vibDepth).connect(osc.frequency)

  const out = ac.createGain()
  out.gain.setValueAtTime(0.0001, t0)
  out.gain.exponentialRampToValueAtTime(vol, t0 + 0.04)
  out.gain.setValueAtTime(vol * 0.85, t0 + dur * 0.7)
  out.gain.exponentialRampToValueAtTime(0.0001, end)

  for (const [a, b, q, level] of [
    [f1a, f1b, 6, 1],
    [f2a, f2b, 9, 0.55]
  ] as const) {
    const formant = ac.createBiquadFilter()
    formant.type = 'bandpass'
    formant.Q.value = q
    formant.frequency.setValueAtTime(a, t0)
    formant.frequency.linearRampToValueAtTime(b, end)
    const g = ac.createGain()
    g.gain.value = level
    osc.connect(formant).connect(g).connect(out)
  }

  let last: AudioNode = out
  if (flutterHz > 0) {
    // A rolled "rr": the loudness flutters quickly.
    const flutter = ac.createGain()
    flutter.gain.value = 0.6
    const lfo = ac.createOscillator()
    const depth = ac.createGain()
    lfo.type = 'square'
    lfo.frequency.value = flutterHz
    depth.gain.value = 0.4
    lfo.connect(depth).connect(flutter.gain)
    out.connect(flutter)
    last = flutter
    lfo.start(t0)
    lfo.stop(end + 0.05)
  }
  last.connect(ac.destination)
  osc.start(t0)
  vib.start(t0)
  osc.stop(end + 0.05)
  vib.stop(end + 0.05)
  return end
}

function rumble(ac: AudioContext, t0: number, dur: number, vol: number): number {
  const src = ac.createBufferSource()
  src.buffer = whiteNoise(ac)
  src.loop = true
  const low = ac.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 180
  const pulse = ac.createGain()
  pulse.gain.value = 0.5
  const lfo = ac.createOscillator()
  const depth = ac.createGain()
  lfo.frequency.value = 24 // a purr's rhythm
  depth.gain.value = 0.5
  lfo.connect(depth).connect(pulse.gain)
  const out = ac.createGain()
  out.gain.setValueAtTime(0.0001, t0)
  out.gain.exponentialRampToValueAtTime(vol, t0 + 0.15)
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(low).connect(pulse).connect(out).connect(ac.destination)
  src.start(t0)
  lfo.start(t0)
  src.stop(t0 + dur + 0.05)
  lfo.stop(t0 + dur + 0.05)
  return t0 + dur
}

function hiss(ac: AudioContext, t0: number, dur: number, vol: number): number {
  const src = ac.createBufferSource()
  src.buffer = whiteNoise(ac)
  const high = ac.createBiquadFilter()
  high.type = 'highpass'
  high.frequency.value = 2400
  const band = ac.createBiquadFilter()
  band.type = 'peaking'
  band.frequency.value = 5200
  band.gain.value = 8
  const out = ac.createGain()
  out.gain.setValueAtTime(0.0001, t0)
  out.gain.exponentialRampToValueAtTime(vol, t0 + 0.02)
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(high).connect(band).connect(out).connect(ac.destination)
  src.start(t0)
  src.stop(t0 + dur + 0.05)
  return t0 + dur
}
