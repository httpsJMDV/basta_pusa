import { Tray, nativeImage } from 'electron'
import type { AchievementData } from '../shared/achievements'
import type { Food, ItemKind } from '../shared/items'
import type { CatSize } from '../shared/pet'
import type { SkinChoice } from '../shared/skins'
import type { MindState, Mood, Stats } from '../shared/types'
import type { CatCommand } from './body/cat'

/** Everything the cat's menu can show and do (the menu itself is menuWindow + the menu page). */
export interface TrayActions {
  petName: () => string
  status: () => { mood: Mood; stats: Stats; laser: boolean; hidden: boolean }
  mind: () => { state: MindState; until: number | null; requestsLeft: number | null }
  command: (c: CatCommand) => void
  feedWith: (food: Food) => void
  give: (kind: Exclude<ItemKind, 'spilled'>) => void
  setHidden: (hidden: boolean) => void
  openSetup: () => void
  openDiary: () => void
  /** Opens the talk bar for typing (the hotkey opens it for speaking). */
  talk: () => void
  hotkey: string
  sounds: () => boolean
  setSounds: (on: boolean) => void
  mischief: () => boolean
  setMischief: (on: boolean) => void
  startWithWindows: () => boolean
  setStartWithWindows: (on: boolean) => void
  reminders: () => boolean
  setReminders: (on: boolean) => void
  quietNights: () => boolean
  setQuietNights: (on: boolean) => void
  size: () => CatSize
  setSize: (size: CatSize) => void
  skin: () => SkinChoice
  setSkin: (skin: SkinChoice) => void
  achievements: () => AchievementData
  hasProfile: () => boolean
  /** Developer only: ask the soul for a plan right now. */
  thinkNow?: () => void
  /** Developer only: write a diary entry now instead of waiting three days. */
  writeDiaryNow?: () => void
  /** Developer only: pretend the quota ran out, to see the cat go to bed. */
  simulateEmpty?: () => void
  openDevTools?: () => void
  quit: () => void
}

/** How the AI mind is doing, in a few words. */
export function mindLine(m: {
  state: MindState
  until: number | null
  requestsLeft: number | null
}): string {
  switch (m.state) {
    case 'awake':
      return m.requestsLeft === null
        ? 'Mind: awake'
        : `Mind: awake · ${m.requestsLeft.toLocaleString()} thoughts left`
    case 'drowsy':
      return 'Mind: drowsy, running low on thoughts'
    case 'asleep': {
      if (!m.until) return 'Mind: asleep in bed'
      const time = new Date(m.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      return `Mind: asleep in bed until ${time}`
    }
    case 'offline':
      return 'Mind: offline, checking again soon'
  }
}

/** The tray icon; a click (either button) opens the cat's menu. */
export function createTray(iconPath: string, a: TrayActions, openMenu: () => void): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath))
  tray.on('click', openMenu)
  tray.on('right-click', openMenu)
  updateTooltip(tray, a)
  return tray
}

export function updateTooltip(tray: Tray, a: TrayActions): void {
  const { mood } = a.status()
  const { state } = a.mind()
  const resting = state === 'asleep' || state === 'offline'
  tray.setToolTip(resting ? `${a.petName()} is asleep in bed` : `${a.petName()} is ${mood}`)
}
