import { BrowserWindow, type Display, type WebContents } from 'electron'
import type { Rect } from '../shared/types'

interface Overlay {
  win: BrowserWindow
  bounds: Rect
  interactive: boolean
}

/**
 * One see-through, always-on-top window per monitor. Clicks pass through to the apps below,
 * except while the cursor is over the cat.
 */
export class Overlays {
  private overlays: Overlay[] = []
  /** JM's "Hidden" switch. */
  private visible = true
  /** Left out of screen shares and recordings. */
  private protect = false

  constructor(
    private readonly preload: string,
    private readonly load: (win: BrowserWindow) => void
  ) {}

  build(displays: Display[]): void {
    this.closeAll()
    for (const d of displays) this.overlays.push(this.create(d))
  }

  private create(d: Display): Overlay {
    // One pixel shorter than the monitor, so Windows never mistakes it for a full-screen app
    // (which can hide the taskbar or turn on Focus Assist).
    const bounds = {
      x: d.bounds.x,
      y: d.bounds.y,
      width: d.bounds.width,
      height: d.bounds.height - 1
    }
    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      type: 'toolbar', // keeps it out of Alt+Tab
      webPreferences: {
        preload: this.preload,
        sandbox: false,
        backgroundThrottling: false,
        // Its meows play without a click first.
        autoplayPolicy: 'no-user-gesture-required'
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setIgnoreMouseEvents(true, { forward: true })
    win.setBounds(bounds) // again after creation: Windows can shift it on monitors with other scaling
    if (this.protect) win.setContentProtection(true)
    win.once('ready-to-show', () => {
      if (this.visible) win.showInactive()
    })
    this.load(win)
    return { win, bounds, interactive: false }
  }

  boundsFor(sender: WebContents): Rect | null {
    return this.find(sender)?.bounds ?? null
  }

  setInteractive(sender: WebContents, on: boolean): void {
    const o = this.find(sender)
    if (!o || o.interactive === on) return
    o.interactive = on
    o.win.setIgnoreMouseEvents(!on, { forward: true })
  }

  setVisible(visible: boolean): void {
    this.visible = visible
    for (const o of this.overlays) {
      if (o.win.isDestroyed()) continue
      if (visible) o.win.showInactive()
      else o.win.hide()
    }
  }

  /**
   * Left out of screen shares, recordings and screenshots (Windows 10 2004 and later leave the
   * window out of the picture entirely), or shown in them like any other window.
   */
  setProtected(on: boolean): void {
    this.protect = on
    for (const o of this.overlays) if (!o.win.isDestroyed()) o.win.setContentProtection(on)
  }

  broadcast(channel: string, payload: unknown): void {
    for (const o of this.overlays) {
      if (!o.win.isDestroyed()) o.win.webContents.send(channel, payload)
    }
  }

  openDevTools(): void {
    for (const o of this.overlays) o.win.webContents.openDevTools({ mode: 'detach' })
  }

  closeAll(): void {
    for (const o of this.overlays) {
      if (!o.win.isDestroyed()) o.win.destroy()
    }
    this.overlays = []
  }

  /** True for one of these overlay windows. */
  owns(win: BrowserWindow): boolean {
    return this.overlays.some((o) => o.win === win)
  }

  private find(sender: WebContents): Overlay | undefined {
    return this.overlays.find((o) => !o.win.isDestroyed() && o.win.webContents.id === sender.id)
  }
}
