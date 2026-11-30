import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import type { MindState, Mood, Stats } from '../shared/types'
import type { CatCommand } from './body/cat'

export interface TrayActions {
  petName: () => string
  status: () => { mood: Mood; stats: Stats; laser: boolean; hidden: boolean }
  mind: () => { state: MindState; until: number | null; requestsLeft: number | null }
  command: (c: CatCommand) => void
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

/** Five dots, filled by how high a 0-100 value is. */
export function dots(value: number): string {
  const filled = Math.round(Math.min(Math.max(value, 0), 100) / 20)
  return '●'.repeat(filled) + '○'.repeat(5 - filled)
}

export function statusLine(s: Stats): string {
  return `Fed ${dots(100 - s.hunger)}   Energy ${dots(s.energy)}   Love ${dots(s.affection)}`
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

/** The cat's menu, used by the tray icon and by right-clicking the cat. */
export function buildMenu(a: TrayActions): Menu {
  const { mood, stats, laser, hidden } = a.status()
  const items: MenuItemConstructorOptions[] = [
    { label: `${a.petName()} · ${mood}`, enabled: false },
    { label: statusLine(stats), enabled: false },
    { label: mindLine(a.mind()), enabled: false },
    { type: 'separator' },
    { label: `Talk to ${a.petName()}…`, accelerator: a.hotkey, click: a.talk },
    { type: 'separator' },
    { label: 'Come here', click: () => a.command('come') },
    { label: 'Feed', click: () => a.command('feed') },
    { label: 'Give a treat', click: () => a.command('treat') },
    { label: 'Play laser', type: 'checkbox', checked: laser, click: () => a.command('laser') },
    { type: 'separator' },
    { label: 'Sit', click: () => a.command('sit') },
    { label: 'Walk around', click: () => a.command('walk') },
    { label: 'Sleep', click: () => a.command('sleep') },
    {
      label: 'Tricks',
      submenu: [
        { label: 'Roll over', click: () => a.command('roll') },
        { label: 'Dance', click: () => a.command('dance') },
        { label: 'Go away', click: () => a.command('away') }
      ]
    },
    { type: 'separator' },
    hidden
      ? { label: 'Show', click: () => a.setHidden(false) }
      : { label: 'Hide', click: () => a.setHidden(true) },
    {
      label: 'Sounds',
      type: 'checkbox',
      checked: a.sounds(),
      click: () => a.setSounds(!a.sounds())
    },
    {
      label: 'Mischief (minimize, pause videos)',
      type: 'checkbox',
      checked: a.mischief(),
      click: () => a.setMischief(!a.mischief())
    },
    { label: `Read ${a.petName()}'s diary`, click: a.openDiary, enabled: a.hasProfile() },
    { label: a.hasProfile() ? 'Pet settings…' : 'Meet your pet…', click: a.openSetup }
  ]
  if (a.thinkNow) items.push({ label: 'Think now (dev)', click: a.thinkNow })
  if (a.writeDiaryNow) items.push({ label: 'Write diary now (dev)', click: a.writeDiaryNow })
  if (a.simulateEmpty)
    items.push({ label: 'Pretend quota ran out, 2 min (dev)', click: a.simulateEmpty })
  if (a.openDevTools) items.push({ label: 'Dev tools', click: a.openDevTools })
  items.push({ type: 'separator' }, { label: 'Quit', click: a.quit })
  return Menu.buildFromTemplate(items)
}

export function createTray(iconPath: string, a: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath))
  // Build the menu when it opens, so the stats and Hide/Show are always current.
  const open = (): void => tray.popUpContextMenu(buildMenu(a))
  tray.on('click', open)
  tray.on('right-click', open)
  updateTooltip(tray, a)
  return tray
}

export function updateTooltip(tray: Tray, a: TrayActions): void {
  const { mood } = a.status()
  const { state } = a.mind()
  const resting = state === 'asleep' || state === 'offline'
  tray.setToolTip(resting ? `${a.petName()} is asleep in bed` : `${a.petName()} is ${mood}`)
}
