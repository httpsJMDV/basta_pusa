import koffi from 'koffi'
import { basename, extname } from 'node:path'
import type { Rect } from '../../shared/types'

// The app windows on the desktop, front to back, so the cat can walk on them and hide in them.
// A window's title is read only to tell a browser's tabs apart (kept as a number, a hash) and to
// notice a YouTube tab. Titles are never kept or sent anywhere.

export interface DesktopWindow {
  id: number
  /** Screen pixels (not DIPs): the visible frame, without the invisible resize border. */
  rect: Rect
  tab: number
  browser: boolean
  youtube: boolean
  /** The program's file name without .exe, lower case ("code", "chrome"). */
  program: string
  /** A slideshow (PowerPoint's slide show or presenter view, or Google Slides). */
  slides: boolean
}

type Api = {
  topWindow: (hwnd: number) => number
  nextWindow: (hwnd: number, cmd: number) => number
  visible: (hwnd: number) => boolean
  iconic: (hwnd: number) => boolean
  long: (hwnd: number, index: number) => number
  className: (hwnd: number, buf: Buffer, max: number) => number
  text: (hwnd: number, buf: Buffer, max: number) => number
  threadProcessId: (hwnd: number, pid: [number]) => number
  dwmAttr: (hwnd: number, attr: number, out: Buffer, size: number) => number
  showWindow: (hwnd: number, cmd: number) => boolean
  keyEvent: (vk: number, scan: number, flags: number, extra: number) => void
  openProcess: (access: number, inherit: boolean, pid: number) => unknown
  imageName: (handle: unknown, flags: number, buf: Buffer, size: [number]) => boolean
  closeHandle: (handle: unknown) => boolean
}

const GW_HWNDNEXT = 2
const GWL_EXSTYLE = -20
const WS_EX_TRANSPARENT = 0x20
const WS_EX_TOOLWINDOW = 0x80
const WS_EX_APPWINDOW = 0x40000
const WS_EX_NOACTIVATE = 0x8000000
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const SKIP_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'NotifyIconOverflowWindow',
  'Windows.UI.Core.CoreWindow',
  'XamlExplorerHostIslandWindow'
])
const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc'])

/**
 * Everyday apps. Any other program filling a whole screen (a game, a full-screen player) is
 * left alone: the cat stays on the floor there and never touches it.
 */
export const EVERYDAY_APPS = new Set([
  ...BROWSERS,
  'code',
  'cursor',
  'windowsterminal',
  'explorer',
  'devenv',
  'idea64',
  'studio64',
  'notepad',
  'notepad++',
  'winword',
  'excel',
  'powerpnt',
  'onenote',
  'figma',
  'claude',
  'discord',
  'spotify',
  'obsidian',
  'slack',
  'ms-teams',
  'teams',
  'zoom',
  'photoshop',
  'aseprite'
])
const MIN_W = 160
const MIN_H = 100

let api: Api | null | undefined

function load(): Api | null {
  if (api !== undefined) return api
  try {
    const user32 = koffi.load('user32.dll')
    const dwm = koffi.load('dwmapi.dll')
    const kernel32 = koffi.load('kernel32.dll')
    api = {
      topWindow: user32.func('intptr_t __stdcall GetTopWindow(intptr_t hWnd)'),
      nextWindow: user32.func('intptr_t __stdcall GetWindow(intptr_t hWnd, uint32_t cmd)'),
      visible: user32.func('bool __stdcall IsWindowVisible(intptr_t hWnd)'),
      iconic: user32.func('bool __stdcall IsIconic(intptr_t hWnd)'),
      long: user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hWnd, int index)'),
      className: user32.func(
        'int __stdcall GetClassNameW(intptr_t hWnd, _Out_ uint8_t *buf, int max)'
      ),
      text: user32.func('int __stdcall GetWindowTextW(intptr_t hWnd, _Out_ uint8_t *buf, int max)'),
      threadProcessId: user32.func(
        'uint32_t __stdcall GetWindowThreadProcessId(intptr_t hWnd, _Out_ uint32_t *pid)'
      ),
      dwmAttr: dwm.func(
        'int32_t __stdcall DwmGetWindowAttribute(intptr_t hWnd, uint32_t attr, _Out_ uint8_t *out, uint32_t size)'
      ),
      showWindow: user32.func('bool __stdcall ShowWindow(intptr_t hWnd, int cmd)'),
      keyEvent: user32.func(
        'void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'
      ),
      openProcess: kernel32.func(
        'void *__stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'
      ),
      imageName: kernel32.func(
        'bool __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint8_t *buf, _Inout_ uint32_t *size)'
      ),
      closeHandle: kernel32.func('bool __stdcall CloseHandle(void *h)')
    } as Api
  } catch (err) {
    console.error('Cannot read the desktop windows', err)
    api = null
  }
  return api
}

/** Program names by process id, so each is looked up once. */
const programs = new Map<number, string>()

