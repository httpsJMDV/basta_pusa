import type { AchievementData } from './achievements'
import type { Food, ItemKind } from './items'
import type { CatSize } from './pet'
import type { SkinChoice } from './skins'

// Types shared by the main process (the cat's body) and the overlay windows (what you see).

export type AnimName =
  | 'sit'
  | 'blink'
  | 'watch' // sitting, eyes on the cursor
  | 'walk'
  | 'run'
  | 'sleep'
  | 'dangle'
  | 'fall'
  | 'purr' // happy eyes, hearts
  | 'crouch' // wiggling before a pounce
  | 'pounce'
  | 'rub' // leaning on the cursor
  | 'eat'
  | 'sulk' // back turned
  | 'yawn'
  | 'stretch' // waking up
  | 'roll' // belly up, the trick
  | 'dance'
  | 'hang' // front paws on a ledge's edge, body hanging below (the paws are its point)
  | 'climb' // scrambling up over an edge
  | 'kick' // on its side hugging a toy, back feet kicking it (a bunny-kick)
  | 'groom' // licking a paw
  | 'scratch' // scratching an ear with a back foot
  | 'knead' // "making biscuits"
  | 'loaf' // lying with its paws tucked under, awake

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** One animation in a pet's sheet: frames sit side by side in one row. */
export interface AnimDef {
  /** Image file in the pet folder; defaults to the pet's `sheet`. */
  sheet?: string
  row: number
  /** First column in the row (default 0). */
  start?: number
  frames: number
  fps: number
  /** Default true. */
  loop?: boolean
  /** Point of the frame that sits on the cat's position, 0..1. Defaults to the pet's anchor. */
  anchor?: [number, number]
  /** Only when this sheet uses a different frame size from the pet's. */
  frameWidth?: number
  frameHeight?: number
  /**
   * Top of the head, in art pixels from the anchor, as drawn facing right. Hearts, z's and
   * bubbles start here.
   */
  head?: [number, number]
  /** Eating only: where the mouth is, so the cat stands with it over the bowl. */
  mouth?: [number, number]
}

/** pets/<id>/config.json */
export interface PetConfig {
  id: string
  species: string
  /** Placeholder until the first-run setup names the pet. */
  name: string
  frameWidth: number
  frameHeight: number
  /** How many screen pixels one art pixel takes. */
  scale: number
  /** Which way the art faces. */
  facing: 'right' | 'left'
  /** Default anchor: bottom centre, where the feet are. */
  anchor: [number, number]
  /** Screen pixels per second. */
  speed: { walk: number; run: number }
  /** A line about who this pet is, for the AI later. */
  personality: string
  sheet: string
  animations: Partial<Record<AnimName, AnimDef>>
  /** The same sheet in other outfits, by skin name ("christmas": "sprites-christmas.png"). */
  skins?: Record<string, string>
  /** Pictures of things and food (see src/shared/items.ts for the layout). */
  items?: string
  /** Real recordings, by kind. Each is a list of files in the pet folder; one is picked at random. */
  sounds?: Partial<Record<SoundSlot, string[]>>
  /**
   * How its voice is played: pitch above 1 is higher and quicker (a kitten-like voice), purrPitch
   * the same for purrs, volume overall. All default to 1.
   */
  voice?: { pitch?: number; purrPitch?: number; volume?: number }
}

/**
 * Kinds of recorded sound. meow/mew/trill/purr/hiss match the words in a speech bubble; loud is
 * a demanding meow (a word in CAPS); petting is a purr loop while stroked, pettingSleepy the
 * drowsy one.
 */
export type SoundSlot =
  'meow' | 'loud' | 'mew' | 'chirp' | 'trill' | 'purr' | 'hiss' | 'petting' | 'pettingSleepy'

/** What the overlays get when they load a pet: its config and the bytes of each sheet and sound. */
export interface PetBundle {
  config: PetConfig
  sheets: Record<string, Uint8Array>
  sounds: Record<string, Uint8Array>
}

/**
 * Where the cat is, as a path over time, so the overlays can animate it smoothly without a
 * message every frame. Positions are screen coordinates (DIPs). The point is the cat's feet,
 * except while held, when it is the scruff under the cursor. Times are Date.now() milliseconds.
 */
