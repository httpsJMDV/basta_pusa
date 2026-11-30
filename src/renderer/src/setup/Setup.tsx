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
import { Button, CheckIcon, Chip, Choice, FieldLabel, Kbd, Note, inputClass } from '../ui/kit'
import { sentence } from '../ui/text'
import { PixelCat } from '../ui/PixelCat'

// "Meet your pet": one question per screen, grouped into sections, with the cat and a live
// summary on the left. Every answer is required; nothing is saved until the last step, where
// the AI writes the cat's personality from them.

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

interface Step {
  id: StepId
  section: string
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

const ANNOYANCE_OPTIONS: { value: Annoyance; title: string; detail: string; points: string[] }[] = [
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

export function Setup(): React.JSX.Element {
  const [info, setInfo] = useState<SetupInfo | null>(null)
  const [p, setP] = useState<PetProfile | null>(null)
  const [step, setStep] = useState(0)
  const [reached, setReached] = useState(0)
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

  const goTo = useCallback(
    (to: number): void => {
      setStep(to)
      setReached((r) => Math.max(r, to))
      if (STEPS[to].id === 'meet' && !editing) void meet()
    },
    [editing, meet]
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

  if (!info || !p) return <div className="h-full bg-canvas" />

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
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <Chip
          key={o}
          on={p[k].includes(o)}
          disabled={p[k].length >= PICKS[k][1]}
          onClick={() => toggle(k, o)}
        >
          {sentence(o)}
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

  return (
    <div className="flex h-full">
      {/* ---------- left: the cat, a live card, and where you are ---------- */}
      <aside className="flex w-[300px] shrink-0 flex-col bg-side px-6 pt-6 pb-5 text-side-text">
        <div className="flex items-center gap-2 text-[13px] font-semibold tracking-wide">
          <span>Pusa</span>
          <span className="rounded-full bg-side-raise px-2 py-0.5 text-[11px] font-medium text-side-muted">
            {editing ? 'Pet settings' : 'Setup'}
          </span>
        </div>

        <div className="mt-4 rounded-[16px] border border-side-line bg-side-raise p-3.5">
          <div className="flex justify-center rounded-[10px] bg-[#2a2531] pt-2">
            <PixelCat anim={pose} scale={3} />
          </div>
          <div className="mt-3.5">
            <div className="truncate text-[17px] font-semibold">
              {p.name.trim() || 'Your new cat'}
            </div>
            <div className="mt-0.5 text-[12.5px] text-side-muted">
              {age} cat · {pronoun}
            </div>
            {p.traits.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1">
                {p.traits.map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-[#332d3b] px-2 py-0.5 text-[11.5px] capitalize text-side-text/90"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <nav className="mt-4 flex-1 overflow-y-auto pr-1">
          {STEPS.map((s, i) => {
            const firstOfSection = i === 0 || STEPS[i - 1].section !== s.section
            const done = i < step || (i <= reached && i !== step)
            const canGo = i <= reached && meeting.state !== 'working' && s.id !== 'meet'
            return (
              <div key={s.id}>
                {firstOfSection && (
                  <div className="mt-2.5 mb-0.5 px-2 text-[10px] font-semibold tracking-[0.12em] text-side-muted uppercase first:mt-0">
                    {s.section}
                  </div>
                )}
                <button
                  disabled={!canGo}
                  onClick={() => canGo && setStep(i)}
                  className={`flex w-full items-center gap-2.5 rounded-[7px] px-2 py-[3px] text-left text-[12.5px] transition-colors ${
                    i === step
                      ? 'bg-side-raise font-semibold text-side-text'
                      : canGo
                        ? 'text-side-text/80 hover:bg-side-raise/60'
                        : 'text-side-muted'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      i === step
                        ? 'border-accent bg-accent text-white'
                        : done
                          ? 'border-[#4a4253] bg-[#4a4253] text-side-text'
                          : 'border-side-line'
                    }`}
                  >
                    {done && i !== step ? (
                      <CheckIcon className="h-2.5 w-2.5" />
                    ) : i === step ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-white" />
                    ) : null}
                  </span>
                  {s.nav}
                </button>
              </div>
            )
          })}
        </nav>

        <p className="mt-3 border-t border-side-line pt-3 text-[11.5px] leading-relaxed text-side-muted">
          Your answers become {name}&apos;s personality. Change them any time in Pet settings.
        </p>
      </aside>

      {/* ---------- right: the question ---------- */}
      <main className="flex min-w-0 flex-1 flex-col">
        <div key={current.id} className="rise flex-1 overflow-y-auto px-12 pt-10 pb-8">
          <div className="text-[12px] font-semibold tracking-[0.1em] text-accent-strong uppercase">
            {current.section}
            <span className="ml-2 font-medium tracking-normal text-faint normal-case">
              Step {step + 1} of {STEPS.length}
            </span>
          </div>

          {current.id === 'name' && (
            <Question
              title="What’s your cat’s name?"
              lead="Pick something you’ll enjoy saying. It’s how everyone, the AI included, will know your cat."
            >
              <input
                autoFocus
                value={p.name}
                maxLength={24}
                onChange={(e) => set('name', e.target.value)}
                placeholder="e.g. Mingming"
                className={`${inputClass} h-14 font-display text-[22px] font-semibold`}
              />
              <p className="mt-2 text-[12px] text-faint">Up to 24 characters.</p>
            </Question>
          )}

          {current.id === 'basics' && (
            <Question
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
                    badge={
                      <span className="rounded-full bg-canvas-deep px-2 py-0.5 text-[11px] font-medium text-muted">
                        Soon
                      </span>
                    }
                  />
                </div>
              </div>
            </Question>
          )}

          {current.id === 'personality' && (
            <Question
              title={`What is ${Name} like?`}
              lead={`Pick up to ${PICKS.traits[1]} traits, then describe ${name} in your own words.`}
            >
              <FieldLabel aside={`${p.traits.length} of ${PICKS.traits[1]}`}>Traits</FieldLabel>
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
                  placeholder={`e.g. Sits on my keyboard when I'm busy and stares at me until I stop. Scared of the vacuum.`}
                  className={`${inputClass} resize-none py-3 leading-relaxed`}
                />
                <p className="mt-2 text-[12px] text-faint">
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
              title={`What does ${Name} love and hate?`}
              lead={`${Name} will chase what it loves, avoid what it hates, and write about both in the diary.`}
            >
              <FieldLabel aside={`${p.likes.length} of ${PICKS.likes[1]}`}>Loves</FieldLabel>
              {picks('likes', LIKES)}
              <div className="mt-7">
                <FieldLabel aside={`${p.dislikes.length} of ${PICKS.dislikes[1]}`}>
                  Hates
                </FieldLabel>
                {picks('dislikes', DISLIKES)}
              </div>
            </Question>
          )}

          {current.id === 'you' && (
            <Question
              title={`What should ${Name} call you?`}
              lead={`${Name} uses this name in its thoughts and its diary, and only ever refers to you by it.`}
            >
              <input
                autoFocus
                value={p.callsMe}
                maxLength={24}
                onChange={(e) => set('callsMe', e.target.value)}
                placeholder="e.g. JM"
                className={`${inputClass} h-14 font-display text-[22px] font-semibold`}
              />
              <p className="mt-2 text-[12px] text-faint">A first name or a nickname works.</p>
            </Question>
          )}

          {current.id === 'days' && (
            <Question
              title="What does a normal day look like?"
              lead={`So ${name} can tell when you’re deep in work, gaming late, or overdue for a break.`}
            >
              <FieldLabel aside={`${p.activities.length} of ${PICKS.activities[1]}`}>
                What do you mostly do on this PC?
              </FieldLabel>
              {picks('activities', ACTIVITIES)}
              <div className="mt-7">
                <FieldLabel aside={`${p.schedule.length} of ${PICKS.schedule[1]}`}>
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
                  className={`${inputClass} h-11`}
                />
              </div>
            </Question>
          )}

          {current.id === 'behavior' && (
            <Question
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
                    <ul className="mt-3 space-y-1.5 border-t border-line/80 pt-3 text-[12.5px] text-muted">
                      {a.points.map((pt) => (
                        <li key={pt} className="flex gap-2">
                          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-faint" />
                          {pt}
                        </li>
                      ))}
                    </ul>
                  </Choice>
                ))}
              </div>
              <p className="mt-4 text-[12.5px] text-faint">
                You can always hide {name} from the tray menu when you need quiet.
              </p>
            </Question>
          )}

          {current.id === 'keys' && (
            <Question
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
                        {saved && (
                          <span className="rounded-full bg-[#e5f2ea] px-2 py-0.5 text-[11px] font-semibold text-good">
                            Saved
                          </span>
                        )}
                        {!saved && info.keys.fromEnv && (
                          <span className="rounded-full bg-canvas-deep px-2 py-0.5 text-[11px] font-semibold text-muted">
                            Using .env
                          </span>
                        )}
                      </span>
                    </FieldLabel>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      value={keys[slot]}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => setKeys({ ...keys, [slot]: e.target.value })}
                      placeholder={
                        saved || info.keys.fromEnv ? 'Leave empty to keep the current key' : 'gsk_…'
                      }
                      className={`${inputClass} h-11 font-mono text-[13px]`}
                    />
                  </div>
                )
              })}
              <div className="flex items-center gap-4">
                <Button kind="secondary" onClick={() => window.pusaSetup.openGroq()}>
                  Get a free key
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
                    <path
                      d="M6 3h7v7M13 3L5 11"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Button>
                <button
                  className="text-[13px] font-medium text-muted hover:text-ink"
                  onClick={() => setShowKeys(!showKeys)}
                >
                  {showKeys ? 'Hide keys' : 'Show keys'}
                </button>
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
              title="Everything look right?"
              lead="This is who your cat will be. You can change any of it later in Pet settings."
            >
              <div className="overflow-hidden rounded-[14px] border border-line bg-surface shadow-sm">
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
                    ['Annoyance', ANNOYANCE_OPTIONS.find((a) => a.value === p.annoyance)!.title, 7]
                  ] as [string, string, number][]
                ).map(([label, value, to]) => (
                  <div
                    key={label}
                    className="flex items-start gap-4 border-b border-line px-5 py-3 last:border-b-0"
                  >
                    <span className="w-28 shrink-0 text-[13px] text-muted">{label}</span>
                    <span className="min-w-0 flex-1 text-[13.5px] first-letter:uppercase">
                      {value}
                    </span>
                    <button
                      className="text-[12.5px] font-semibold text-accent-strong hover:underline"
                      onClick={() => setStep(to)}
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </div>
            </Question>
          )}

          {current.id === 'meet' && (
            <Meet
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

        {/* ---------- footer ---------- */}
        <footer className="flex h-[68px] shrink-0 items-center justify-between border-t border-line bg-surface px-12">
          {step > 0 && meeting.state !== 'working' && meeting.state !== 'done' ? (
            <Button
              kind="ghost"
              onClick={() => {
                setMeeting({ state: 'idle' })
                setStep(step - 1)
              }}
            >
              Back
            </Button>
          ) : (
            <span />
          )}
          {current.id !== 'meet' ? (
            <div className="flex items-center gap-4">
              {problem ? (
                <span className="text-[12.5px] text-muted">{problem}</span>
              ) : (
                <span className="flex items-center gap-1.5 text-[12px] text-faint">
                  Press <Kbd>Enter ↵</Kbd>
                </span>
              )}
              <Button disabled={problem !== null} onClick={next}>
                {current.id === 'review' ? (editing ? 'Continue' : `Meet ${Name}`) : 'Continue'}
              </Button>
            </div>
          ) : meeting.state === 'done' ? (
            <Button kind="accent" onClick={() => window.pusaSetup.done()}>
              {editing ? 'Save changes' : `Bring ${Name} home`}
            </Button>
          ) : (
            <span />
          )}
        </footer>
      </main>
    </div>
  )
}

