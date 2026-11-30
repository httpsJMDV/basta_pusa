import { useCallback, useEffect, useRef, useState } from 'react'
import type { TalkOpen, TalkState } from '../../../shared/types'
import { record, type Recorder } from './recorder'

// The talk bar: a slim card above the cat in the portfolio's style. Voice: it listens, stops on
// its own, and shows what it heard and what the cat said back. Typing: an input with a mic button.

export function Talk(): React.JSX.Element {
  const [open, setOpen] = useState<TalkOpen>({
    mode: 'type',
    name: 'your cat',
    hotkey: 'Ctrl+Alt+M'
  })
  const [state, setState] = useState<TalkState>({ phase: 'ready' })
  const [level, setLevel] = useState(0)
  const [text, setText] = useState('')
  const recorder = useRef<Recorder | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const listen = useCallback(async (): Promise<void> => {
    recorder.current?.cancel()
    setState({ phase: 'listening' })
    setLevel(0)
    try {
      recorder.current = await record({
        onLevel: setLevel,
        onSpeech: () => {},
        onDone: (audio, why) => {
          recorder.current = null
          setLevel(0)
          if (audio) window.pusaTalk.sendAudio(audio.bytes, audio.mime)
          else if (why === 'cancelled') window.pusaTalk.nothing('cancel')
          else window.pusaTalk.nothing('silence')
        }
      })
    } catch {
      recorder.current = null
      window.pusaTalk.nothing('mic-error')
    }
  }, [])

  useEffect(() => {
    const offOpen = window.pusaTalk.onOpen((o) => {
      setOpen(o)
      setText('')
      if (o.mode === 'listen') void listen()
      else {
        setState({ phase: 'ready' })
        setTimeout(() => input.current?.focus(), 30)
      }
    })
    const offState = window.pusaTalk.onState(setState)
    const offStop = window.pusaTalk.onStop(() => recorder.current?.stop())
    return () => {
      offOpen()
      offState()
      offStop()
    }
  }, [listen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      recorder.current?.cancel()
      window.pusaTalk.close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const send = (): void => {
    const t = text.trim()
    if (!t) return
    window.pusaTalk.sendText(t)
    setText('')
  }

  const busy = state.phase === 'hearing' || state.phase === 'thinking'
  const listening = state.phase === 'listening'
  const Name = open.name

  return (
    <div className="p-3 pr-5">
      <div className="flex h-[58px] items-center gap-3 border-2 border-ink bg-paper px-3 shadow-[5px_5px_0_var(--color-gold)]">
        <button
          aria-label={listening ? 'Stop listening' : 'Speak'}
          onClick={() => (listening ? recorder.current?.stop() : void listen())}
          disabled={busy}
          className={`grid h-10 w-10 shrink-0 place-items-center border-2 border-ink ${
            listening ? 'bg-gold' : 'bg-card hover:bg-gold-pale'
          } disabled:opacity-40`}
        >
          {listening ? <Level level={level} /> : <MicIcon />}
        </button>

        <div className="min-w-0 flex-1">
          {listening ? (
            <Status label={`Listening to you…`} hint="Stops when you pause" />
          ) : state.phase === 'hearing' ? (
            <Status label="Hearing you…" running />
          ) : state.phase === 'thinking' ? (
            <Status label={`${Name} is thinking…`} running />
          ) : (
            <input
              ref={input}
              value={text}
              maxLength={300}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send()}
              placeholder={`Say something to ${Name}…`}
              className="w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3 focus-visible:outline-none"
            />
          )}
        </div>

        <kbd className="key shrink-0 font-sans text-ink-2">{open.hotkey}</kbd>
        <button
          aria-label="Close"
          onClick={() => {
            recorder.current?.cancel()
            window.pusaTalk.close()
          }}
          className="grid h-8 w-8 shrink-0 place-items-center text-ink-2 hover:text-ink"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2.2" />
          </svg>
        </button>
      </div>

      {state.phase === 'done' && (
        <div className="slide-in mt-3 flex items-center gap-2 overflow-hidden text-[13px]">
          <span className="tag shrink-0">You</span>
          <span className="truncate text-ink-2">“{state.heard}”</span>
          {state.reply && (
            <>
              <span className="shrink-0 text-ink-3">→</span>
              <span className="tag tag--gold shrink-0">{Name}</span>
              <span className="shrink-0 font-bold">“{state.reply}”</span>
            </>
          )}
          {state.kind === 'refused' && (
            <span className="shrink-0 text-[11px] font-bold tracking-[0.12em] text-ink-3 uppercase">
              not in the mood
            </span>
          )}
        </div>
      )}
      {state.phase === 'thinking' && (
        <div className="slide-in mt-3 flex items-center gap-2 text-[13px]">
          <span className="tag shrink-0">You</span>
          <span className="truncate text-ink-2">“{state.heard}”</span>
        </div>
      )}
      {state.phase === 'error' && (
        <div className="slide-in mt-3 text-[13px] font-semibold text-gold-deep">
          {state.message}
        </div>
      )}
    </div>
  )
}

function Status(props: { label: string; hint?: string; running?: boolean }): React.JSX.Element {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[13px] font-bold tracking-[0.1em] uppercase">{props.label}</span>
      {props.hint && (
        <span className="text-[11px] font-bold tracking-[0.12em] text-ink-3 uppercase">
          {props.hint}
        </span>
      )}
      {props.running && (
        <span className="h-1.5 w-24 overflow-hidden bg-paper-2">
          <span className="run block h-full w-1/3 bg-gold" />
        </span>
      )}
    </div>
  )
}

function Level({ level }: { level: number }): React.JSX.Element {
  const bars = [0.55, 1, 0.75]
  return (
    <span className="flex h-5 items-end gap-[3px]" aria-hidden>
      {bars.map((b, i) => (
        <span
          key={i}
          className="w-[4px] bg-ink transition-[height] duration-75"
          style={{ height: `${Math.max(18, Math.min(100, level * 100 * b + 18))}%` }}
        />
      ))}
    </span>
  )
}

function MicIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden>
      <rect x="5.5" y="1.5" width="5" height="8" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 7.5a5 5 0 0010 0M8 12.5v2.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}
