import React, { useEffect, useRef, useState } from 'react'
import { Camera, Maximize2, Minimize2 } from 'lucide-react'
import type { AppConfig, LiveState } from '@shared/types'
import { SlideCanvas } from '../SlideCanvas'
import { ErrorBoundary } from '../ErrorBoundary'

interface Props {
  config: AppConfig
  state: LiveState
  onToggleMonitorMode: () => void
  onShowPreviewLive: () => void
}

export function MonitorPanel({ config, state, onToggleMonitorMode }: Props): React.JSX.Element {
  const [selectedDisp, setSelectedDisp] = useState<1 | 2 | 3 | 4>(1)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [ndiFrame, setNdiFrame] = useState<string | null>(null)
  const [progressOverride, setProgressOverride] = useState<number | undefined>(undefined)
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const dCfg = config.displays[selectedDisp - 1]
  const isPreview = state.monitorMode === 'preview'
  const rawSlide = isPreview ? state.previewSlide : state.displaySlides[selectedDisp]
  const slide =
    rawSlide && !isPreview && dCfg.source === 'AutoPlay' && progressOverride !== undefined
      ? { ...rawSlide, progressRatio: progressOverride }
      : rawSlide

  useEffect(() => {
    const offNdi = window.scriptureShow.onNdiFrame((msg) => {
      const m = msg as { id?: string; jpegBase64?: string }
      if (m.id === 'bg' && m.jpegBase64) setNdiFrame(`data:image/jpeg;base64,${m.jpegBase64}`)
    })
    const offTick = window.scriptureShow.onAutoPlayTick((t) => {
      setProgressOverride(t.state === 'playing' || t.state === 'paused' ? t.progress : undefined)
    })
    return () => {
      offNdi()
      offTick()
    }
  }, [])

  useEffect(() => {
    if (zoom <= 1) setPan({ x: 0, y: 0 })
  }, [zoom])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = panDragRef.current
      if (!d) return
      setPan({ x: d.origX + (e.clientX - d.startX), y: d.origY + (e.clientY - d.startY) })
    }
    const onUp = () => { panDragRef.current = null }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [])

  let statusLabel = 'Hidden'
  let statusColor = '#64748b'
  if (isPreview) {
    statusLabel = 'Preview'
    statusColor = '#16a34a'
  } else if (slide?.visible && slide?.frozen) {
    statusLabel = 'Frozen'
    statusColor = '#0284c7'
  } else if (slide?.visible) {
    statusLabel = 'Live'
    statusColor = '#dc2626'
  }

  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      {/* Large clean 16:9 canvas filling panel */}
      <div
        className="grow"
        onMouseDown={(e) => {
          if (zoom <= 1) return
          panDragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
        }}
        onWheel={(e) => {
          if (e.ctrlKey) {
            e.preventDefault()
            setZoom((z) => Math.max(0.5, Math.min(2.5, Number((z + (e.deltaY < 0 ? 0.1 : -0.1)).toFixed(2)))))
          }
        }}
        style={{
          overflow: 'hidden',
          borderRadius: 2,
          border: '1px solid #334155',
          cursor: zoom > 1 ? 'grab' : 'default',
          ...(slide?.theme?.background === 'NDI' || slide?.theme?.isLowerThird || !slide?.visible
            ? {
                backgroundImage: 'linear-gradient(45deg,#334155 25%,transparent 25%),linear-gradient(-45deg,#334155 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#334155 75%),linear-gradient(-45deg,transparent 75%,#334155 75%)',
                backgroundSize: '14px 14px',
                backgroundColor: '#1e293b'
              }
            : { backgroundColor: '#020617' })
        }}
      >
        <ErrorBoundary label="Monitor">
          <div style={{ width: '100%', height: '100%', transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'center center' }}>
            {slide && <SlideCanvas slide={slide} ndiFrameDataUrl={ndiFrame} />}
          </div>
        </ErrorBoundary>
      </div>

      {/* Single clean photo-matched bottom strip */}
      <div className="row" style={{ justifyContent: 'space-between', gap: 4 }}>
        <div className="row" style={{ gap: 5 }}>
          <span title="Display Window" style={{ display: 'inline-block', width: 10, height: 10, border: '1px solid #1e293b', background: dCfg.winEnabled ? '#16a34a' : '#111827' }} />
          <span title="NDI Output" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', border: '1px solid #1e293b', background: dCfg.ndiEnabled ? '#38bdf8' : '#ffffff' }} />
          <span title="Data XML/PNG Output" style={{ display: 'inline-block', width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderBottom: `10px solid ${dCfg.dataEnabled ? '#f59e0b' : '#94a3b8'}` }} />
          <b style={{ fontSize: 11, color: statusColor }}>{statusLabel}</b>
          {!isPreview && (
            <select value={selectedDisp} onChange={(e) => setSelectedDisp(Number(e.target.value) as 1 | 2 | 3 | 4)} style={{ padding: '1px 3px', fontSize: 10.5 }}>
              {[1, 2, 3, 4].map((i) => <option key={i} value={i}>Display {i}</option>)}
            </select>
          )}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button
            className="ui-btn"
            style={{ padding: '1px 8px', fontSize: 10.5, fontWeight: 600 }}
            onClick={onToggleMonitorMode}
            title="Toggle Preview / Live Monitor [F7]"
          >
            {isPreview ? 'Preview' : 'Live'}
          </button>
          <input type="range" min={0.5} max={2.5} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} style={{ width: 68 }} title="Monitor Zoom [Ctrl+Wheel]" />
          <button
            className={`ui-btn ${dCfg.winEnabled ? 'ok' : ''}`}
            style={{ padding: '2px 4px' }}
            onClick={() => void window.scriptureShow.toggleDisplayFullscreen(selectedDisp)}
            title={dCfg.winEnabled ? `Close Display ${selectedDisp} Fullscreen` : `Open Display ${selectedDisp} Fullscreen`}
          >
            {dCfg.winEnabled ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
          <button className="ui-btn" style={{ padding: '2px 4px' }} onClick={() => window.scriptureShow.saveScreenshot(selectedDisp)} title="Save 1920×1080 PNG Screenshot">
            <Camera size={11} />
          </button>
        </div>
      </div>
    </div>
  )
}
