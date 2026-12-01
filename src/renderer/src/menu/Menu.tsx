import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ACHIEVEMENTS, progress } from '../../../shared/achievements'
import { FOODS, FOOD_LABELS, GIVABLE } from '../../../shared/items'
import { BASE_SKINS } from '../../../shared/skins'
import type { MenuAction, MenuCommand, MenuData } from '../../../shared/types'

// The cat's menu: a card in the portfolio's style (paper, ink, a gold hard shadow). The main
// page has everything to do with the cat; a second page shows its skins and achievements.

export function Menu(): React.JSX.Element {
  const [data, setData] = useState<MenuData | null>(null)
  const [page, setPage] = useState<'main' | 'skins'>('main')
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
          />
        ) : (
          <Skins data={data} toggle={toggle} back={() => setPage('main')} />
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
}): React.JSX.Element {
  const { data: d, act, toggle, command } = props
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
      <div className="grid grid-cols-1 border-t-2 border-ink">
        <Switch
          label="Start with Windows"
          on={d.startWithWindows}
          onClick={() => toggle({ do: 'startup', on: !d.startWithWindows })}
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
      <span
        className={`relative h-3.5 w-6 border-2 border-ink ${props.on ? 'bg-gold' : 'bg-card'}`}
      >
        <span
          className={`absolute top-0 h-full w-2 bg-ink transition-[left] duration-100 ${
            props.on ? 'left-[calc(100%-0.5rem)]' : 'left-0'
          }`}
        />
      </span>
    </button>
  )
}
