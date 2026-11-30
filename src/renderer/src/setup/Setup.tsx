import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  Age,
  AnimName,
  Annoyance,
  Gender,
  PetProfile,
  SetupInfo,
  SoulCard
} from '../../../shared/types'
import {
  ACTIVITIES,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  DISLIKES,
  LIKES,
  PICKS,
  REASONS,
  SCHEDULE,
  TRAITS,
  profileProblems
} from '../../../shared/petOptions'
import { Button, CheckIcon, Chip, Choice, FieldLabel, Kbd, Note } from '../ui/kit'
import { PixelCat } from '../ui/PixelCat'
import { sentence } from '../ui/text'

// "Meet your pet", in the same style as JM's portfolio: the questions on the left, a slanted
// gold panel on the right with the cat standing in it and its card filling in as you answer.
// Every answer is required; nothing is saved until the last step, where the AI writes the cat's
// personality from them.

type StepId =
  | 'name'
  | 'basics'
  | 'personality'
  | 'favorites'
  | 'you'
  | 'days'
  | 'why'
  | 'behavior'
  | 'keys'
  | 'review'
  | 'meet'

const SECTIONS = ['Your cat', 'You', 'Behavior', 'Mind', 'Finish'] as const
type Section = (typeof SECTIONS)[number]

interface Step {
  id: StepId
  section: Section
  nav: string
}

const STEPS: Step[] = [
  { id: 'name', section: 'Your cat', nav: 'Name' },
  { id: 'basics', section: 'Your cat', nav: 'Basics' },
  { id: 'personality', section: 'Your cat', nav: 'Personality' },
  { id: 'favorites', section: 'Your cat', nav: 'Likes & dislikes' },
  { id: 'you', section: 'You', nav: 'Your name' },
  { id: 'days', section: 'You', nav: 'Your days' },
  { id: 'why', section: 'You', nav: 'Why a cat' },
  { id: 'behavior', section: 'Behavior', nav: 'How annoying' },
  { id: 'keys', section: 'Mind', nav: 'AI keys' },
  { id: 'review', section: 'Finish', nav: 'Review' },
  { id: 'meet', section: 'Finish', nav: 'Meet' }
]

const GENDER_OPTIONS: { value: Gender; title: string; detail: string }[] = [
  { value: 'boy', title: 'Boy', detail: 'he / him' },
  { value: 'girl', title: 'Girl', detail: 'she / her' },
  { value: 'secret', title: 'Rather not say', detail: 'they / them' }
]

const AGE_OPTIONS: { value: Age; title: string; detail: string }[] = [
  { value: 'kitten', title: 'Kitten', detail: 'Endless energy, short naps, zoomies' },
  { value: 'adult', title: 'Adult', detail: 'Balanced, curious, a bit independent' },
  { value: 'senior', title: 'Senior', detail: 'Calm, naps a lot, strong opinions' }
]

const ANNOYANCE_OPTIONS: {
  value: Annoyance
  title: string
  detail: string
  points: string[]
}[] = [
  {
    value: 'mild',
    title: 'Mild',
    detail: 'Polite and quiet.',
    points: ['Meows now and then', 'Waits to be noticed', 'Mostly naps']
  },
  {
    value: 'medium',
    title: 'Medium',
    detail: 'Playful, sometimes pesters.',
    points: ['Meows when it has a reason', 'Comes to find you', 'Pounces on a busy cursor']
  },
  {
    value: 'chaos',
    title: 'Chaos',
    detail: 'Needy and loud.',
    points: ['Meows a lot', 'Follows the cursor everywhere', 'Zoomies at 2 AM']
  }
]

const KEY_PATTERN = /^gsk_[A-Za-z0-9]{20,200}$/

type Meeting =
  | { state: 'idle' }
  | { state: 'working' }
  | { state: 'done'; card: SoulCard }
  | { state: 'error'; error: string }

/** Which answers each step is responsible for. */
const STEP_FIELDS: Partial<Record<StepId, (keyof PetProfile)[]>> = {
  name: ['name'],
  personality: ['traits', 'description'],
  favorites: ['likes', 'dislikes'],
  you: ['callsMe'],
  days: ['activities', 'schedule'],
  why: ['reasons']
}

const TOUR = import.meta.env.DEV && location.hash.startsWith('#tour')

