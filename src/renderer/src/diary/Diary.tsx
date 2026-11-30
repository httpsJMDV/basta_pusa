import { Fragment, useEffect, useState } from 'react'
import type { DiaryEntry, DiaryInfo, Mood } from '../../../shared/types'
import { PixelCat } from '../ui/PixelCat'

// The cat's diary: a list of entries on the left, the selected one on the right, with the
// numbers behind it. The cat writes one entry every three days.

const DAY_MS = 24 * 3_600_000

const MOOD_STYLE: Record<Mood, string> = {
  happy: 'bg-[#e8f4ec] text-[#2f7d57]',
  clingy: 'bg-[#fdeef0] text-[#b2445a]',
  playful: 'bg-[#fdf1e6] text-[#b85a17]',
  sleepy: 'bg-[#ecedf8] text-[#4d5299]',
  hungry: 'bg-[#fbf3df] text-[#93700f]',
  sulky: 'bg-[#efedf1] text-[#5b5463]',
  content: 'bg-[#eaf3f4] text-[#2d6f78]',
  bored: 'bg-[#f1efec] text-[#6b6474]',
  curious: 'bg-[#eef3fb] text-[#3a64a8]',
  grumpy: 'bg-[#f9ebe7] text-[#b3412e]'
}

const fmtDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const fmtFull = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})
const fmtTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

function range(e: DiaryEntry): string {
  return `${fmtDay.format(e.from)} – ${fmtDay.format(e.to)}`
}

