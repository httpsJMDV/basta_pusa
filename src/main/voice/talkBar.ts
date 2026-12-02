import { BrowserWindow, screen } from 'electron'
import type { TalkOpen, TalkState } from '../../shared/types'

const WIDTH = 560
const HEIGHT = 160

/**
 * The small bar that floats above the cat while you talk to it: it listens (voice) or takes
 * typing. Made once and hidden between uses, so the hotkey opens it instantly.
 */
export class TalkBar {
  private win: BrowserWindow | null = null
  private protect = false
  private ready = false
  private waiting: TalkOpen | null = null
  private mode: TalkOpen['mode'] | null = null
  private listening = false
  private hideTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly preload: string,
    private readonly load: (win: BrowserWindow) => void
  ) {}

  get webContentsId(): number | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.id : null
  }

  /** True while it is recording (the hotkey then means "stop and send"). */
  get isListening(): boolean {
    return this.listening
  }

  /** Shows the bar just above the cat (its head at `near`) and starts listening or typing. */
  open(o: TalkOpen, near: { x: number; y: number }): void {
    const win = this.ensure()
    this.cancelHide()
    this.mode = o.mode
    this.listening = o.mode === 'listen'
    const wa = screen.getDisplayNearestPoint({
      x: Math.round(near.x),
      y: Math.round(near.y)
    }).workArea
    const x = Math.round(
      Math.min(Math.max(near.x - WIDTH / 2, wa.x + 8), wa.x + wa.width - WIDTH - 8)
    )
    const y = Math.round(
      Math.min(Math.max(near.y - HEIGHT - 12, wa.y + 8), wa.y + wa.height - HEIGHT - 8)
    )
    win.setBounds({ x, y, width: WIDTH, height: HEIGHT })
    // Voice: show without taking focus from the app you are in. Typing: take focus.
    if (o.mode === 'listen') win.showInactive()
    else {
      win.show()
      win.focus()
    }
    if (this.ready) win.webContents.send('talk:open', o)
    else this.waiting = o
  }

  state(s: TalkState): void {
    if (s.phase !== 'listening') this.listening = false
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('talk:state', s)
    // After a spoken turn, the bar goes away by itself; when typing, it stays for more.
    if ((s.phase === 'done' || s.phase === 'error') && this.mode === 'listen') this.hideIn(4000)
  }

  /** The hotkey again while listening: stop recording and send what was said. */
  stopListening(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('talk:stop')
  }

  /** Recording ended (sent, silent or failed). */
  doneListening(): void {
    this.listening = false
  }

  /** Left out of screen shares and recordings (JM's presentations switch). */
  setProtected(on: boolean): void {
    this.protect = on
    if (this.win && !this.win.isDestroyed()) this.win.setContentProtection(on)
  }

  hide(): void {
    this.cancelHide()
    this.listening = false
    this.mode = null
    if (this.win && !this.win.isDestroyed()) this.win.hide()
  }

  destroy(): void {
    this.cancelHide()
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  private hideIn(ms: number): void {
    this.cancelHide()
    this.hideTimer = setTimeout(() => this.hide(), ms)
  }

  private cancelHide(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    const win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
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
      alwaysOnTop: true,
      type: 'toolbar', // keeps it out of Alt+Tab
      webPreferences: { preload: this.preload, sandbox: false, backgroundThrottling: false }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    if (this.protect) win.setContentProtection(true)
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('did-finish-load', () => {
      this.ready = true
      if (this.waiting) win.webContents.send('talk:open', this.waiting)
      this.waiting = null
    })
    win.on('closed', () => {
      this.win = null
      this.ready = false
    })
    this.win = win
    this.ready = false
    this.load(win)
    return win
  }
}