export type Motion =
  | { kind: 'still'; x: number; y: number }
  /** Walking (vx), or climbing a wall (vy, up is negative). */
  | { kind: 'line'; x: number; y: number; vx: number; vy?: number; t0: number; t1: number }
  | {
      kind: 'fall'
      x: number
      y: number
      vx: number
      vy: number
      t0: number
      floorY: number
      minX: number
      maxX: number
    }
  | { kind: 'held' }

/** Things the cat uses that are drawn next to it. */
export interface Bowl {
  x: number
  y: number
  full: boolean
  /** What is in it (or was, once eaten). */
  food: Food
}

/** A thing lying about (or falling, or in the cat's mouth), for the overlays to draw. */
export interface ItemView {
  id: number
  kind: ItemKind
  /** Where it is: resting ('still') or falling ('fall'). Ignored while carried. */
  motion: Motion
  /** In the cat's mouth. */
  carried: boolean
}

export interface CatState {
  anim: AnimName
  /** 1 = facing right, -1 = facing left. */
  facing: 1 | -1
  motion: Motion
  hidden: boolean
  /**
   * A bubble above its head asking for something: food, or (as a reminder) a break, or bed when
   * it is very late.
   */
  need: 'food' | 'break' | 'sleep' | null
  /** Its water bowl, if it has one out. */
  water: Point | null
  bowl: Bowl | null
  /** Laser play: a red dot is drawn at the cursor and the cat chases it. */
  laser: boolean
  /** A speech bubble: cat sounds only, shown until `until` (Date.now() ms). */
  say: { text: string; until: number } | null
  /** Its bed, out while the mind sleeps (no AI quota left, or offline). */
  bed: { x: number; y: number } | null
  /** Low on AI quota: slow blinks, yawns, thinks less often. */
  drowsy: boolean
  /**
   * Windows in front of the one it is on (screen DIPs). The overlays hide the cat wherever they
   * overlap it, so it looks inside its window. Empty on the floor or in the air.
   */
  cover: Rect[]
  /** Toys and snacks lying about, falling, or carried. */
  items: ItemView[]
  /** Goes up by one on every change. */
  seq: number
}

/** 0 to 100 each. Hunger goes up as it gets hungry. */
export interface Stats {
  hunger: number
  energy: number
  affection: number
}

export const MOODS = [
  'happy',
  'clingy',
  'playful',
  'sleepy',
  'hungry',
  'sulky',
  'content',
  'bored',
  'curious',
  'grumpy'
] as const
export type Mood = (typeof MOODS)[number]

/**
 * How the AI mind is doing. awake: thinking normally. drowsy: quota running low, thinks less.
 * asleep: every key and model is used up; the cat sleeps in its bed until the quota comes back.
 * offline: Groq cannot be reached; the cat sleeps in its bed and the mind keeps checking.
 */
export type MindState = 'awake' | 'drowsy' | 'asleep' | 'offline'

// ---------- Meet your pet (first-run setup) ----------

export type Gender = 'boy' | 'girl' | 'secret'
export type Age = 'kitten' | 'adult' | 'senior'
export type Annoyance = 'mild' | 'medium' | 'chaos'

/** JM's answers in the setup window. Every list needs at least one pick. */
export interface PetProfile {
  name: string
  gender: Gender
  age: Age
  species: 'cat'
  /** Picked from the trait chips. */
  traits: string[]
  /** In JM's own words. */
  description: string
  likes: string[]
  dislikes: string[]
  /** What the pet calls JM. */
  callsMe: string
  /** What JM mostly does on the PC. */
  activities: string[]
  /** When JM is usually on. */
  schedule: string[]
  /** Why JM wants a pet, picked from chips. */
  reasons: string[]
  /** Anything else (optional). */
  reasonNote: string
  annoyance: Annoyance
}

/** Who the pet is, written by the AI from the profile once, then kept. */
export interface SoulCard {
  personality: string
  quirks: string[]
  likes: string[]
  dislikes: string[]
  /** How its meows sound, so the soul stays in character. */
  voice: string
  firstSay: string
  firstDiary: string
}

export interface SetupInfo {
  profile: PetProfile | null
  defaults: PetProfile
  card: SoulCard | null
  /** Which keys are saved (never the keys themselves). */
  keys: { key1: boolean; key2: boolean; fromEnv: boolean }
}

export type MeetResult = { ok: true; card: SoulCard } | { ok: false; error: string }

