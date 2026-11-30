import type { ReactNode } from 'react'

// Small building blocks shared by the setup and diary windows.

export function Button(props: {
  kind?: 'primary' | 'accent' | 'secondary' | 'ghost'
  disabled?: boolean
  onClick?: () => void
  children: ReactNode
  className?: string
}): React.JSX.Element {
  const kind = props.kind ?? 'primary'
  const look = {
    primary: 'bg-ink text-white hover:bg-[#2d2833] shadow-sm',
    accent: 'bg-accent text-white hover:bg-[#d06d22] shadow-sm',
    secondary: 'border border-line-strong bg-surface text-ink hover:border-faint shadow-sm',
    ghost: 'text-muted hover:bg-canvas-deep hover:text-ink'
  }[kind]
  return (
    <button
      disabled={props.disabled}
      onClick={props.onClick}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${look} ${props.className ?? ''}`}
    >
      {props.children}
    </button>
  )
}

export function CheckIcon({
  className = 'h-3.5 w-3.5'
}: {
  className?: string
}): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" aria-hidden>
      <path
        d="M3.5 8.5l3 3 6-7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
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
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        props.on
          ? 'border-accent bg-accent-soft font-semibold text-accent-strong'
          : 'border-line bg-surface text-ink hover:border-line-strong'
      }`}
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
      className={`relative flex w-full flex-col items-start rounded-[14px] border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        props.selected
          ? 'border-accent bg-accent-soft ring-1 ring-accent'
          : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-[14.5px] font-semibold">{props.title}</span>
        {props.selected ? (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white">
            <CheckIcon className="h-3 w-3" />
          </span>
        ) : (
          props.badge
        )}
      </span>
      {props.detail && (
        <span className="mt-1 text-[13px] leading-snug text-muted">{props.detail}</span>
      )}
      {props.children}
    </button>
  )
}

export function FieldLabel(props: { children: ReactNode; aside?: ReactNode }): React.JSX.Element {
  return (
    <div className="mb-2 flex items-baseline justify-between">
      <span className="text-[13px] font-semibold text-ink">{props.children}</span>
      {props.aside && <span className="text-[12px] text-faint">{props.aside}</span>}
    </div>
  )
}

export const inputClass =
  'w-full rounded-[10px] border border-line bg-surface px-3.5 text-[14.5px] text-ink shadow-sm outline-none transition-colors placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/20'

/** A soft note that explains why something is asked or how it is used. */
export function Note(props: { title?: string; children: ReactNode }): React.JSX.Element {
  return (
    <div className="flex gap-3 rounded-[12px] border border-line bg-canvas-deep/60 px-4 py-3 text-[13px] leading-relaxed text-muted">
      <svg
        viewBox="0 0 16 16"
        className="mt-0.5 h-4 w-4 shrink-0 text-faint"
        fill="none"
        aria-hidden
      >
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M8 7v4M8 4.8v.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <p>
        {props.title && <span className="font-semibold text-ink">{props.title} </span>}
        {props.children}
      </p>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <kbd className="rounded-[5px] border border-line-strong bg-surface px-1.5 py-px font-sans text-[11px] font-semibold text-muted shadow-[0_1px_0_var(--color-line-strong)]">
      {children}
    </kbd>
  )
}