function MoodBadge({ mood }: { mood: Mood }): React.JSX.Element {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-semibold capitalize ${MOOD_STYLE[mood]}`}
    >
      {mood}
    </span>
  )
}

/** The entry's text, with cat sounds in *asterisks* set apart. */
function Prose({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(/(\*[^*]{1,30}\*)/g)
  return (
    <p className="text-[17px] leading-[1.8] text-ink">
      {parts.map((part, i) =>
        /^\*[^*]+\*$/.test(part) ? (
          <em key={i} className="font-medium text-accent-strong">
            {part.slice(1, -1)}
          </em>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </p>
  )
}

export function Diary(): React.JSX.Element {
  const [info, setInfo] = useState<DiaryInfo | null>(null)
  // The time of the last load: render stays pure, and "next in" updates on each load and focus.
  const [now, setNow] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)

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

  if (!info) return <div className="h-full bg-canvas" />

  const entry = info.entries.find((e) => e.id === selected) ?? info.entries[0] ?? null

  const nextIn = info.nextAt === null ? null : Math.max(0, info.nextAt - now)

  return (
    <div className="flex h-full">
      <aside className="flex w-[320px] shrink-0 flex-col border-r border-line bg-surface">
        <header className="border-b border-line px-6 pt-6 pb-5">
          <div className="flex items-center gap-3">
            <div className="overflow-hidden rounded-[10px] bg-canvas-deep">
              <PixelCat anim="sit" scale={2} />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-[19px] leading-tight font-semibold">
                {info.name}&apos;s diary
              </h1>
              <p className="mt-0.5 text-[12.5px] text-muted">
                {info.entries.length} {info.entries.length === 1 ? 'entry' : 'entries'}
                {nextIn !== null && (
                  <>
                    {' '}
                    · next in{' '}
                    {nextIn < DAY_MS ? 'less than a day' : `${Math.ceil(nextIn / DAY_MS)} days`}
                  </>
                )}
              </p>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-3">
          {info.entries.length === 0 ? (
            <p className="px-3 py-4 text-[13px] leading-relaxed text-muted">No entries yet.</p>
          ) : (
            info.entries.map((e, i) => {
              const on = e.id === entry?.id
              return (
                <button
                  key={e.id}
                  onClick={() => setSelected(e.id)}
                  className={`relative mb-1 w-full rounded-[12px] px-4 py-3 text-left transition-colors ${
                    on ? 'bg-accent-soft' : 'hover:bg-canvas'
                  }`}
                >
                  {on && (
                    <span className="absolute top-3 bottom-3 left-0 w-[3px] rounded-full bg-accent" />
                  )}
                  <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium text-faint">
                    <span>
                      Entry {info.entries.length - i} · {range(e)}
                    </span>
                    <MoodBadge mood={e.mood} />
                  </div>
                  <div className="mt-1 truncate text-[14px] font-semibold">{e.title}</div>
                  <div className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted">
                    {e.text.replace(/\*/g, '')}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto bg-canvas">
        {entry ? (
          <Entry
            key={entry.id}
            entry={entry}
            number={info.entries.length - info.entries.indexOf(entry)}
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
    ['Treats', `${s.treats}`],
    ['Tossed', `${s.tosses}×`],
    ['Cursor catches', `${s.catches}`],
    ['Laser games', `${s.laserGames}`],
    ['You were active', `${s.activeHours} h`],
    ['Late nights', `${s.lateNightHours} h`]
  ]
  return (
    <article className="rise mx-auto max-w-[680px] px-10 pt-12 pb-16">
      <div className="text-[12px] font-semibold tracking-[0.1em] text-accent-strong uppercase">
        Entry {number}
        <span className="ml-2 font-medium tracking-normal text-faint normal-case">
          {fmtDay.format(entry.from)} – {fmtFull.format(entry.to)}
        </span>
      </div>
      <h2 className="mt-2 font-display text-[32px] leading-tight font-semibold tracking-[-0.015em]">
        {entry.title}
      </h2>
      <div className="mt-3 flex items-center gap-2.5 text-[12.5px] text-muted">
        <MoodBadge mood={entry.mood} />
        <span>
          Written by {name} on {fmtDay.format(entry.writtenAt)} at {fmtTime.format(entry.writtenAt)}
        </span>
      </div>

      <div className="mt-8">
        <Prose text={entry.text} />
      </div>

      <div className="mt-12 border-t border-line pt-8">
        <h3 className="text-[12px] font-semibold tracking-[0.1em] text-faint uppercase">
          Those days in numbers
        </h3>
        <div className="mt-4 grid grid-cols-4 gap-3">
          {numbers.map(([label, value]) => (
            <div
              key={label}
              className="rounded-[12px] border border-line bg-surface px-4 py-3 shadow-sm"
            >
              <div className="font-display text-[20px] font-semibold">{value}</div>
              <div className="mt-0.5 text-[12px] text-muted">{label}</div>
            </div>
          ))}
        </div>
        {s.topApps.length > 0 && (
          <div className="mt-6 rounded-[12px] border border-line bg-surface px-5 py-4 shadow-sm">
            <div className="text-[12.5px] font-semibold">Where your time went</div>
            <div className="mt-3 space-y-2.5">
              {s.topApps.map((a) => (
                <div key={a.app} className="flex items-center gap-3 text-[13px]">
                  <span className="w-28 shrink-0 truncate">{a.app}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-canvas-deep">
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${(a.hours / maxApp) * 100}%` }}
                    />
                  </span>
                  <span className="w-12 shrink-0 text-right text-muted">{a.hours} h</span>
                </div>
              ))}
            </div>
          </div>
        )}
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
    <div className="rise flex h-full flex-col items-center justify-center px-10 text-center">
      <div className="rounded-[16px] bg-canvas-deep px-6 pt-4">
        <PixelCat anim="sleep" scale={5} />
      </div>
      <h2 className="mt-6 font-display text-[24px] font-semibold">No entries yet</h2>
      <p className="mt-2 max-w-[420px] text-[14.5px] leading-relaxed text-muted">
        Every three days {info.name} writes one page about what you both got up to. The first page
        arrives on <span className="font-semibold text-ink">{fmtFull.format(next)}</span>.
      </p>
      <div className="mt-6 w-[280px]">
        <div className="h-1.5 overflow-hidden rounded-full bg-canvas-deep">
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${Math.max(4, done * 100)}%` }}
          />
        </div>
        <div className="mt-2 text-[12px] text-faint">Day {day} of 3</div>
      </div>
    </div>
  )
}
