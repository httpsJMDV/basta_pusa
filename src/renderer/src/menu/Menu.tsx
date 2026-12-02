import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ACHIEVEMENTS, progress } from '../../../shared/achievements'
import { FOODS, FOOD_LABELS, GIVABLE } from '../../../shared/items'
import { BASE_SKINS } from '../../../shared/skins'
import { MISCHIEF_LEVELS, REMINDER_MINUTES } from '../../../shared/types'
import type { MenuAction, MenuCommand, MenuData } from '../../../shared/types'

// The cat's menu: a card in the portfolio's style (paper, ink, a gold hard shadow). The main
// page has everything to do with the cat; a second page shows its skins and achievements, and a
// third the app's settings.

export function Menu(): React.JSX.Element {
  const [data, setData] = useState<MenuData | null>(null)
  // Developers can open it on another page (#settings, #skins) to look at it.
  const [page, setPage] = useState<'main' | 'skins' | 'settings'>(() =>
    location.hash === '#settings' ? 'settings' : location.hash === '#skins' ? 'skins' : 'main'
  )
  const card = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    void window.pusaMenu.data().then(setData)
  }, [])

  useEffect(() => {
    load()
    return window.pusaMenu.onOpen(() => {
      setPage('main')
      load()
    })
  }, [load])

  // The window fits the card.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const tell = (): void => window.pusaMenu.size(Math.ceil(el.getBoundingClientRect().height) + 24)
    tell()
    const ro = new ResizeObserver(tell)
    ro.observe(el)
    return () => ro.disconnect()
  }, [data, page])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.pusaMenu.close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!data) return <div ref={card} />

  /** Do something and close the menu. */
  const act = (a: MenuAction): void => window.pusaMenu.act(a)
  /** Change a setting and stay open, showing the change. */
  const toggle = (a: MenuAction): void => {
    window.pusaMenu.act(a)
    setTimeout(load, 60)
  }
  const command = (c: MenuCommand): void => act({ do: 'command', command: c })

  return (
    <div className="p-3 pr-4 pb-4 select-none">
      <div
        ref={card}
        className="w-[330px] border-2 border-ink bg-paper text-ink shadow-[5px_5px_0_var(--color-gold)]"
      >
        {page === 'main' ? (
          <Main
            data={data}
            act={act}
            toggle={toggle}
            command={command}
            toSkins={() => setPage('skins')}
            toSettings={() => setPage('settings')}
          />
        ) : page === 'skins' ? (
          <Skins data={data} toggle={toggle} back={() => setPage('main')} />
        ) : (
          <SettingsPage data={data} act={act} toggle={toggle} back={() => setPage('main')} />
        )}
      </div>
    </div>
  )
}

