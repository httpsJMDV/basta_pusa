import koffi from 'koffi'
import { basename, extname } from 'node:path'

// Which app JM is using, so the soul can say "he's coding again". Only the program's name is
// read (Code.exe → "VS Code"); window titles are never read, since they can hold private things
// like document names or email subjects, and whatever is read goes to the AI.

type Win32 = {
  foreground: () => unknown
  threadProcessId: (hwnd: unknown, pid: [number]) => number
  openProcess: (access: number, inherit: boolean, pid: number) => unknown
  imageName: (handle: unknown, flags: number, buf: Buffer, size: [number]) => boolean
  closeHandle: (handle: unknown) => boolean
}

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

let win32: Win32 | null | undefined

function load(): Win32 | null {
  if (win32 !== undefined) return win32
  try {
    const user32 = koffi.load('user32.dll')
    const kernel32 = koffi.load('kernel32.dll')
    win32 = {
      foreground: user32.func('void *__stdcall GetForegroundWindow()'),
      threadProcessId: user32.func(
        'uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *pid)'
      ),
      openProcess: kernel32.func(
        'void *__stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'
      ),
      imageName: kernel32.func(
        'bool __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint8_t *buf, _Inout_ uint32_t *size)'
      ),
      closeHandle: kernel32.func('bool __stdcall CloseHandle(void *h)')
    } as Win32
  } catch (err) {
    console.error('Cannot read the active app', err)
    win32 = null
  }
  return win32
}

/** The program file of the app in front, like "Code.exe", or null if it cannot be read. */
export function activeProgram(): string | null {
  const w = load()
  if (!w) return null
  try {
    const hwnd = w.foreground()
    if (!hwnd) return null
    const pid: [number] = [0]
    if (!w.threadProcessId(hwnd, pid) || !pid[0]) return null
    const handle = w.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid[0])
    if (!handle) return null
    try {
      const buf = Buffer.alloc(1040)
      const size: [number] = [520]
      if (!w.imageName(handle, 0, buf, size)) return null
      return basename(buf.toString('utf16le', 0, size[0] * 2))
    } finally {
      w.closeHandle(handle)
    }
  } catch {
    return null
  }
}

const FRIENDLY: Record<string, string> = {
  code: 'VS Code',
  cursor: 'Cursor',
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: 'Firefox',
  brave: 'Brave',
  opera: 'Opera',
  explorer: 'the desktop',
  windowsterminal: 'Terminal',
  powershell: 'PowerShell',
  cmd: 'Command Prompt',
  discord: 'Discord',
  spotify: 'Spotify',
  steam: 'Steam',
  steamwebhelper: 'Steam',
  studio64: 'Android Studio',
  idea64: 'IntelliJ',
  notepad: 'Notepad',
  'notepad++': 'Notepad++',
  winword: 'Word',
  excel: 'Excel',
  powerpnt: 'PowerPoint',
  'ms-teams': 'Teams',
  teams: 'Teams',
  zoom: 'Zoom',
  obs64: 'OBS',
  vlc: 'VLC',
  messenger: 'Messenger',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  photoshop: 'Photoshop',
  aseprite: 'Aseprite',
  figma: 'Figma',
  claude: 'Claude',
  electron: 'Pusa',
  pusa: 'Pusa'
}

/** A friendly name for a program file: "Code.exe" → "VS Code", "Unknown.exe" → "Unknown". */
export function friendlyAppName(program: string | null): string {
  if (!program) return 'unknown'
  const stem = basename(program, extname(program))
  return FRIENDLY[stem.toLowerCase()] ?? stem
}