/** What the preload script exposes to the setup window as `window.pusaSetup`. */
export interface SetupApi {
  load(): Promise<SetupInfo>
  /** Saves the answers (and any new keys), then has the AI write the soul card. */
  meet(profile: PetProfile, keys: { key1?: string; key2?: string }): Promise<MeetResult>
  /** Only after the AI failed: saves the answers with a basic card made without the AI. */
  basicCard(profile: PetProfile): Promise<SoulCard>
  /** Saves new answers but keeps the personality it already has (null if it has none). */
  keep(profile: PetProfile): Promise<SoulCard | null>
  done(): void
  openGroq(): void
}

// ---------- The diary: one entry the cat writes every three days ----------

/** What happened over the days an entry covers, shown under it. */
export interface DiaryStats {
  pets: number
  feeds: number
  treats: number
  tosses: number
  catches: number
  laserGames: number
  /** Times JM talked to the cat (voice or typing). */
  talks: number
  activeHours: number
  lateNightHours: number
  /** JM's most used apps, most first, with hours. */
  topApps: { app: string; hours: number }[]
  topMood: Mood | null
}

export interface DiaryEntry {
  id: string
  /** Date.now() ms: the days it covers. */
  from: number
  to: number
  writtenAt: number
  title: string
  /** One paragraph in the cat's own voice, cat sounds and all. */
  text: string
  mood: Mood
  stats: DiaryStats
}

export interface DiaryInfo {
  name: string
  /** Newest first. */
  entries: DiaryEntry[]
  adoptedAt: number | null
  /** When the next entry is due. */
  nextAt: number | null
  /** Achievements it has earned, oldest first. */
  milestones: Milestone[]
  /** The achievement it is closest to earning next, if any are left. */
  nextUp: { title: string; how: string; have: number; goal: number } | null
}

export interface Milestone {
  id: string
  title: string
  how: string
  skinLabel: string
  /** When it was earned (ms). */
  at: number
}

/** What the preload script exposes to the diary window as `window.pusaDiary`. */
export interface DiaryApi {
  load(): Promise<DiaryInfo>
  onChange(cb: () => void): () => void
}

/** JM's preferences, saved in AppData. */
export interface Prefs {
  /** Meows and purrs out loud when it talks. */
  sounds: boolean
  /** Lets it knock windows down (minimize) and pause videos, putting them back later. */
  mischief: boolean
  /** Its look: a skin (an outfit), or 'seasonal' to change with the date. */
  skin: SkinChoice
  /** Opens when Windows starts (the installed app only). */
  startWithWindows: boolean
  /** It reminds JM to take breaks (and, very late, to go to bed). */
  reminders: boolean
  /** From 10 p.m. to 7 a.m.: no sounds, and far fewer meows. */
  quietNights: boolean
  /** How big the cat is. */
  size: CatSize
  /** How loud its sounds are, 0 to 1 (0.7 is how it always sounded). */
  volume: number
  /** Minutes at the PC without a real pause before it reminds JM to take a break. */
  reminderMinutes: ReminderMinutes
  /** How naughty it is when mischief is on. */
  mischiefLevel: MischiefLevel
  /**
   * Shown in screen shares, recordings and PowerPoint slideshows. Off: screen shares and
   * recordings leave it out, and it steps out of sight while a slideshow is on screen.
   */
  showInShares: boolean
  /** JM's birthday, "MM-DD", or null if JM did not say. */
  birthday: string | null
}

export type MischiefLevel = 'rare' | 'normal' | 'chaos'
export const MISCHIEF_LEVELS: MischiefLevel[] = ['rare', 'normal', 'chaos']
export type ReminderMinutes = 30 | 50 | 90
export const REMINDER_MINUTES: ReminderMinutes[] = [30, 50, 90]

// ---------- Talking to the cat (voice or typing) ----------

/** Where a conversation turn is, shown in the talk bar. */
export type TalkState =
  | { phase: 'ready' }
  | { phase: 'listening' }
  | { phase: 'hearing' } // speech is being turned into text
  | { phase: 'thinking'; heard: string }
  | {
      phase: 'done'
      heard: string
      /** What the cat said back (cat sounds), or '' when it only acted. */
      reply: string
      /** command: a trick it did; refused: a trick it would not do; chat: the AI answered. */
      kind: 'command' | 'refused' | 'chat' | 'sleepy'
    }
  | { phase: 'error'; message: string }