function Main(props: {
  data: MenuData
  act: (a: MenuAction) => void
  toggle: (a: MenuAction) => void
  command: (c: MenuCommand) => void
  toSkins: () => void
  toSettings: () => void
}): React.JSX.Element {
  const { data: d, act, toggle, command } = props
  const mess = messLine(d)
  const earned = ACHIEVEMENTS.filter((a) => d.achievements.earned[a.id]).length
  return (
    <>
      {/* Who, and how it is doing. */}
      <div className="border-b-2 border-ink px-4 pt-3 pb-3">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Your cat</span>
          <span className="tag tag--gold">{d.mood}</span>
        </div>
        <div className="mt-1 truncate font-display text-[28px] leading-none tracking-wide uppercase">
          {d.name}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <Meter label="Fed" value={100 - d.stats.hunger} />
          <Meter label="Energy" value={d.stats.energy} />
          <Meter label="Love" value={d.stats.affection} />
        </div>
        <div className="mt-2 text-[11px] font-semibold text-ink-3">{d.mind}</div>
      </div>

      {/* Something knocked over and not put back yet: one click brings it all back. */}
      {mess && (
        <div className="flex items-center justify-between gap-3 border-b-2 border-ink bg-gold-pale px-4 py-2">
          <span className="text-[12px] leading-snug font-bold">{mess}</span>
          <button
            onClick={() => act({ do: 'bringBack' })}
            className="shrink-0 border-2 border-ink bg-ink px-2 py-[3px] text-[11px] font-bold text-paper hover:bg-ink-2"
          >
            Bring back
          </button>
        </div>
      )}

      <div className="space-y-3 px-4 py-3">
        <button
          onClick={() => act({ do: 'talk' })}
          className="flex w-full items-center justify-between border-2 border-ink bg-ink px-3 py-2 text-left text-[13px] font-bold text-paper hover:bg-ink-2"
        >
          <span>Talk to {d.name}…</span>
          <kbd className="font-sans text-[11px] text-gold-pale">{d.hotkey}</kbd>
        </button>

        <Row label="Care">
          <Chip onClick={() => command('come')}>Come here</Chip>
          <Chip onClick={() => command('treat')}>Treat</Chip>
          <Chip onClick={() => command('water')}>Water</Chip>
          <Chip on={d.laser} onClick={() => command('laser')}>
            Laser
          </Chip>
        </Row>
        <Row label="Feed">
          <Chip onClick={() => command('feed')}>Surprise</Chip>
          {FOODS.map((f) => (
            <Chip key={f} onClick={() => act({ do: 'feed', food: f })}>
              {FOOD_LABELS[f]}
            </Chip>
          ))}
        </Row>
        <Row label="Give">
          {GIVABLE.map((g) => (
            <Chip key={g.kind} onClick={() => act({ do: 'give', kind: g.kind })}>
              {short(g.label)}
            </Chip>
          ))}
        </Row>
        <Row label="Size">
          {(['small', 'medium', 'large'] as const).map((s) => (
            <Chip key={s} on={d.size === s} onClick={() => toggle({ do: 'size', size: s })}>
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </Chip>
          ))}
        </Row>
        <Row label="Do">
          <Chip onClick={() => command('sit')}>Sit</Chip>
          <Chip onClick={() => command('walk')}>Walk</Chip>
          <Chip onClick={() => command('sleep')}>Sleep</Chip>
          <Chip onClick={() => command('roll')}>Roll over</Chip>
          <Chip onClick={() => command('dance')}>Dance</Chip>
          <Chip onClick={() => command('away')}>Go away</Chip>
        </Row>
      </div>

      <div className="border-t-2 border-ink">
        <Line onClick={props.toSkins} right={`${earned}/${ACHIEVEMENTS.length} ›`}>
          Skins &amp; achievements
        </Line>
        <Line onClick={() => act({ do: 'diary' })} disabled={!d.hasProfile} right="›">
          Read {d.name}&apos;s diary
        </Line>
        <Line onClick={() => act({ do: 'setup' })} right="›">
          {d.hasProfile ? 'Pet settings' : 'Meet your pet'}
        </Line>
        <Line onClick={props.toSettings} right="›">
          App settings
        </Line>
      </div>

      <div className="grid grid-cols-3 border-t-2 border-ink">
        <Switch
          label="Sounds"
          on={d.sounds}
          onClick={() => toggle({ do: 'sounds', on: !d.sounds })}
        />
        <Switch
          label="Mischief"
          on={d.mischief}
          onClick={() => toggle({ do: 'mischief', on: !d.mischief })}
        />
        <Switch
          label="Hidden"
          on={d.hidden}
          onClick={() => toggle({ do: 'hidden', on: !d.hidden })}
        />
      </div>

      {d.dev && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t-2 border-dashed border-ink-3 px-4 py-2 text-[11px] font-semibold text-ink-3">
          <span className="tracking-[0.12em] uppercase">Dev</span>
          <button className="hover:text-ink" onClick={() => act({ do: 'think' })}>
            Think now
          </button>
          <button className="hover:text-ink" onClick={() => act({ do: 'writeDiary' })}>
            Write diary
          </button>
          <button className="hover:text-ink" onClick={() => act({ do: 'empty' })}>
            Quota out 2 min
          </button>
          <button className="hover:text-ink" onClick={() => act({ do: 'devtools' })}>
            Dev tools
          </button>
        </div>
      )}

      <button
        onClick={() => act({ do: 'quit' })}
        className="block w-full border-t-2 border-ink px-4 py-2 text-left text-[12px] font-bold tracking-[0.12em] text-ink-2 uppercase hover:bg-gold-pale"
      >
        Quit
      </button>
    </>
  )
}