function programOf(w: Api, pid: number): string {
  const known = programs.get(pid)
  if (known !== undefined) return known
  let name = ''
  const handle = w.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
  if (handle) {
    try {
      const buf = Buffer.alloc(1040)
      const size: [number] = [520]
      if (w.imageName(handle, 0, buf, size)) {
        const file = basename(buf.toString('utf16le', 0, size[0] * 2))
        name = basename(file, extname(file)).toLowerCase()
      }
    } finally {
      w.closeHandle(handle)
    }
  }
  if (programs.size > 500) programs.clear()
  programs.set(pid, name)
  return name
}

const textBuf = Buffer.alloc(1024)

function readText(fn: (h: number, b: Buffer, m: number) => number, hwnd: number): string {
  const n = fn(hwnd, textBuf, textBuf.length / 2)
  return n > 0 ? textBuf.toString('utf16le', 0, n * 2) : ''
}

/** FNV-1a: a short number standing for a title, so tabs can be told apart without keeping it. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * The app windows that can be seen, front to back: shown, not minimized, not hidden by Windows
 * (other virtual desktops, suspended apps), big enough, and not this app's own.
 */
export function listWindows(ownPid: number): DesktopWindow[] {
  const w = load()
  if (!w) return []
  const out: DesktopWindow[] = []
  const rect = Buffer.alloc(16)
  const cloaked = Buffer.alloc(4)
  const pid: [number] = [0]
  let hwnd = w.topWindow(0)
  for (let i = 0; hwnd && i < 4000; i++, hwnd = w.nextWindow(hwnd, GW_HWNDNEXT)) {
    if (!w.visible(hwnd) || w.iconic(hwnd)) continue
    const ex = Number(w.long(hwnd, GWL_EXSTYLE))
    if (ex & WS_EX_TRANSPARENT) continue // click-through overlays
    if (ex & WS_EX_TOOLWINDOW && !(ex & WS_EX_APPWINDOW)) continue // menus, tooltips, popups
    if (ex & WS_EX_NOACTIVATE && !(ex & WS_EX_APPWINDOW)) continue
    if (w.dwmAttr(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0 && cloaked.readUInt32LE(0) !== 0) continue
    w.threadProcessId(hwnd, pid)
    if (pid[0] === ownPid) continue
    if (SKIP_CLASSES.has(readText(w.className, hwnd))) continue
    const title = readText(w.text, hwnd)
    if (!title) continue
    if (w.dwmAttr(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, 16) !== 0) continue
    const left = rect.readInt32LE(0)
    const top = rect.readInt32LE(4)
    const width = rect.readInt32LE(8) - left
    const height = rect.readInt32LE(12) - top
    if (width < MIN_W || height < MIN_H) continue
    const program = programOf(w, pid[0])
    const browser = BROWSERS.has(program)
    out.push({
      id: Number(hwnd),
      rect: { x: left, y: top, width, height },
      tab: hash(title),
      browser,
      youtube: browser && /youtube/i.test(title),
      program,
      slides:
        (program === 'powerpnt' && /slide ?show|presenter view/i.test(title)) ||
        (browser && /google slides/i.test(title))
    })
  }
  return out
}

const SW_MINIMIZE = 6
const SW_RESTORE = 9
const VK_MEDIA_PLAY_PAUSE = 0xb3
const KEYEVENTF_EXTENDEDKEY = 0x1
const KEYEVENTF_KEYUP = 0x2

/** Minimize a window (the cat knocked it down). Never closes anything. */
export function minimizeWindow(id: number): boolean {
  const w = load()
  if (!w || !w.visible(id) || w.iconic(id)) return false
  w.showWindow(id, SW_MINIMIZE)
  return w.iconic(id)
}

/** Is that window minimized? */
export function isMinimized(id: number): boolean {
  const w = load()
  return !!w && w.iconic(id)
}

/** Bring back a window, but only if it is still minimized (JM may have done it already). */
export function restoreWindow(id: number): boolean {
  const w = load()
  if (!w || !w.iconic(id)) return false
  w.showWindow(id, SW_RESTORE)
  return true
}

/** Press the media play/pause key, which pauses or plays whatever video or music is playing. */
export function pressPlayPause(): void {
  const w = load()
  if (!w) return
  w.keyEvent(VK_MEDIA_PLAY_PAUSE, 0, KEYEVENTF_EXTENDEDKEY, 0)
  w.keyEvent(VK_MEDIA_PLAY_PAUSE, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0)
}

const VK_LBUTTON = 0x01
const VK_RBUTTON = 0x02
const SM_SWAPBUTTON = 23

type MouseApi = { keyState: (vk: number) => number; metric: (i: number) => number }
let mouseApi: MouseApi | null | undefined

/**
 * Is the main mouse button held down right now (the real button, read from Windows)? Respects
 * left-handed mice (buttons swapped in Windows settings).
 */
export function mainButtonDown(): boolean {
  if (mouseApi === undefined) {
    try {
      const user32 = koffi.load('user32.dll')
      mouseApi = {
        keyState: user32.func('int16_t __stdcall GetAsyncKeyState(int vKey)'),
        metric: user32.func('int __stdcall GetSystemMetrics(int index)')
      }
    } catch {
      mouseApi = null
    }
  }
  if (!mouseApi) return false
  const swapped = mouseApi.metric(SM_SWAPBUTTON) !== 0
  return (mouseApi.keyState(swapped ? VK_RBUTTON : VK_LBUTTON) & 0x8000) !== 0
}
