import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron'
import type { CatCommand } from './body/cat'

export interface TrayActions {
  petName: () => string
  isHidden: () => boolean
  command: (c: CatCommand) => void
  setHidden: (hidden: boolean) => void
  openDevTools?: () => void
  quit: () => void
}

/** The cat's menu, used by the tray icon and by right-clicking the cat. */
export function buildMenu(a: TrayActions): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: a.petName(), enabled: false },
    { type: 'separator' },
    { label: 'Come here', click: () => a.command('come') },
    { label: 'Sit', click: () => a.command('sit') },
    { label: 'Walk around', click: () => a.command('walk') },
    { label: 'Sleep', click: () => a.command('sleep') },
    { type: 'separator' },
    a.isHidden()
      ? { label: 'Show', click: () => a.setHidden(false) }
      : { label: 'Hide', click: () => a.setHidden(true) }
  ]
  if (a.openDevTools) items.push({ label: 'Dev tools', click: a.openDevTools })
  items.push({ type: 'separator' }, { label: 'Quit', click: a.quit })
  return Menu.buildFromTemplate(items)
}

export function createTray(iconPath: string, a: TrayActions): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath))
  tray.setToolTip(a.petName())
  // Build the menu when it opens, so Hide/Show is always right.
  const open = (): void => tray.popUpContextMenu(buildMenu(a))
  tray.on('click', open)
  tray.on('right-click', open)
  return tray
}
