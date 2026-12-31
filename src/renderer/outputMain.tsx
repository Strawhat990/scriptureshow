import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { SlidePayload } from '@shared/types'
import { SlideCanvas } from './components/SlideCanvas'
import { ErrorBoundary } from './components/ErrorBoundary'
import './styles/output.css'

function OutputApp(): React.JSX.Element {
  const [slide, setSlide] = useState<SlidePayload | null>(null)
  const [ndiFrame, setNdiFrame] = useState<string | null>(null)
  const [showHint, setShowHint] = useState(false)
  const outputReadySentRef = useRef(false)

  const params = new URLSearchParams(window.location.search)
  const displayId = Number(params.get('display') || '1')
  const onPrimary = params.get('onPrimary') === '1'
  const isOffscreen = params.get('offscreen') === '1'
  const isCapture = params.get('capture') === '1'

  useEffect(() => {
    const applySlide = (next: SlidePayload | null) => {
      if (!next) return
      setSlide((prev) => {
        if (
          prev?.seq !== undefined &&
          next.seq !== undefined &&
          next.seq !== Number.MAX_SAFE_INTEGER &&
          next.seq <= prev.seq
        ) {
          return prev
        }
        return next
      })
    }

    // Attach listener FIRST, then pull current slide so initial slide can never be dropped
    // if did-finish-load fired before React 19 mounted useEffect.
    const off1 = window.outputBridge.onSlide(applySlide)
    if (!isCapture) {
      void window.outputBridge.getInitialSlide(displayId, isOffscreen).then(applySlide).catch(() => {})
    }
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
    if (onPrimary && !isOffscreen) {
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
  }, [displayId, onPrimary, isOffscreen, isCapture])

  useEffect(() => {
    if (!slide || isCapture) return
    let alive = true
    let raf1 = 0
    let raf2 = 0
    const notifyAfterPaint = () => {
      if (!alive) return
      raf1 = requestAnimationFrame(() => {
        if (!alive) return
        raf2 = requestAnimationFrame(() => {
          if (!alive) return
          window.outputBridge.notifySlidePainted(displayId, slide.seq)
          if (!isOffscreen && slide.visible && !outputReadySentRef.current) {
            outputReadySentRef.current = true
            window.outputBridge.notifyOutputReady(displayId, slide.seq)
          }
        })
      })
    }

    if (document.fonts && document.fonts.ready) {
      const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 250))
      void Promise.race([document.fonts.ready.then(() => undefined), cap]).then(notifyAfterPaint)
    } else {
      notifyAfterPaint()
    }

    return () => {
      alive = false
      if (raf1) cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
    }
  }, [slide?.seq, slide?.timestamp, slide?.visible, displayId, isOffscreen, isCapture])

  return (
    <div
      style={{ width: '100vw', height: '100vh', background: 'transparent', position: 'relative' }}
      onDoubleClick={() => void window.outputBridge.closeOutputWindow(displayId)}
    >
      <ErrorBoundary label={`Display ${displayId}`}>
        {slide && <SlideCanvas slide={slide} ndiFrameDataUrl={ndiFrame} />}
      </ErrorBoundary>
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
