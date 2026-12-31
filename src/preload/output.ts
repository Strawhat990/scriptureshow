import { contextBridge, ipcRenderer } from 'electron'
import type { SlidePayload } from '@shared/types'

contextBridge.exposeInMainWorld('outputBridge', {
  closeOutputWindow: (displayId: number) => ipcRenderer.invoke('display:closeOutput', displayId),
  getInitialSlide: (displayId: number, offscreen?: boolean) =>
    ipcRenderer.invoke('display:getSlide', displayId, Boolean(offscreen)) as Promise<SlidePayload | null>,
  notifyOutputReady: (displayId: number, seq?: number) => {
    ipcRenderer.send('display:outputReady', displayId, seq)
  },
  notifySlidePainted: (displayId: number, seq?: number) => {
    ipcRenderer.send('display:slidePainted', displayId, seq)
  },
  onSlide: (cb: (s: SlidePayload) => void) => {
    const fn = (_e: unknown, s: SlidePayload) => cb(s)
    ipcRenderer.on('slide:update', fn)
    return () => { ipcRenderer.removeListener('slide:update', fn) }
  },
  onNdiFrame: (cb: (msg: unknown) => void) => {
    const fn = (_e: unknown, m: unknown) => cb(m)
    ipcRenderer.on('ndi:frame', fn)
    return () => { ipcRenderer.removeListener('ndi:frame', fn) }
  },
  onAutoPlayProgress: (cb: (msg: { displayId: number; ratio: number; lineWidth: number; lineColor: string }) => void) => {
    const fn = (_e: unknown, m: { displayId: number; ratio: number; lineWidth: number; lineColor: string }) => cb(m)
    ipcRenderer.on('autoplay:progress', fn)
    return () => { ipcRenderer.removeListener('autoplay:progress', fn) }
  }
})
