import { BrowserWindow, screen } from 'electron'
import type { Point } from '../shared/types'

const WIDTH = 362

/**
 * The cat's menu, its own small window in the app's style (the plain Windows menu cannot be
 * styled). It opens at the cursor, fits its content, and goes away when you click elsewhere.
 */
export class MenuWindow {
  private win: BrowserWindow | null = null
  private ready = false
  private at: Point = { x: 0, y: 0 }
  private height = 560
  private protect = false

  constructor(
    private readonly preload: string,
    private readonly load: (win: BrowserWindow) => void
  ) {}

  get webContentsId(): number | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.id : null
  }

  open(at: Point): void {
    const win = this.ensure()
    this.at = at
    this.place()
    win.show()
    win.focus()
    if (this.ready) win.webContents.send('menu:open')
  }

  /** The content's height changed. */
  size(height: number): void {
    this.height = Math.max(120, Math.min(900, Math.round(height)))
    if (this.win?.isVisible()) this.place()
  }

  /** A picture of the menu as it is now (developers: checking how it looks). */
  async capture(): Promise<Electron.NativeImage | null> {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.capturePage() : null
  }

  hide(): void {
    if (this.win && !this.win.isDestroyed()) this.win.hide()
  }

  /** Left out of screen shares and recordings (JM's presentations switch). */
  setProtected(on: boolean): void {
    this.protect = on
    if (this.win && !this.win.isDestroyed()) this.win.setContentProtection(on)
  }

  destroy(): void {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  /** Beside the cursor, kept on screen: above it when there is no room below (the tray). */
  private place(): void {
    if (!this.win) return
    const wa = screen.getDisplayNearestPoint({
      x: Math.round(this.at.x),
      y: Math.round(this.at.y)
    }).workArea
    const h = Math.min(this.height, wa.height - 16)
    let x = this.at.x + 6
    if (x + WIDTH > wa.x + wa.width - 8) x = this.at.x - WIDTH - 6
    let y = this.at.y + 6
    if (y + h > wa.y + wa.height - 8) y = this.at.y - h - 6
    x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - WIDTH - 8))
    y = Math.max(wa.y + 8, Math.min(y, wa.y + wa.height - h - 8))
    this.win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height: h })
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    const win = new BrowserWindow({
      width: WIDTH,
      height: this.height,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      webPreferences: { preload: this.preload, sandbox: false }
    })
    win.setAlwaysOnTop(true, 'pop-up-menu')
    if (this.protect) win.setContentProtection(true)
    win.on('blur', () => win.hide())
    win.on('page-title-updated', (e) => e.preventDefault())
    win.webContents.once('did-finish-load', () => {
      this.ready = true
    })
    this.load(win)
    this.win = win
    return win
  }
}
