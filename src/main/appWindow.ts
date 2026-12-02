import { BrowserWindow, shell } from 'electron'

export interface AppWindowOptions {
  title: string
  width: number
  height: number
  minWidth?: number
  minHeight?: number
  resizable: boolean
}

export interface AppWindowHooks {
  /** Return false to keep the window open (the user changed their mind). */
  confirmClose?: (win: BrowserWindow) => boolean
  onClosed?: () => void
}

/**
 * A normal app window (Meet your pet, the diary). It shows in the taskbar only while open;
 * once closed, Pusa is back to living in the tray.
 */
export class AppWindow {
  private win: BrowserWindow | null = null
  private closingOnPurpose = false

  constructor(
    private readonly opts: AppWindowOptions,
    private readonly preload: string,
    private readonly icon: string,
    private readonly load: (win: BrowserWindow) => void,
    private readonly hooks: AppWindowHooks = {}
  ) {}

  get webContentsId(): number | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.id : null
  }

  get isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed()
  }

  /** A picture of the window as it is now (developers: checking how it looks). */
  async capture(): Promise<Electron.NativeImage | null> {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.capturePage() : null
  }

  open(title = this.opts.title): void {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore()
      this.win.setTitle(title)
      this.win.show()
      this.win.focus()
      return
    }
    const win = new BrowserWindow({
      width: this.opts.width,
      height: this.opts.height,
      minWidth: this.opts.minWidth,
      minHeight: this.opts.minHeight,
      show: false,
      resizable: this.opts.resizable,
      maximizable: this.opts.resizable,
      fullscreenable: false,
      title,
      icon: this.icon,
      backgroundColor: '#faf8f5',
      autoHideMenuBar: true,
      webPreferences: { preload: this.preload, sandbox: false }
    })
    win.setMenu(null)
    win.once('ready-to-show', () => win.show())
    // Links open in the real browser, never inside the app; the page itself never navigates.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.on('page-title-updated', (e) => e.preventDefault()) // keep "Mochi's diary", not the page's <title>
    win.on('close', (e) => {
      if (this.closingOnPurpose || !this.hooks.confirmClose) return
      if (!this.hooks.confirmClose(win)) e.preventDefault()
    })
    win.on('closed', () => {
      this.win = null
      this.closingOnPurpose = false
      this.hooks.onClosed?.()
    })
    this.win = win
    this.load(win)
  }

  /** Closes without asking (the work in it is done). */
  close(): void {
    if (!this.win || this.win.isDestroyed()) return
    this.closingOnPurpose = true
    this.win.close()
  }

  send(channel: string): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel)
  }
}