function Skins(props: {
  data: MenuData
  toggle: (a: MenuAction) => void
  back: () => void
}): React.JSX.Element {
  const { data: d, toggle } = props
  const pick = (id: string): void => toggle({ do: 'skin', skin: id })
  const earned = ACHIEVEMENTS.filter((a) => d.achievements.earned[a.id]).length
  return (
    <>
      <div className="flex items-center gap-3 border-b-2 border-ink px-4 py-3">
        <button
          onClick={props.back}
          aria-label="Back"
          className="grid h-7 w-7 place-items-center border-2 border-ink bg-card text-[14px] font-bold hover:bg-gold-pale"
        >
          ‹
        </button>
        <div>
          <div className="eyebrow">Skins</div>
          <div className="font-display text-[20px] leading-none tracking-wide uppercase">
            {earned} of {ACHIEVEMENTS.length} earned
          </div>
        </div>
      </div>

      <div className="px-4 pt-3">
        <div className="mb-1.5 text-[10px] font-bold tracking-[0.14em] text-ink-3 uppercase">
          Always there
        </div>
        <div className="flex flex-wrap gap-1.5">
          {BASE_SKINS.map((s) => (
            <Chip key={s.id} on={d.skin === s.id} onClick={() => pick(s.id)}>
              {s.label.replace(/ \(.*\)$/, '')}
            </Chip>
          ))}
        </div>
      </div>

      <div className="mt-3 mb-1 px-4 text-[10px] font-bold tracking-[0.14em] text-ink-3 uppercase">
        Earned by {d.name} alone
      </div>
      <div className="max-h-[330px] overflow-y-auto px-4 pb-3">
        {ACHIEVEMENTS.map((a) => {
          const have = progress(d.achievements, a)
          const won = Boolean(d.achievements.earned[a.id])
          const on = d.skin === a.skin
          return (
            <button
              key={a.id}
              disabled={!won}
              onClick={() => pick(a.skin)}
              className={`mb-1.5 block w-full border-2 px-2.5 py-1.5 text-left ${
                on
                  ? 'border-ink bg-gold-pale'
                  : won
                    ? 'border-ink bg-card hover:bg-gold-pale'
                    : 'border-rule bg-paper-2'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-bold">
                  {won ? null : <PixelLock />}
                  {a.skinLabel}
                </span>
                <span className="text-[10px] font-bold tracking-[0.12em] text-gold-deep uppercase">
                  {a.title}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="flex-1 truncate text-[11px] text-ink-2">{a.how}</span>
                <span className="text-[10px] font-bold text-ink-3">
                  {won ? (on ? 'Wearing' : 'Wear it') : `${have}/${a.goal}`}
                </span>
              </div>
              {!won && (
                <div className="mt-1 h-1 bg-paper">
                  <div className="h-full bg-gold" style={{ width: `${(have / a.goal) * 100}%` }} />
                </div>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}

const MISCHIEF_HINT = {
  off: 'Leaves your windows and videos alone.',
  rare: 'Now and then, when it is bored.',
  normal: 'A cat being a cat.',
  chaos: 'Keep an eye on your windows.'
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** "Mochi knocked down 2 windows and paused your video", or null when all is in its place. */
function messLine(d: MenuData): string | null {
  const w = d.mess.windows
  const parts = [
    w > 0 ? `knocked down ${w === 1 ? 'a window' : `${w} windows`}` : '',
    d.mess.video ? 'paused your video' : ''
  ].filter(Boolean)
  return parts.length ? `${d.name} ${parts.join(' and ')}` : null
}

function SettingsPage(props: {
  data: MenuData
  act: (a: MenuAction) => void
  toggle: (a: MenuAction) => void
  back: () => void
}): React.JSX.Element {
  const { data: d, act, toggle } = props
  const [volume, setVolume] = useState(Math.round(d.volume * 100))
  const [month, setMonth] = useState(d.birthday ? Number(d.birthday.slice(0, 2)) : 0)
  const [day, setDay] = useState(d.birthday ? Number(d.birthday.slice(3)) : 0)
  const level = d.mischief ? d.mischiefLevel : 'off'
  /** The volume is sent when JM lets go of the slider (the cat mews at the new volume). */
  const sendVolume = (): void => act({ do: 'volume', value: volume / 100 })
  const setBirthday = (m: number, dd: number): void => {
    setMonth(m)
    setDay(dd)
    if (m && dd)
      toggle({
        do: 'birthday',
        date: `${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
      })
    else if (!m && !dd) toggle({ do: 'birthday', date: null })
  }
  const select =
    'border-2 border-ink bg-card px-1.5 py-[3px] text-[12px] font-bold outline-none focus:bg-gold-pale'
  return (
    <>
      <div className="flex items-center gap-3 border-b-2 border-ink px-4 py-3">
        <button
          onClick={props.back}
          aria-label="Back"
          className="grid h-7 w-7 place-items-center border-2 border-ink bg-card text-[14px] font-bold hover:bg-gold-pale"
        >
          ‹
        </button>
        <div className="flex-1">
          <div className="eyebrow">App settings</div>
          <div className="font-display text-[20px] leading-none tracking-wide uppercase">Pusa</div>
        </div>
        <span className="tag">v{d.version}</span>
      </div>

      <div className="max-h-[540px] overflow-y-auto">
        <Section title="Sound">
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              aria-label="Volume"
              disabled={!d.sounds}
              onChange={(e) => setVolume(Number(e.target.value))}
              onPointerUp={sendVolume}
              onKeyUp={sendVolume}
              className="pixel-range flex-1 disabled:opacity-40"
              style={{ '--fill': `${volume}%` } as React.CSSProperties}
            />
            <span className="w-9 text-right font-display text-[16px] leading-none">{volume}%</span>
          </div>
          <div className="mt-2.5 space-y-1.5">
            <Toggle
              label="Sounds"
              on={d.sounds}
              onClick={() => toggle({ do: 'sounds', on: !d.sounds })}
            />
            <Toggle
              label="Quiet at night"
              note="10 pm – 7 am"
              on={d.quietNights}
              onClick={() => toggle({ do: 'quiet', on: !d.quietNights })}
            />
          </div>
        </Section>

        <Section title="Mischief" hint={MISCHIEF_HINT[level]}>
          <div className="flex flex-wrap gap-1.5">
            {(['off', ...MISCHIEF_LEVELS] as const).map((l) => (
              <Chip
                key={l}
                on={level === l}
                onClick={() => toggle({ do: 'mischiefLevel', level: l })}
              >
                {l.charAt(0).toUpperCase() + l.slice(1)}
              </Chip>
            ))}
          </div>
        </Section>

        <Section
          title="Break reminders"
          hint={
            d.reminders
              ? `${d.name} comes over after ${d.reminderMinutes} minutes at the PC without a break.`
              : 'No reminders to take a break.'
          }
        >
          <div className="flex flex-wrap gap-1.5">
            <Chip on={!d.reminders} onClick={() => toggle({ do: 'reminders', on: false })}>
              Off
            </Chip>
            {REMINDER_MINUTES.map((m) => (
              <Chip
                key={m}
                on={d.reminders && d.reminderMinutes === m}
                onClick={() => toggle({ do: 'reminderMinutes', minutes: m })}
              >
                {m} min
              </Chip>
            ))}
          </div>
        </Section>

        <Section
          title="Presentations & screen shares"
          hint={
            d.showInShares
              ? `Everyone sees ${d.name} when you share your screen or present.`
              : `Left out of screen shares and recordings, and ${d.name} steps away during PowerPoint or Google Slides shows.`
          }
        >
          <Toggle
            label={`Show ${d.name}`}
            on={d.showInShares}
            onClick={() => toggle({ do: 'shares', on: !d.showInShares })}
          />
        </Section>

        <Section
          title="Your birthday"
          hint={
            month && day
              ? `${d.name} will have something for you that day.`
              : `Tell ${d.name}, and it will celebrate with you.`
          }
        >
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Month"
              className={select}
              value={month}
              onChange={(e) => {
                const m = Number(e.target.value)
                setBirthday(m, m ? Math.min(day, MONTH_DAYS[m - 1]) : 0)
              }}
            >
              <option value={0}>Month</option>
              {MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Day"
              className={select}
              value={day}
              disabled={!month}
              onChange={(e) => setBirthday(month, Number(e.target.value))}
            >
              <option value={0}>Day</option>
              {Array.from({ length: month ? MONTH_DAYS[month - 1] : 31 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
            {(month > 0 || day > 0) && (
              <button
                onClick={() => setBirthday(0, 0)}
                className="ml-auto text-[11px] font-bold text-ink-3 underline decoration-gold decoration-2 underline-offset-2 hover:text-ink"
              >
                Clear
              </button>
            )}
          </div>
        </Section>

        <Section title="Windows">
          <Toggle
            label="Start with Windows"
            on={d.startWithWindows}
            onClick={() => toggle({ do: 'startup', on: !d.startWithWindows })}
          />
        </Section>
      </div>

      <div className="border-t-2 border-ink">
        <Line onClick={() => act({ do: 'logs' })} right="›">
          Open the log folder
        </Line>
      </div>
    </>
  )
}

function Section(props: {
  title: string
  hint?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="border-b-2 border-ink px-4 py-3 last:border-b-0">
      <div className="mb-2 text-[10px] font-bold tracking-[0.14em] text-ink-3 uppercase">
        {props.title}
      </div>
      {props.children}
      {props.hint && <div className="mt-1.5 text-[11px] leading-snug text-ink-2">{props.hint}</div>}
    </div>
  )
}

/** "A ball of yarn" → "Yarn", "A toy mouse" → "Toy mouse". */
function short(label: string): string {
  const s = label.replace(/^an? /i, '').replace(/^(ball|mug) of /, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** A tiny pixel-art padlock: dark shackle, gold body, keyhole. */
const LOCK = [
  '..kkk..',
  '.k...k.',
  '.k...k.',
  'kkkkkkk',
  'kyyyyyk',
  'kyykyyk',
  'kyykyyk',
  'kyyyyyk',
  'kkkkkkk'
]
const LOCK_COLORS: Record<string, string> = { k: '#16140f', y: '#c9a13f' }

function PixelLock(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 7 9"
      width={14}
      height={18}
      shapeRendering="crispEdges"
      className="mr-1.5 inline-block -translate-y-[2px] align-middle"
      aria-label="Locked"
    >
      {LOCK.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === '.' ? null : (
            <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={LOCK_COLORS[c]} />
          )
        )
      )}
    </svg>
  )
}

function Meter(props: { label: string; value: number }): React.JSX.Element {
  const v = Math.max(0, Math.min(100, props.value))
  return (
    <div>
      <div className="flex justify-between text-[10px] font-bold tracking-[0.12em] uppercase">
        <span>{props.label}</span>
        <span className="text-ink-3">{Math.round(v)}</span>
      </div>
      <div className="mt-1 h-2 border border-ink bg-card">
        <div className="h-full bg-gold" style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}

function Row(props: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex gap-2">
      <div className="w-[38px] shrink-0 pt-1 text-[10px] font-bold tracking-[0.14em] text-ink-3 uppercase">
        {props.label}
      </div>
      <div className="flex flex-wrap gap-1.5">{props.children}</div>
    </div>
  )
}

function Chip(props: {
  on?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      aria-pressed={props.on}
      className={`border-2 border-ink px-2 py-[3px] text-[12px] font-bold leading-tight ${
        props.on ? 'bg-gold' : 'bg-card hover:bg-gold-pale'
      }`}
    >
      {props.children}
    </button>
  )
}

function Line(props: {
  onClick: () => void
  disabled?: boolean
  right: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      className="flex w-full items-center justify-between border-b border-rule px-4 py-2 text-left text-[13px] font-bold last:border-b-0 hover:bg-gold-pale disabled:opacity-40"
    >
      <span>{props.children}</span>
      <span className="text-[11px] text-ink-3">{props.right}</span>
    </button>
  )
}

function Switch(props: { label: string; on: boolean; onClick: () => void }): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      role="switch"
      aria-checked={props.on}
      className="flex items-center justify-between gap-2 border-r-2 border-ink px-3 py-2 text-[11px] font-bold tracking-[0.08em] uppercase last:border-r-0 hover:bg-gold-pale"
    >
      <span>{props.label}</span>
      <Knob on={props.on} />
    </button>
  )
}

/** A setting on its own row: what it is on the left, on or off on the right. */
function Toggle(props: {
  label: string
  note?: string
  on: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      role="switch"
      aria-checked={props.on}
      className="flex w-full items-center justify-between gap-3 border-2 border-ink bg-card px-3 py-1.5 text-left text-[12px] font-bold hover:bg-gold-pale"
    >
      <span>
        {props.label}
        {props.note && (
          <span className="ml-1.5 text-[11px] font-semibold text-ink-3">{props.note}</span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <span className="text-[10px] tracking-[0.12em] text-ink-3 uppercase">
          {props.on ? 'On' : 'Off'}
        </span>
        <Knob on={props.on} />
      </span>
    </button>
  )
}

function Knob(props: { on: boolean }): React.JSX.Element {
  return (
    <span
      className={`relative h-3.5 w-6 shrink-0 border-2 border-ink ${props.on ? 'bg-gold' : 'bg-card'}`}
    >
      <span
        className={`absolute top-0 h-full w-2 bg-ink transition-[left] duration-100 ${
          props.on ? 'left-[calc(100%-0.5rem)]' : 'left-0'
        }`}
      />
    </span>
  )
}