function tourAnswers(defaults: PetProfile): PetProfile {
  return {
    ...defaults,
    name: 'Mochi',
    description:
      'Sits on my keyboard when I am busy and stares until I stop. Scared of the vacuum.',
    traits: ['clingy', 'dramatic', 'curious'],
    likes: ['naps', 'boxes', 'being petted'],
    dislikes: ['the vacuum', 'mornings'],
    activities: ['coding', 'gaming'],
    schedule: ['evenings', 'late nights'],
    reasons: ['company while I work', 'reminders to rest and sleep']
  }
}

const EMPTY_ANSWERS = {
  name: '',
  traits: [],
  description: '',
  likes: [],
  dislikes: [],
  callsMe: '',
  activities: [],
  schedule: [],
  reasons: []
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function Setup(): React.JSX.Element {
  const [info, setInfo] = useState<SetupInfo | null>(null)
  const [p, setP] = useState<PetProfile | null>(null)
  const [step, setStep] = useState(0)
  const [reached, setReached] = useState(0)
  const [sweeps, setSweeps] = useState(0)
  const [keys, setKeys] = useState({ key1: '', key2: '' })
  const [showKeys, setShowKeys] = useState(false)
  const [meeting, setMeeting] = useState<Meeting>({ state: 'idle' })

  useEffect(() => {
    void window.pusaSetup.load().then((i) => {
      setInfo(i)
      // First meeting: everything starts empty, so the answers are really JM's.
      setP(TOUR ? tourAnswers(i.defaults) : (i.profile ?? { ...i.defaults, ...EMPTY_ANSWERS }))
      if (i.profile) setReached(STEPS.length - 2)
    })
  }, [])

  const editing = info?.profile != null
  const current = STEPS[step]
  const name = p?.name.trim() || 'your cat'
  const Name = p?.name.trim() || 'Your cat'
  const savedKey = info ? info.keys.key1 || info.keys.key2 || info.keys.fromEnv : false

  const problem = useMemo((): string | null => {
    if (!p) return null
    const all = profileProblems(p)
    for (const field of STEP_FIELDS[current.id] ?? []) if (all[field]) return all[field]!
    if (current.id === 'keys') {
      for (const k of [keys.key1, keys.key2])
        if (k.trim() && !KEY_PATTERN.test(k.trim()))
          return 'Groq keys start with gsk_. Check the key you pasted.'
      if (!savedKey && !keys.key1.trim() && !keys.key2.trim()) return 'Paste at least one key.'
    }
    if (current.id === 'review' && Object.keys(all).length) return 'Some answers are missing.'
    return null
  }, [p, current, keys, savedKey])

  const meet = useCallback(async (): Promise<void> => {
    if (!p) return
    setMeeting({ state: 'working' })
    const r = await window.pusaSetup.meet(p, keys)
    setMeeting(r.ok ? { state: 'done', card: r.card } : { state: 'error', error: r.error })
  }, [p, keys])

  /** Every page change gets the gold sweep. */
  const show = useCallback((to: number): void => {
    setStep(to)
    setSweeps((n) => n + 1)
  }, [])

  const goTo = useCallback(
    (to: number): void => {
      show(to)
      setReached((r) => Math.max(r, to))
      if (STEPS[to].id === 'meet' && !editing) void meet()
    },
    [editing, meet, show]
  )

  const next = useCallback((): void => {
    if (problem || current.id === 'meet') return
    goTo(step + 1)
  }, [problem, current, step, goTo])

  // Developer builds only: #tour walks through every page with sample answers, so the pages can
  // be checked without clicking. Never runs in the installed app.
  useEffect(() => {
    if (!TOUR || !info) return
    let i = 0
    const timer = setInterval(() => {
      i = Math.min(i + 1, STEPS.length - 2) // stops at Review, never calls the AI
      setStep(i)
      setReached(i)
    }, 2500)
    return () => clearInterval(timer)
  }, [info])

  // Enter moves on, except inside a text box with several lines.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || e.shiftKey) return
      if ((e.target as HTMLElement).tagName === 'TEXTAREA') return
      e.preventDefault()
      next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next])

  if (!info || !p) return <div className="h-full" />

  const set = <K extends keyof PetProfile>(k: K, v: PetProfile[K]): void => setP({ ...p, [k]: v })
  const toggle = (k: keyof typeof PICKS, v: string): void => {
    const list = p[k]
    if (list.includes(v))
      set(
        k,
        list.filter((x) => x !== v)
      )
    else if (list.length < PICKS[k][1]) set(k, [...list, v])
  }
  const picks = (k: keyof typeof PICKS, options: readonly string[]): React.JSX.Element => (
    <div className="flex flex-wrap gap-2.5">
      {options.map((o) => (
        <Chip
          key={o}
          on={p[k].includes(o)}
          disabled={p[k].length >= PICKS[k][1]}
          onClick={() => toggle(k, o)}
        >
          {o}
        </Chip>
      ))}
    </div>
  )

  const basicCard = async (): Promise<void> => {
    const card = await window.pusaSetup.basicCard(p)
    if (card) setMeeting({ state: 'done', card })
  }
  const keep = async (): Promise<void> => {
    const card = await window.pusaSetup.keep(p)
    if (card) setMeeting({ state: 'done', card })
    else void meet()
  }

  const pose: AnimName =
    current.id === 'meet'
      ? meeting.state === 'done'
        ? 'purr'
        : meeting.state === 'error'
          ? 'sulk'
          : 'watch'
      : current.id === 'behavior' && p.annoyance === 'chaos'
        ? 'crouch'
        : current.id === 'keys'
          ? 'sleep'
          : current.id === 'favorites'
            ? 'purr'
            : 'sit'

  const pronoun = GENDER_OPTIONS.find((g) => g.value === p.gender)!.detail
  const age = AGE_OPTIONS.find((a) => a.value === p.age)!.title
  const sectionIndex = SECTIONS.indexOf(current.section)
  const firstStepOf = (s: Section): number => STEPS.findIndex((x) => x.section === s)

  return (
    <div className="relative flex h-full overflow-hidden">
      {sweeps > 0 && <div key={sweeps} className="sweep" />}

      {/* ---------- left: the question ---------- */}
      <main className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="px-11 pt-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="font-display text-[1.7rem] leading-none tracking-[0.04em] uppercase">
                Pusa
              </span>
              <span className="tag">{editing ? 'Pet settings' : 'Setup'}</span>
            </div>
            <span className="text-[0.72rem] font-bold tracking-[0.16em] text-ink-2 uppercase">
              Step <span className="text-ink">{pad(step + 1)}</span> / {pad(STEPS.length)}
            </span>
          </div>

          <nav className="mt-5 flex gap-1 border-b border-rule pb-2">
            {SECTIONS.map((s, i) => {
              const first = firstStepOf(s)
              const on = i === sectionIndex
              const done = i < sectionIndex
              const canGo = first <= reached && meeting.state !== 'working' && !on
              return (
                <button
                  key={s}
                  disabled={!canGo}
                  onClick={() => canGo && show(first)}
                  className={`flex items-baseline gap-1.5 px-3 pt-1.5 pb-1 font-display text-[1rem] tracking-[0.05em] uppercase [clip-path:polygon(0.4rem_0,100%_0,calc(100%-0.4rem)_100%,0_100%)] ${
                    on
                      ? 'bg-ink text-paper'
                      : canGo
                        ? 'text-ink-2 hover:bg-gold-pale hover:text-ink'
                        : 'text-ink-3'
                  }`}
                >
                  <span
                    className={`font-sans text-[0.62rem] font-bold ${on ? 'text-gold' : 'text-gold-deep'}`}
                  >
                    {done ? <CheckIcon className="inline h-2.5 w-2.5" /> : pad(i + 1)}
                  </span>
                  {s}
                </button>
              )
            })}
          </nav>
          <div className="h-[3px] bg-rule">
            <div
              className="h-full bg-gold transition-[width] duration-500"
              style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
            />
          </div>
        </header>

        <div key={current.id} className="flex-1 overflow-y-auto px-11 pt-8 pb-8">
          <div className="slide-in max-w-[580px]">
            {current.id === 'name' && (
              <Question
                step={current}
                title="What’s your cat’s name?"
                lead="Pick something you’ll enjoy saying. It’s how everyone, the AI included, will know your cat."
              >
                <input
                  autoFocus
                  value={p.name}
                  maxLength={24}
                  onChange={(e) => set('name', e.target.value)}
                  placeholder="e.g. Mingming"
                  className="input h-16 font-display text-[2rem] tracking-[0.03em] uppercase"
                />
                <p className="mt-2.5 text-[0.78rem] text-ink-3">Up to 24 characters.</p>
              </Question>
            )}

            {current.id === 'basics' && (
              <Question
                step={current}
                title={`Tell us about ${Name}`}
                lead={`This decides how ${name} is talked about and how much energy ${name} has.`}
              >
                <FieldLabel>Boy or girl?</FieldLabel>
                <div className="grid grid-cols-3 gap-3">
                  {GENDER_OPTIONS.map((g) => (
                    <Choice
                      key={g.value}
                      selected={p.gender === g.value}
                      onClick={() => set('gender', g.value)}
                      title={g.title}
                      detail={g.detail}
                    />
                  ))}
                </div>
                <div className="mt-7">
                  <FieldLabel>Age</FieldLabel>
                  <div className="grid grid-cols-3 gap-3">
                    {AGE_OPTIONS.map((a) => (
                      <Choice
                        key={a.value}
                        selected={p.age === a.value}
                        onClick={() => set('age', a.value)}
                        title={a.title}
                        detail={a.detail}
                      />
                    ))}
                  </div>
                </div>
                <div className="mt-7">
                  <FieldLabel>Kind of pet</FieldLabel>
                  <div className="grid grid-cols-3 gap-3">
                    <Choice selected title="Cat" detail="Naps, pounces, judges you" />
                    <Choice
                      selected={false}
                      disabled
                      title="Dragon"
                      detail="More pets are on the way"
                      badge={<span className="tag">Soon</span>}
                    />
                  </div>
                </div>
              </Question>
            )}

            {current.id === 'personality' && (
              <Question
                step={current}
                title={`What is ${Name} like?`}
                lead={`Pick up to ${PICKS.traits[1]} traits, then describe ${name} in your own words.`}
              >
                <FieldLabel aside={`${p.traits.length} / ${PICKS.traits[1]}`}>Traits</FieldLabel>
                {picks('traits', TRAITS)}
                <div className="mt-7">
                  <FieldLabel aside={`${p.description.trim().length} / ${DESCRIPTION_MAX}`}>
                    In your own words
                  </FieldLabel>
                  <textarea
                    value={p.description}
                    maxLength={DESCRIPTION_MAX}
                    rows={4}
                    onChange={(e) => set('description', e.target.value)}
                    placeholder="e.g. Sits on my keyboard when I'm busy and stares at me until I stop. Scared of the vacuum."
                    className="input resize-none py-3 leading-relaxed"
                  />
                  <p className="mt-2.5 text-[0.78rem] text-ink-3">
                    At least {DESCRIPTION_MIN} characters. Habits and little stories work best.
                  </p>
                </div>
                <div className="mt-6">
                  <Note title="Why we ask:">
                    These become the core of {name}&apos;s personality. The AI builds on them and
                    never contradicts them.
                  </Note>
                </div>
              </Question>
            )}

            {current.id === 'favorites' && (
              <Question
                step={current}
                title={`What does ${Name} love and hate?`}
                lead={`${Name} chases what it loves, avoids what it hates, and writes about both in the diary.`}
              >
                <FieldLabel aside={`${p.likes.length} / ${PICKS.likes[1]}`}>Loves</FieldLabel>
                {picks('likes', LIKES)}
                <div className="mt-7">
                  <FieldLabel aside={`${p.dislikes.length} / ${PICKS.dislikes[1]}`}>
                    Hates
                  </FieldLabel>
                  {picks('dislikes', DISLIKES)}
                </div>
              </Question>
            )}

            {current.id === 'you' && (
              <Question
                step={current}
                title={`What should ${Name} call you?`}
                lead={`${Name} uses this name in its thoughts and its diary, and only ever refers to you by it.`}
              >
                <input
                  autoFocus
                  value={p.callsMe}
                  maxLength={24}
                  onChange={(e) => set('callsMe', e.target.value)}
                  placeholder="e.g. JM"
                  className="input h-16 font-display text-[2rem] tracking-[0.03em] uppercase"
                />
                <p className="mt-2.5 text-[0.78rem] text-ink-3">
                  A first name or a nickname works.
                </p>
              </Question>
            )}

            {current.id === 'days' && (
              <Question
                step={current}
                title="What does a normal day look like?"
                lead={`So ${name} can tell when you’re deep in work, gaming late, or overdue for a break.`}
              >
                <FieldLabel aside={`${p.activities.length} / ${PICKS.activities[1]}`}>
                  What do you mostly do on this PC?
                </FieldLabel>
                {picks('activities', ACTIVITIES)}
                <div className="mt-7">
                  <FieldLabel aside={`${p.schedule.length} / ${PICKS.schedule[1]}`}>
                    When are you usually on?
                  </FieldLabel>
                  {picks('schedule', SCHEDULE)}
                </div>
                <div className="mt-6">
                  <Note title="Privacy:">
                    {Name} only notices the name of the app in front, like “VS Code”. Never window
                    titles, files or what’s on screen.
                  </Note>
                </div>
              </Question>
            )}

            {current.id === 'why' && (
              <Question
                step={current}
                title={`Why do you want ${Name} around?`}
                lead={`Pick everything that fits. It shapes what ${name} pays attention to.`}
              >
                <FieldLabel>Reasons</FieldLabel>
                {picks('reasons', REASONS)}
                <div className="mt-7">
                  <FieldLabel aside="Optional">Anything else?</FieldLabel>
                  <input
                    value={p.reasonNote}
                    maxLength={160}
                    onChange={(e) => set('reasonNote', e.target.value)}
                    placeholder="e.g. Remind me to drink water"
                    className="input h-12"
                  />
                </div>
              </Question>
            )}

            {current.id === 'behavior' && (
              <Question
                step={current}
                title={`How much should ${Name} bother you?`}
                lead="This sets how often it meows on its own and how pushy it gets when it wants attention."
              >
                <div className="grid grid-cols-3 gap-3">
                  {ANNOYANCE_OPTIONS.map((a) => (
                    <Choice
                      key={a.value}
                      selected={p.annoyance === a.value}
                      onClick={() => set('annoyance', a.value)}
                      title={a.title}
                      detail={a.detail}
                    >
                      <ul className="mt-3 w-full space-y-2 border-t-2 border-gold pt-3 text-[0.8rem] text-ink-2">
                        {a.points.map((pt) => (
                          <li key={pt} className="flex items-center gap-2.5">
                            <i className="diamond scale-75" aria-hidden />
                            {pt}
                          </li>
                        ))}
                      </ul>
                    </Choice>
                  ))}
                </div>
                <p className="mt-4 text-[0.8rem] text-ink-3">
                  You can always hide {name} from the tray menu when you need quiet.
                </p>
              </Question>
            )}

            {current.id === 'keys' && (
              <Question
                step={current}
                title={`Connect ${Name}’s mind`}
                lead={`${Name} thinks with Groq, a free AI service. Paste an API key from each of your two Groq accounts. When the first runs out for the day, ${name} switches to the second.`}
              >
                {(['key1', 'key2'] as const).map((slot, i) => {
                  const saved = info.keys[slot]
                  return (
                    <div key={slot} className="mb-5">
                      <FieldLabel aside={i === 1 ? 'Optional, for when key 1 runs out' : undefined}>
                        <span className="inline-flex items-center gap-2">
                          Key {i + 1}
                          {saved && <span className="tag tag--gold">Saved</span>}
                          {!saved && info.keys.fromEnv && <span className="tag">Using .env</span>}
                        </span>
                      </FieldLabel>
                      <input
                        type={showKeys ? 'text' : 'password'}
                        value={keys[slot]}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(e) => setKeys({ ...keys, [slot]: e.target.value })}
                        placeholder={
                          saved || info.keys.fromEnv
                            ? 'Leave empty to keep the current key'
                            : 'gsk_…'
                        }
                        className="input h-12 font-mono text-[0.85rem]"
                      />
                    </div>
                  )
                })}
                <div className="flex items-center gap-5">
                  <Button onClick={() => window.pusaSetup.openGroq()}>Get a free key ↗</Button>
                  <Button kind="quiet" onClick={() => setShowKeys(!showKeys)}>
                    {showKeys ? 'Hide keys' : 'Show keys'}
                  </Button>
                </div>
                <div className="mt-6">
                  <Note title="Your keys stay here.">
                    They’re encrypted with Windows’ own protection and only ever sent to Groq.
                  </Note>
                </div>
              </Question>
            )}

            {current.id === 'review' && (
              <Question
                step={current}
                title="Everything look right?"
                lead="This is who your cat will be. You can change any of it later in Pet settings."
              >
                <dl className="border-t-2 border-ink">
                  {(
                    [
                      ['Name', p.name, 0],
                      ['Basics', `${age}, ${pronoun}`, 1],
                      ['Traits', p.traits.join(', '), 2],
                      ['In your words', p.description, 2],
                      ['Loves', p.likes.join(', '), 3],
                      ['Hates', p.dislikes.join(', '), 3],
                      ['Calls you', p.callsMe, 4],
                      [
                        'Your days',
                        `${p.activities.join(', ')}; usually ${p.schedule.join(', ')}`,
                        5
                      ],
                      ['Why a cat', [...p.reasons, p.reasonNote].filter(Boolean).join(', '), 6],
                      [
                        'Annoyance',
                        ANNOYANCE_OPTIONS.find((a) => a.value === p.annoyance)!.title,
                        7
                      ]
                    ] as [string, string, number][]
                  ).map(([label, value, to]) => (
                    <div
                      key={label}
                      className="grid grid-cols-[7.5rem_1fr_auto] items-start gap-4 border-b border-rule py-2.5"
                    >
                      <dt className="eyebrow pt-0.5">{label}</dt>
                      <dd className="m-0 text-[0.9rem] font-medium">{sentence(value)}</dd>
                      <button
                        className="text-[0.7rem] font-bold tracking-[0.12em] text-gold-deep uppercase hover:text-ink"
                        onClick={() => show(to)}
                      >
                        Edit
                      </button>
                    </div>
                  ))}
                </dl>
              </Question>
            )}

            {current.id === 'meet' && (
              <Meet
                step={current}
                name={name}
                Name={Name}
                editing={editing}
                meeting={meeting}
                onMeet={() => void meet()}
                onKeep={() => void keep()}
                onBasic={() => void basicCard()}
              />
            )}
          </div>
        </div>

        {/* ---------- footer ---------- */}
        <footer className="flex h-[78px] shrink-0 items-center justify-between border-t border-rule bg-paper/95 px-11">
          {step > 0 && meeting.state !== 'working' && meeting.state !== 'done' ? (
            <Button
              kind="quiet"
              onClick={() => {
                setMeeting({ state: 'idle' })
                show(step - 1)
              }}
            >
              ← Back
            </Button>
          ) : (
            <span />
          )}
          {current.id !== 'meet' ? (
            <div className="flex items-center gap-5">
              {problem ? (
                <span className="text-[0.8rem] font-semibold text-gold-deep">{problem}</span>
              ) : (
                <span className="flex items-center gap-1.5 text-[0.68rem] font-bold tracking-[0.14em] text-ink-3 uppercase">
                  Press <Kbd>Enter</Kbd>
                </span>
              )}
              <Button kind="ink" disabled={problem !== null} onClick={next}>
                {current.id === 'review' ? (editing ? 'Continue' : `Meet ${Name}`) : 'Continue'}
              </Button>
            </div>
          ) : meeting.state === 'done' ? (
            <Button kind="gold" onClick={() => window.pusaSetup.done()}>
              {editing ? 'Save changes' : `Bring ${Name} home`}
            </Button>
          ) : (
            <span />
          )}
        </footer>
      </main>

      {/* ---------- right: the gold panel with the cat and its card ---------- */}
      <aside className="relative w-[330px] shrink-0">
        <div className="absolute inset-0 bg-gold [clip-path:polygon(18%_0,100%_0,100%_100%,0_100%)]" />
        <div className="halftone absolute right-0 bottom-0 h-[60%] w-full [mask-image:radial-gradient(ellipse_at_100%_100%,#000_0%,transparent_70%)]" />
        <span className="absolute top-1/2 right-3 -translate-y-1/2 rotate-180 font-display text-[9rem] leading-none tracking-[0.04em] text-transparent uppercase [-webkit-text-stroke:2px_rgba(246,243,236,0.55)] [writing-mode:vertical-rl]">
          Pusa
        </span>

        <div className="relative z-10 pt-9 pr-7 pl-[84px]">
          <span className="tag">Your cat</span>
          <div className="mt-3 font-display text-[2.7rem] leading-[0.95] tracking-[0.02em] break-words uppercase">
            {p.name.trim() || 'Unnamed'}
          </div>
          <div className="mt-2.5 text-[0.7rem] font-bold tracking-[0.14em] text-ink/75 uppercase">
            {age} cat · {pronoun}
          </div>
          {p.traits.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {p.traits.map((t) => (
                <span
                  key={t}
                  className="bg-ink px-2 py-1 text-[0.6rem] font-bold tracking-[0.12em] text-gold uppercase"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="absolute right-6 bottom-8 left-[46px] z-10 flex justify-center [filter:drop-shadow(10px_8px_0_#f6f3ec)]">
          <PixelCat anim={pose} scale={6} />
        </div>
        <span className="absolute right-6 bottom-3 z-10 text-[0.6rem] font-bold tracking-[0.18em] text-ink/70 uppercase">
          {editing ? 'Editing' : 'New pet'} · {pad(sectionIndex + 1)} {current.section}
        </span>
      </aside>
    </div>
  )
}

function Question(props: {
  step: Step
  title: string
  lead: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <>
      <span className="eyebrow">{props.step.nav}</span>
      <h1 className="title mt-3 text-[2.6rem]">
        <span>{props.title}</span>
      </h1>
      <p className="lede mt-5">{props.lead}</p>
      <div className="mt-8">{props.children}</div>
    </>
  )
}

function Meet(props: {
  step: Step
  name: string
  Name: string
  editing: boolean
  meeting: Meeting
  onMeet: () => void
  onKeep: () => void
  onBasic: () => void
}): React.JSX.Element {
  const { name, Name, meeting } = props

  if (meeting.state === 'idle' && props.editing) {
    return (
      <Question
        step={props.step}
        title={`Keep ${Name}’s personality?`}
        lead="Your new answers are saved either way."
      >
        <div className="grid grid-cols-2 gap-3">
          <Choice
            selected={false}
            onClick={props.onKeep}
            title="Keep it"
            detail={`Same ${name}, with your updated answers.`}
          />
          <Choice
            selected={false}
            onClick={props.onMeet}
            title="Write a new one"
            detail={`The AI gets to know ${name} again from scratch.`}
          />
        </div>
      </Question>
    )
  }

  if (meeting.state === 'idle' || meeting.state === 'working') {
    return (
      <Question
        step={props.step}
        title={`Getting to know ${Name}…`}
        lead={`The AI is reading your answers and writing ${name}’s personality, habits and first words. This takes a few seconds.`}
      >
        <div className="h-2 w-full overflow-hidden border-2 border-ink bg-card">
          <div className="run h-full w-1/4 bg-gold" />
        </div>
      </Question>
    )
  }

  if (meeting.state === 'error') {
    return (
      <Question step={props.step} title={`${Name} is a little shy`} lead={meeting.error}>
        <div className="flex items-center gap-4">
          <Button kind="ink" onClick={props.onMeet}>
            Try again
          </Button>
          <Button onClick={props.onBasic}>Use a basic personality</Button>
        </div>
        <p className="mt-5 max-w-[480px] text-[0.8rem] leading-relaxed text-ink-3">
          A basic personality still uses all your answers. You can have the AI write a full one
          later from Pet settings.
        </p>
      </Question>
    )
  }

  const c = meeting.card
  return (
    <>
      <span className="eyebrow">Welcome home</span>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <h1 className="title text-[2.9rem]">
          <span>Meet {Name}</span>
        </h1>
        <span className="tag tag--gold text-[0.8rem] tracking-[0.06em] normal-case">
          “{c.firstSay}”
        </span>
      </div>
      <p className="lede mt-5 text-[1.02rem] text-ink">{c.personality}</p>
      <div className="mt-7 grid grid-cols-2 gap-3">
        <Facts title="Habits" items={c.quirks} />
        <Facts title="Sounds" items={[c.voice]} />
        <Facts title="Loves" items={c.likes} />
        <Facts title="Hates" items={c.dislikes} />
      </div>
    </>
  )
}

function Facts({ title, items }: { title: string; items: string[] }): React.JSX.Element {
  return (
    <div className="panel px-4 py-3">
      <span className="eyebrow">{title}</span>
      <ul className="mt-2 space-y-1.5 text-[0.86rem] leading-snug">
        {items.map((i) => (
          <li key={i} className="flex gap-2.5">
            <i className="diamond mt-1.5 scale-75" aria-hidden />
            {sentence(i)}
          </li>
        ))}
      </ul>
    </div>
  )
}