function Question(props: {
  title: string
  lead: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="max-w-[600px]">
      <h1 className="mt-2 font-display text-[28px] leading-tight font-semibold tracking-[-0.01em]">
        {props.title}
      </h1>
      <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{props.lead}</p>
      <div className="mt-8">{props.children}</div>
    </section>
  )
}

function Meet(props: {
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
      <Question title={`Keep ${Name}’s personality?`} lead="Your new answers are saved either way.">
        <div className="grid grid-cols-2 gap-3">
          <Choice
            selected={false}
            onClick={props.onKeep}
            title="Keep the personality"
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
        title={`Getting to know ${Name}…`}
        lead={`The AI is reading your answers and writing ${name}’s personality, habits and first words. This takes a few seconds.`}
      >
        <div className="h-1 w-full overflow-hidden rounded-full bg-canvas-deep">
          <div className="sweep h-full w-1/3 rounded-full bg-accent" />
        </div>
      </Question>
    )
  }

  if (meeting.state === 'error') {
    return (
      <Question title={`${Name} is a little shy`} lead={meeting.error}>
        <div className="flex items-center gap-3">
          <Button onClick={props.onMeet}>Try again</Button>
          <Button kind="secondary" onClick={props.onBasic}>
            Use a basic personality
          </Button>
        </div>
        <p className="mt-4 max-w-[520px] text-[12.5px] leading-relaxed text-faint">
          A basic personality still uses all your answers. You can have the AI write a full one
          later from Pet settings.
        </p>
      </Question>
    )
  }

  const c = meeting.card
  return (
    <section className="max-w-[640px]">
      <div className="mt-2 flex items-center gap-3">
        <h1 className="font-display text-[28px] leading-tight font-semibold tracking-[-0.01em]">
          Meet {Name}
        </h1>
        <span className="relative rounded-[10px] border border-line bg-surface px-3 py-1 text-[14px] font-semibold text-accent-strong shadow-sm">
          {c.firstSay}
        </span>
      </div>
      <p className="mt-4 text-[15.5px] leading-[1.7] text-ink">{c.personality}</p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Facts title="Habits" items={c.quirks} />
        <Facts title="Sounds" items={[c.voice]} />
        <Facts title="Loves" items={c.likes} />
        <Facts title="Hates" items={c.dislikes} />
      </div>
    </section>
  )
}

function Facts({ title, items }: { title: string; items: string[] }): React.JSX.Element {
  return (
    <div className="rounded-[12px] border border-line bg-surface px-4 py-3 shadow-sm">
      <div className="text-[11.5px] font-semibold tracking-[0.08em] text-faint uppercase">
        {title}
      </div>
      <ul className="mt-1.5 space-y-1 text-[13px] leading-snug first-letter:uppercase">
        {items.map((i) => (
          <li key={i} className="first-letter:uppercase">
            {i}
          </li>
        ))}
      </ul>
    </div>
  )
}
