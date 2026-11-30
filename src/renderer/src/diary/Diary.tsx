import { Fragment, useEffect, useState } from 'react'
import type { DiaryEntry, DiaryInfo } from '../../../shared/types'
import { PixelCat } from '../ui/PixelCat'

// The cat's diary, in the portfolio's style: the entries on the left like a menu (the open
// one on a gold bar), the open entry on the right with its numbers underneath. The cat writes
// one entry every three days.

const DAY_MS = 24 * 3_600_000

const fmtDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const fmtFull = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})
const fmtTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

const pad = (n: number): string => String(n).padStart(2, '0')

/** The entry's text, with cat sounds in *asterisks* on a gold highlighter. */
function Prose({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(/(\*[^*]{1,30}\*)/g)
  return (
    <p className="text-[1.08rem] leading-[1.85] text-ink">
      {parts.map((part, i) =>
        /^\*[^*]+\*$/.test(part) ? (
          <span
            key={i}
            className="bg-[linear-gradient(transparent_55%,var(--color-gold-pale)_55%)] px-0.5 font-bold italic"
          >
            {part.slice(1, -1)}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </p>
  )
}

export function Diary(): React.JSX.Element {
  const [info, setInfo] = useState<DiaryInfo | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // The time of the last load: render stays pure, and "next in" updates on each load and focus.
  const [now, setNow] = useState(0)

  useEffect(() => {
    const load = (): void =>
      void window.pusaDiary.load().then((i) => {
        setInfo(i)
        setNow(Date.now())
        setSelected((s) => s ?? i.entries[0]?.id ?? null)
      })
    load()
    const off = window.pusaDiary.onChange(() => {
      setSelected(null) // jump to the newest entry
      load()
    })
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
  }, [])

  if (!info) return <div className="h-full" />

  const entry = info.entries.find((e) => e.id === selected) ?? info.entries[0] ?? null
  const nextIn = info.nextAt === null ? null : Math.max(0, info.nextAt - now)
  const total = info.entries.length

  return (
    <div className="flex h-full">
      {/* ---------- left: the entries, like a menu ---------- */}
      <aside className="relative flex w-[340px] shrink-0 flex-col overflow-hidden bg-gold">
        <div className="halftone absolute right-0 bottom-0 h-1/2 w-full [mask-image:radial-gradient(ellipse_at_100%_100%,#000_0%,transparent_70%)]" />
        <header className="relative z-10 px-7 pt-7 pb-5">
          <div className="flex items-end gap-4">
            <div className="bg-paper p-1.5 [filter:drop-shadow(5px_5px_0_#16140f)]">
              <PixelCat anim="sit" scale={2} />
            </div>
            <div className="min-w-0">
              <span className="tag">Diary</span>
              <h1 className="mt-2 truncate font-display text-[2.1rem] leading-none tracking-[0.02em] uppercase">
                {info.name}
              </h1>
            </div>
          </div>
          <p className="mt-4 text-[0.7rem] font-bold tracking-[0.14em] text-ink/75 uppercase">
            {total} {total === 1 ? 'entry' : 'entries'}
            {nextIn !== null && (
              <>
                {' '}
                · next in{' '}
                {nextIn < DAY_MS ? 'less than a day' : `${Math.ceil(nextIn / DAY_MS)} days`}
              </>
            )}
          </p>
        </header>

        <nav className="relative z-10 flex-1 overflow-y-auto border-t-2 border-ink px-4 py-4">
          {total === 0 ? (
            <p className="px-3 text-[0.85rem] leading-relaxed text-ink/80">
              No entries yet. The first one arrives after three days together.
            </p>
          ) : (
            info.entries.map((e, i) => {
              const on = e.id === entry?.id
              const number = total - i
              return (
                <button
                  key={e.id}
                  onClick={() => setSelected(e.id)}
                  className={`relative mb-2 block w-full px-4 py-3 text-left transition-transform ${
                    on
                      ? 'bg-paper [filter:drop-shadow(5px_5px_0_#16140f)]'
                      : 'hover:translate-x-1 hover:bg-paper/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tag">Entry {pad(number)}</span>
                    <span className="text-[0.66rem] font-bold tracking-[0.12em] text-ink/70 uppercase">
                      {fmtDay.format(e.from)} – {fmtDay.format(e.to)}
                    </span>
                  </div>
                  <div className="mt-2 font-display text-[1.25rem] leading-tight tracking-[0.02em] uppercase">
                    {e.title}
                  </div>
                  <div className="mt-1 line-clamp-2 text-[0.8rem] leading-snug text-ink/75">
                    {e.text.replace(/\*/g, '')}
                  </div>
                </button>
              )
            })
          )}
        </nav>
      </aside>

      {/* ---------- right: the open entry ---------- */}
      <main className="relative min-w-0 flex-1 overflow-y-auto">
        {entry ? (
          <Entry
            key={entry.id}
            entry={entry}
            number={total - info.entries.indexOf(entry)}
            name={info.name}
          />
        ) : (
          <Empty info={info} now={now} />
        )}
      </main>
    </div>
  )
}

function Entry({
  entry,
  number,
  name
}: {
  entry: DiaryEntry
  number: number
  name: string
}): React.JSX.Element {
  const s = entry.stats
  const maxApp = Math.max(...s.topApps.map((a) => a.hours), 0.1)
  const numbers: [string, string][] = [
    ['Petted', `${s.pets}×`],
    ['Fed', `${s.feeds}×`],
    ['Talks', `${s.talks ?? 0}`],
    ['Tossed', `${s.tosses}×`],
    ['Cursor catches', `${s.catches}`],
    ['Laser games', `${s.laserGames}`],
    ['You were on', `${s.activeHours} h`],
    ['After midnight', `${s.lateNightHours} h`]
  ]
  return (
    <article className="relative mx-auto max-w-[720px] px-12 pt-12 pb-16">
      {/* Giant outlined entry number behind the title, like the portfolio's menu details. */}
      <span className="pointer-events-none absolute top-2 right-8 font-display text-[11rem] leading-none text-transparent select-none [-webkit-text-stroke:2px_rgba(201,161,63,0.45)]">
        {pad(number)}
      </span>

      <div className="slide-in relative">
        <span className="eyebrow">
          Entry {pad(number)} · {fmtDay.format(entry.from)} – {fmtFull.format(entry.to)}
        </span>
        <h2 className="title mt-3 text-[3rem]">
          <span>{entry.title}</span>
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="tag">Feeling {entry.mood}</span>
          <span className="text-[0.7rem] font-bold tracking-[0.14em] text-ink-2 uppercase">
            Written by {name} · {fmtDay.format(entry.writtenAt)}, {fmtTime.format(entry.writtenAt)}
          </span>
        </div>

        <div className="mt-8 border-l-[3px] border-gold pl-6">
          <Prose text={entry.text} />
        </div>

        <section className="mt-12">
          <h3 className="block-title">Those days in numbers</h3>
          <div className="mt-5 grid grid-cols-4 gap-3">
            {numbers.map(([label, value]) => (
              <div key={label} className="panel px-4 py-3">
                <span className="eyebrow text-[0.6rem]">{label}</span>
                <div className="mt-1 font-display text-[1.7rem] leading-none">{value}</div>
              </div>
            ))}
          </div>
          {s.topApps.length > 0 && (
            <div className="panel mt-4 px-5 py-4">
              <span className="eyebrow">Where your time went</span>
              <div className="mt-3 space-y-3">
                {s.topApps.map((a) => (
                  <div key={a.app} className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3">
                    <span className="tag w-fit max-w-full truncate">{a.app}</span>
                    <span className="h-3 border-[1.5px] border-ink bg-card">
                      <span
                        className="block h-full bg-gold"
                        style={{ width: `${(a.hours / maxApp) * 100}%` }}
                      />
                    </span>
                    <span className="text-right font-display text-[1.05rem]">{a.hours} h</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </article>
  )
}

function Empty({ info, now }: { info: DiaryInfo; now: number }): React.JSX.Element {
  const start = info.adoptedAt ?? now
  const next = info.nextAt ?? start + 3 * DAY_MS
  const done = Math.min(1, Math.max(0, (now - start) / (next - start)))
  const day = Math.min(3, Math.floor((now - start) / DAY_MS) + 1)
  return (
    <div className="slide-in flex h-full flex-col items-start justify-center px-14">
      <div className="[filter:drop-shadow(10px_8px_0_#c9a13f)]">
        <PixelCat anim="sleep" scale={5} />
      </div>
      <span className="eyebrow mt-8">Day {day} of 3</span>
      <h2 className="title mt-3 text-[3rem]">
        <span>No entries yet</span>
      </h2>
      <p className="lede mt-5 max-w-[440px]">
        Every three days {info.name} writes one page about what you both got up to. The first page
        arrives on <span className="font-bold text-ink">{fmtFull.format(next)}</span>.
      </p>
      <div className="mt-7 h-3 w-[320px] border-2 border-ink bg-card">
        <div className="h-full bg-gold" style={{ width: `${Math.max(4, done * 100)}%` }} />
      </div>
    </div>
  )
}