export interface TalkOpen {
  mode: 'listen' | 'type'
  name: string
  hotkey: string
}

/** What the preload script exposes to the talk bar as `window.pusaTalk`. */
export interface TalkApi {
  onOpen(cb: (o: TalkOpen) => void): () => void
  onState(cb: (s: TalkState) => void): () => void
  /** The hotkey was pressed again while listening: stop now and send. */
  onStop(cb: () => void): () => void
  sendText(text: string): void
  sendAudio(audio: Uint8Array, mime: string): void
  /** Listening ended with nothing worth sending, or the mic failed. */
  nothing(reason: 'silence' | 'mic-error' | 'cancel'): void
  close(): void
}

/** What the preload script exposes to the overlay as `window.pusa`. */
export interface PusaApi {
  /** This overlay's screen area. */
  bounds(): Promise<Rect>
  loadPet(): Promise<PetBundle>
  catState(): Promise<CatState>
  onCatState(cb: (state: CatState) => void): () => void
  onCursor(cb: (p: Point) => void): () => void
  /** True while the cursor is over the cat, so this window takes the mouse instead of passing it through. */
  setInteractive(on: boolean): void
  /** What is under the cursor on this overlay: the cat, a toy (its id), or nothing. */
  hover(target: 'cat' | number | null): void
  grab(): void
  release(): void
  click(): void
  /** The cursor moved this many pixels across the cat without clicking: petting. */
  stroke(distance: number): void
  showMenu(): void
  prefs(): Promise<Prefs>
  onPrefs(cb: (p: Prefs) => void): () => void
}

// ---------- The cat's menu (its own window, in the app's style) ----------

/** Everything the menu shows, read each time it opens. */
export interface MenuData {
  name: string
  mood: Mood
  stats: Stats
  /** "Mind: awake · 994 thoughts left" and so on. */
  mind: string
  hotkey: string
  laser: boolean
  hidden: boolean
  sounds: boolean
  mischief: boolean
  skin: SkinChoice
  startWithWindows: boolean
  reminders: boolean
  quietNights: boolean
  size: CatSize
  volume: number
  reminderMinutes: ReminderMinutes
  mischiefLevel: MischiefLevel
  showInShares: boolean
  birthday: string | null
  /** What it has knocked over and not put back yet: windows still down, a video it paused. */
  mess: { windows: number; video: boolean }
  /** Pusa's version, for the settings page. */
  version: string
  hasProfile: boolean
  /** Developer items are shown. */
  dev: boolean
  achievements: AchievementData
}

export type MenuCommand =
  | 'come'
  | 'treat'
  | 'laser'
  | 'sit'
  | 'walk'
  | 'sleep'
  | 'roll'
  | 'dance'
  | 'away'
  | 'feed'
  | 'water'

export type MenuAction =
  | { do: 'talk' }
  | { do: 'command'; command: MenuCommand }
  | { do: 'feed'; food: Food }
  | { do: 'give'; kind: Exclude<ItemKind, 'spilled'> }
  | { do: 'skin'; skin: SkinChoice }
  | { do: 'hidden'; on: boolean }
  | { do: 'sounds'; on: boolean }
  | { do: 'mischief'; on: boolean }
  | { do: 'startup'; on: boolean }
  | { do: 'reminders'; on: boolean }
  | { do: 'quiet'; on: boolean }
  | { do: 'size'; size: CatSize }
  | { do: 'volume'; value: number }
  | { do: 'reminderMinutes'; minutes: ReminderMinutes }
  | { do: 'mischiefLevel'; level: MischiefLevel | 'off' }
  | { do: 'shares'; on: boolean }
  | { do: 'birthday'; date: string | null }
  | { do: 'bringBack' }
  | { do: 'logs' }
  | { do: 'diary' }
  | { do: 'setup' }
  | { do: 'think' }
  | { do: 'writeDiary' }
  | { do: 'empty' }
  | { do: 'devtools' }
  | { do: 'quit' }

export interface MenuApi {
  data(): Promise<MenuData>
  /** The menu was opened again: read fresh data and go back to the main page. */
  onOpen(cb: () => void): () => void
  act(a: MenuAction): void
  /** The content's height, so the window fits it. */
  size(height: number): void
  close(): void
}
