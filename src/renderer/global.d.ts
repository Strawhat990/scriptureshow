import type { ScriptureShowApi } from '../preload/main'
import type { SlidePayload } from '@shared/types'

declare global {
  interface Window {
    scriptureShow: ScriptureShowApi
    outputBridge: {
      closeOutputWindow: (displayId: number) => Promise<boolean>
      onSlide: (cb: (s: SlidePayload) => void) => () => void
      onNdiFrame: (cb: (msg: unknown) => void) => () => void
      onAutoPlayProgress: (cb: (msg: { displayId: number; ratio: number; lineWidth: number; lineColor: string }) => void) => () => void
    }
  }
}

export {}
