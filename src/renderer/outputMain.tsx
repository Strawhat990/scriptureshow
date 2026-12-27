import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { SlidePayload } from '@shared/types'
import { SlideCanvas } from './components/SlideCanvas'
import './styles/output.css'

function OutputApp(): React.JSX.Element {
  const [slide, setSlide] = useState<SlidePayload | null>(null)
  const [ndiFrame, setNdiFrame] = useState<string | null>(null)
  const [showHint, setShowHint] = useState(false)

  const params = new URLSearchParams(window.location.search)
  const displayId = Number(params.get('display') || '1')
  const onPrimary = params.get('onPrimary') === '1'

  useEffect(() => {
    const off1 = window.outputBridge.onSlide((s) => setSlide(s))
    const off2 = window.outputBridge.onNdiFrame((msg) => {
      const m = msg as { id?: string; jpegBase64?: string }
      if (m.id === 'bg' && m.jpegBase64) setNdiFrame(`data:image/jpeg;base64,${m.jpegBase64}`)
    })
    const off3 = window.outputBridge.onAutoPlayProgress((p) => {
      setSlide((prev) =>
        prev && prev.displayId === p.displayId
          ? { ...prev, progressRatio: p.ratio, progressLineWidth: p.lineWidth, progressLineColor: p.lineColor }
          : prev
      )
    })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void window.outputBridge.closeOutputWindow(displayId)
      }
    }
    window.addEventListener('keydown', onKey)

    let timer: number | undefined
    if (onPrimary) {
      setShowHint(true)
      timer = window.setTimeout(() => setShowHint(false), 3800)
    }

    return () => {
      off1()
      off2()
      off3()
      window.removeEventListener('keydown', onKey)
      if (timer) window.clearTimeout(timer)
    }
  }, [displayId, onPrimary])

  return (
    <div
      style={{ width: '100vw', height: '100vh', background: 'transparent', position: 'relative' }}
      onDoubleClick={() => void window.outputBridge.closeOutputWindow(displayId)}
    >
      {slide && <SlideCanvas slide={slide} ndiFrameDataUrl={ndiFrame} />}
      {showHint && (
        <div
          style={{
            position: 'fixed',
            top: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(15, 23, 42, 0.88)',
            color: '#f8fafc',
            border: '1px solid #38bdf8',
            borderRadius: 8,
            padding: '8px 16px',
            fontSize: 13,
            fontWeight: 600,
            pointerEvents: 'none',
            zIndex: 9999,
            boxShadow: '0 6px 24px rgba(0,0,0,0.45)'
          }}
        >
          Display {displayId} — Press Esc or double-click to exit output
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<OutputApp />)
