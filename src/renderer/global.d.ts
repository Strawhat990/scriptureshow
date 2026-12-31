import type { ScriptureShowApi } from '../preload/main'
import type { SlidePayload } from '@shared/types'

declare global {
  interface Window {
    scriptureShow: ScriptureShowApi
    outputBridge: {
      closeOutputWindow: (displayId: number) => Promise<boolean>
      getInitialSlide: (displayId: number, offscreen?: boolean) => Promise<SlidePayload | null>
      notifyOutputReady: (displayId: number, seq?: number) => void
      notifySlidePainted: (displayId: number, seq?: number) => void
      onSlide: (cb: (s: SlidePayload) => void) => () => void
      onNdiFrame: (cb: (msg: unknown) => void) => () => void
      onAutoPlayProgress: (cb: (msg: { displayId: number; ratio: number; lineWidth: number; lineColor: string }) => void) => () => void
    }
  }
}

export {}
