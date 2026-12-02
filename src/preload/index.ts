import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  CatState,
  DiaryApi,
  Point,
  Prefs,
  PusaApi,
  SetupApi,
  TalkApi,
  TalkOpen,
  TalkState,
  MenuApi
} from '../shared/types'

function listen<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: PusaApi = {
  bounds: () => ipcRenderer.invoke('overlay:bounds'),
  loadPet: () => ipcRenderer.invoke('pet:load'),
  catState: () => ipcRenderer.invoke('cat:get'),
  onCatState: (cb) => listen<CatState>('cat:state', cb),
  onCursor: (cb) => listen<Point>('cursor', cb),
  setInteractive: (on) => ipcRenderer.send('overlay:interactive', on),
  hover: (target) => ipcRenderer.send('overlay:hover', target),
  grab: () => ipcRenderer.send('cat:grab'),
  release: () => ipcRenderer.send('cat:release'),
  click: () => ipcRenderer.send('cat:click'),
  stroke: (distance) => ipcRenderer.send('cat:stroke', distance),
  showMenu: () => ipcRenderer.send('menu:show'),
  prefs: () => ipcRenderer.invoke('prefs:get'),
  onPrefs: (cb) => listen<Prefs>('prefs', cb)
}

// The setup, diary and talk windows' calls. The main process answers each only from its own
// window, and never sends a saved key back: the setup page only learns whether one is saved.
const setup: SetupApi = {
  load: () => ipcRenderer.invoke('setup:load'),
  meet: (profile, keys) => ipcRenderer.invoke('setup:meet', profile, keys),
  basicCard: (profile) => ipcRenderer.invoke('setup:basic-card', profile),
  keep: (profile) => ipcRenderer.invoke('setup:keep', profile),
  done: () => ipcRenderer.send('setup:done'),
  openGroq: () => ipcRenderer.send('setup:open-groq')
}

const diary: DiaryApi = {
  load: () => ipcRenderer.invoke('diary:load'),
  onChange: (cb) => listen<void>('diary:changed', cb)
}

const talk: TalkApi = {
  onOpen: (cb) => listen<TalkOpen>('talk:open', cb),
  onState: (cb) => listen<TalkState>('talk:state', cb),
  onStop: (cb) => listen<void>('talk:stop', cb),
  sendText: (text) => ipcRenderer.send('talk:text', text),
  sendAudio: (audio, mime) => ipcRenderer.send('talk:audio', audio, mime),
  nothing: (reason) => ipcRenderer.send('talk:nothing', reason),
  close: () => ipcRenderer.send('talk:close')
}

contextBridge.exposeInMainWorld('pusa', api)
contextBridge.exposeInMainWorld('pusaSetup', setup)
contextBridge.exposeInMainWorld('pusaDiary', diary)
contextBridge.exposeInMainWorld('pusaTalk', talk)

const menu: MenuApi = {
  data: () => ipcRenderer.invoke('menu:data'),
  onOpen: (cb) => listen<void>('menu:open', cb),
  act: (a) => ipcRenderer.send('menu:act', a),
  size: (height) => ipcRenderer.send('menu:size', height),
  close: () => ipcRenderer.send('menu:close')
}
contextBridge.exposeInMainWorld('pusaMenu', menu)
