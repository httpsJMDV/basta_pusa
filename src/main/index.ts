import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { electronApp, is } from '@electron-toolkit/utils'
import trayIcon from '../../resources/tray.png?asset'
import { Cat } from './body/cat'
import { World, type Screen } from './body/world'
import { CursorWatcher } from './cursor'
import { Overlays } from './overlays'
import { loadPet } from './pets'
import { buildMenu, createTray, type TrayActions } from './tray'

// Only one cat at a time: a second launch just quits.
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(start)

// Overlays get closed and rebuilt when monitors change; that must not quit the app.
app.on('window-all-closed', () => {})

function readScreens(): Screen[] {
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor
  }))
}

function start(): void {
  electronApp.setAppUserModelId('com.basta.pusa')

  const pet = loadPet('cat')
  const world = new World()
  world.setScreens(readScreens(), screen.getPrimaryDisplay().id)

  const overlays = new Overlays(join(__dirname, '../preload/index.js'), (win) => {
    if (is.dev && process.env['ELECTRON_RENDERER_URL'])
      win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    else win.loadFile(join(__dirname, '../renderer/index.html'))
  })
  overlays.build(screen.getAllDisplays())

  const cursor = new CursorWatcher(
    () => screen.getCursorScreenPoint(),
    (p) => overlays.broadcast('cursor', p)
  )

  const cat = new Cat({
    pet: pet.config,
    world,
    now: Date.now,
    random: Math.random,
    cursor: () => cursor.last(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    emit: (state) => overlays.broadcast('cat:state', state)
  })

  const actions: TrayActions = {
    petName: () => pet.config.name,
    isHidden: () => cat.current.hidden,
    command: (c) => cat.command(c),
    setHidden: (hidden) => {
      cat.setHidden(hidden)
      overlays.setVisible(!hidden)
    },
    openDevTools: is.dev ? () => overlays.openDevTools() : undefined,
    quit: () => app.quit()
  }
  createTray(trayIcon, actions)

  ipcMain.handle('overlay:bounds', (e) => overlays.boundsFor(e.sender))
  ipcMain.handle('pet:load', () => pet)
  ipcMain.handle('cat:get', () => cat.current)
  ipcMain.on('overlay:interactive', (e, on: boolean) =>
    overlays.setInteractive(e.sender, on === true)
  )
  ipcMain.on('cat:grab', () => cat.grab())
  ipcMain.on('cat:release', () => cat.release(cursor.velocity()))
  ipcMain.on('cat:click', () => cat.click())
  ipcMain.on('menu:show', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) buildMenu(actions).popup({ window: win })
  })

  // Monitors plugged in or out, scaling changed, taskbar moved.
  let layout = JSON.stringify(readScreens().map((s) => s.bounds))
  let pending: ReturnType<typeof setTimeout> | null = null
  const screensChanged = (): void => {
    if (pending) clearTimeout(pending)
    pending = setTimeout(() => {
      const screens = readScreens()
      world.setScreens(screens, screen.getPrimaryDisplay().id)
      const next = JSON.stringify(screens.map((s) => s.bounds))
      if (next !== layout) {
        layout = next
        overlays.build(screen.getAllDisplays())
      }
      cat.screensChanged()
    }, 400)
  }
  screen.on('display-added', screensChanged)
  screen.on('display-removed', screensChanged)
  screen.on('display-metrics-changed', screensChanged)

  cursor.start()
  cat.start()

  app.on('before-quit', () => {
    cursor.stop()
    overlays.closeAll()
  })
}
