import type { ReactNode } from 'react'

// Small building blocks shared by the setup and diary windows, in the portfolio's style.
// The look itself lives in theme.css (.btn, .chip, .choice, .tag ...).

export function Button(props: {
  kind?: 'paper' | 'gold' | 'ink' | 'quiet'
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
}): React.JSX.Element {
  const kind = props.kind ?? 'paper'
  return (
    <button
      disabled={props.disabled}
      onClick={props.onClick}
      className={`btn ${kind === 'paper' ? '' : `btn--${kind}`}`}
    >
      {props.children}
    </button>
  )
}

export function CheckIcon({ className = 'h-3 w-3' }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden>
      <path
        d="M3 8.5l3.2 3.2L13 4.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="square"
      />
    </svg>
  )
}

/** A toggle chip for multi-pick lists. */
export function Chip(props: {
  on: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled && !props.on}
      aria-pressed={props.on}
      className={`chip ${props.on ? 'is-on' : ''}`}
    >
      {props.on && <CheckIcon />}
      {props.children}
    </button>
  )
}

/** A selectable card for single-choice questions. */
export function Choice(props: {
  selected: boolean
  disabled?: boolean
  onClick?: () => void
  title: ReactNode
  detail?: ReactNode
  badge?: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      aria-pressed={props.selected}
      className={`choice ${props.selected ? 'is-on' : ''}`}
    >
      {/* The "Picked" tag sits on the top edge like a sticker, so the title keeps its room. */}
      {props.selected && <span className="tag tag--gold absolute -top-3 right-3">Picked</span>}
      <span className="flex w-full items-start justify-between gap-2">
        <span className="font-display text-[1.3rem] leading-none tracking-[0.02em] uppercase">
          {props.title}
        </span>
        {!props.selected && props.badge}
      </span>
      {props.detail && (
        <span className="mt-1.5 text-[0.84rem] leading-snug text-ink-2">{props.detail}</span>
      )}
      {props.children}
    </button>
  )
}

export function FieldLabel(props: { children: ReactNode; aside?: ReactNode }): React.JSX.Element {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-4">
      <span className="eyebrow">{props.children}</span>
      {props.aside && (
        <span className="text-[0.7rem] font-bold tracking-[0.1em] text-ink-3 uppercase">
          {props.aside}
        </span>
      )}
    </div>
  )
}

/** A note that explains why something is asked or how it is used. */
export function Note(props: { title?: string; children: ReactNode }): React.JSX.Element {
  return (
    <div className="panel flex gap-3 px-4 py-3 text-[0.86rem] leading-relaxed text-ink-2">
      <i className="diamond mt-1.5" aria-hidden />
      <p>
        {props.title && <span className="font-bold text-ink">{props.title} </span>}
        {props.children}
      </p>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }): React.JSX.Element {
  return <kbd className="key font-sans">{children}</kbd>
}
