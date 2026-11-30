import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { CatState, Point, PusaApi } from '../shared/types'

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
  grab: () => ipcRenderer.send('cat:grab'),
  release: () => ipcRenderer.send('cat:release'),
  click: () => ipcRenderer.send('cat:click'),
  stroke: (distance) => ipcRenderer.send('cat:stroke', distance),
  showMenu: () => ipcRenderer.send('menu:show')
}

contextBridge.exposeInMainWorld('pusa', api)
