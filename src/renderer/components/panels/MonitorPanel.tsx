import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, Maximize2, Minimize2 } from 'lucide-react'
import type { AppConfig, LiveState, ScreenInfo } from '@shared/types'
import { computeCanvasSize, fitRectInContainer, formatAspectLabel, resolveTargetDisplay } from '@shared/displayUtils'
import { SlideCanvas } from '../SlideCanvas'
import { ErrorBoundary } from '../ErrorBoundary'

interface Props {
  config: AppConfig
  state: LiveState
  screens: ScreenInfo[]
  onToggleMonitorMode: () => void
  onShowPreviewLive: () => void
}

export function MonitorPanel({ config, state, screens, onToggleMonitorMode }: Props): React.JSX.Element {
  const [selectedDisp, setSelectedDisp] = useState<1 | 2 | 3 | 4>(1)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [ndiFrame, setNdiFrame] = useState<string | null>(null)
  const [progressOverride, setProgressOverride] = useState<number | undefined>(undefined)
  const [hostSize, setHostSize] = useState({ width: 0, height: 0 })
  const hostRef = useRef<HTMLDivElement | null>(null)
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const dCfg = config.displays[selectedDisp - 1]
  const isPreview = state.monitorMode === 'preview'
  const { display: targetScreen } = resolveTargetDisplay(dCfg, screens)
  const baseSlide = isPreview ? state.previewSlide : state.displaySlides[selectedDisp]
  const targetCanvas = computeCanvasSize(dCfg.aspectMode, targetScreen?.bounds, dCfg.coverage, {
    isLowerThirdTheme: Boolean(baseSlide?.theme?.isLowerThird),
    customSize: { width: dCfg.width, height: dCfg.height },
    targetPhysicalSize: targetScreen?.physicalSize,
    outputResolution: dCfg.outputResolution
  })
  const canvasW = isPreview ? targetCanvas.width : (baseSlide?.canvasWidth || targetCanvas.width)
  const canvasH = isPreview ? targetCanvas.height : (baseSlide?.canvasHeight || targetCanvas.height)
  const aspectLabel = formatAspectLabel(canvasW, canvasH)

  const slide = baseSlide
    ? {
        ...baseSlide,
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        ...(!isPreview && dCfg.source === 'AutoPlay' && progressOverride !== undefined
          ? { progressRatio: progressOverride }
          : {})
      }
    : null

  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    const measure = () => {
      setHostSize({ width: el.clientWidth, height: el.clientHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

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

  const fit = fitRectInContainer(hostSize.width, hostSize.height, canvasW, canvasH)
  const useChecker = Boolean(slide?.theme?.background === 'NDI' || slide?.theme?.isLowerThird || !slide?.visible)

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
      {/* Outer dark stage centering an exact aspect-locked display frame */}
      <div
        ref={hostRef}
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
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          borderRadius: 2,
          border: '1px solid #334155',
          backgroundColor: '#0b1220',
          cursor: zoom > 1 ? 'grab' : 'default',
          position: 'relative',
          minHeight: 0
        }}
      >
        <div
          data-monitor-frame="1"
          data-aspect={`${canvasW}x${canvasH}`}
          style={{
            width: fit.width || '100%',
            height: fit.height || '100%',
            overflow: 'hidden',
            flexShrink: 0,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            boxShadow: '0 0 0 1px rgba(148,163,184,0.35)',
            ...(useChecker
              ? {
                  backgroundImage: 'linear-gradient(45deg,#334155 25%,transparent 25%),linear-gradient(-45deg,#334155 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#334155 75%),linear-gradient(-45deg,transparent 75%,#334155 75%)',
                  backgroundSize: '14px 14px',
                  backgroundColor: '#1e293b'
                }
              : { backgroundColor: '#020617' })
          }}
        >
          <ErrorBoundary label="Monitor">
            {slide && <SlideCanvas slide={slide} ndiFrameDataUrl={ndiFrame} />}
          </ErrorBoundary>
        </div>
      </div>

      {/* Single clean photo-matched bottom strip with display + aspect badge */}
      <div className="row" style={{ justifyContent: 'space-between', gap: 4 }}>
        <div className="row" style={{ gap: 5, minWidth: 0 }}>
          <span title="Display Window" style={{ display: 'inline-block', width: 10, height: 10, border: '1px solid #1e293b', background: dCfg.winEnabled ? '#16a34a' : '#111827', flexShrink: 0 }} />
          <span title="NDI Output" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', border: '1px solid #1e293b', background: dCfg.ndiEnabled ? '#38bdf8' : '#ffffff', flexShrink: 0 }} />
          <span title="Data XML/PNG Output" style={{ display: 'inline-block', width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderBottom: `10px solid ${dCfg.dataEnabled ? '#f59e0b' : '#94a3b8'}`, flexShrink: 0 }} />
          <b style={{ fontSize: 11, color: statusColor }}>{statusLabel}</b>
          <select value={selectedDisp} onChange={(e) => setSelectedDisp(Number(e.target.value) as 1 | 2 | 3 | 4)} style={{ padding: '1px 3px', fontSize: 10.5 }} title="Target Display">
            {[1, 2, 3, 4].map((i) => <option key={i} value={i}>D{i}</option>)}
          </select>
          <span className="chip info" style={{ fontSize: 9.5, padding: '0 5px' }} title={`Canvas ${canvasW}×${canvasH} · ${aspectLabel}`}>{aspectLabel}</span>
        </div>
        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
          <button
            className="ui-btn"
            style={{ padding: '1px 8px', fontSize: 10.5, fontWeight: 600 }}
            onClick={onToggleMonitorMode}
            title="Toggle Preview / Live Monitor [F7]"
          >
            {isPreview ? 'Preview' : 'Live'}
          </button>
          <input type="range" min={0.5} max={2.5} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} style={{ width: 60 }} title="Monitor Zoom [Ctrl+Wheel]" />
          <button
            className={`ui-btn ${dCfg.winEnabled ? 'ok' : ''}`}
            style={{ padding: '2px 4px' }}
            onClick={() => void window.scriptureShow.toggleDisplayFullscreen(selectedDisp)}
            title={dCfg.winEnabled ? `Close Display ${selectedDisp} Fullscreen` : `Open Display ${selectedDisp} Fullscreen`}
          >
            {dCfg.winEnabled ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
          <button className="ui-btn" style={{ padding: '2px 4px' }} onClick={() => window.scriptureShow.saveScreenshot(selectedDisp)} title={`Save ${canvasW}×${canvasH} PNG Screenshot`}>
            <Camera size={11} />
          </button>
        </div>
      </div>
    </div>
  )
}
