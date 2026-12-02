// Which sounds to play for a speech bubble: one per cat word, at most three, so the cat is
// heard but never noisy. The overlay turns each into synthesised audio.

export type SoundKind = 'meow' | 'mew' | 'trill' | 'purr' | 'hiss' | 'mrr' | 'chirp'

export interface SoundCue {
  kind: SoundKind
  /** Written in CAPS: louder and longer. */
  loud: boolean
  /** Ends in "?": rises at the end. */
  question: boolean
}

const MAX_CUES = 3

export function soundsFor(text: string): SoundCue[] {
  const cues: SoundCue[] = []
  for (const m of text.matchAll(/([A-Za-z]+)([?!.~]*)/g)) {
    const word = m[1]
    const lower = word.toLowerCase()
    const kind = kindOf(lower)
    if (!kind) continue
    cues.push({
      kind,
      loud: word.length > 1 && word === word.toUpperCase(),
      question: m[2].includes('?')
    })
    if (cues.length >= MAX_CUES) break
  }
  return cues
}

function kindOf(w: string): SoundKind | null {
  if (/^z+$/.test(w)) return null // snoring is shown, not heard
  if (/^b+r+[rp]*t*$/.test(w)) return 'chirp' // "brrp!": the happy little chirp
  if (/^p+u*r+t*$/.test(w)) return 'purr'
  if (/^h+i*s+$/.test(w)) return 'hiss'
  if (/^(hm+p*h*|e+h+)$/.test(w)) return 'mrr'
  if (/^mr+[aeiou]*[pwh]*$/.test(w) && !/^mr+[aeiou]+w/.test(w)) return 'trill'
  if (/^(mew+|nya+n*|ny+a+[ahn]*)$/.test(w)) return 'mew'
  if (/^m/.test(w)) return 'meow'
  return null
}
