import React, { useRef, useState } from 'react'

interface DualRangeSliderProps {
  min?: number
  max: number
  start: number
  end: number
  minGap?: number
  disabled?: boolean
  onChange: (start: number, end: number) => void
  onCommit?: (start: number, end: number) => void
  onSeek?: (timeSec: number) => void
  onDragStateChange?: (dragging: boolean) => void
}

/**
 * Accessible dual-handle range slider for selecting a [start, end] playback timeframe.
 * - Prevents start handle from crossing end handle (respects `minGap`).
 * - Uses pointer capture so dragging outside the bar stays smooth.
 * - Fires `onSeek` immediately during drag so video preview frames scrub live.
 */
export function DualRangeSlider({
  min = 0,
  max,
  start,
  end,
  minGap = 0.5,
  disabled = false,
  onChange,
  onCommit,
  onSeek,
  onDragStateChange
}: DualRangeSliderProps): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const activeRef = useRef<'start' | 'end' | null>(null)
  const latestRef = useRef({ start, end })
  latestRef.current = { start, end }
  const [activeHandle, setActiveHandle] = useState<'start' | 'end' | null>(null)

  const span = Math.max(0.001, max - min)
  const gap = Math.min(minGap, span * 0.5)
  const safeStart = Math.max(min, Math.min(max - gap, start))
  const safeEnd = Math.max(safeStart + gap, Math.min(max, end))
  const startPct = ((safeStart - min) / span) * 100
  const endPct = ((safeEnd - min) / span) * 100

  const timeFromClientX = (clientX: number): number => {
    const el = trackRef.current
    if (!el) return safeStart
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return safeStart
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Number((min + ratio * span).toFixed(2))
  }

  const applyValue = (handle: 'start' | 'end', val: number) => {
    let nextStart = latestRef.current.start
    let nextEnd = latestRef.current.end
    if (handle === 'start') {
      nextStart = Math.max(min, Math.min(nextEnd - gap, val))
      latestRef.current.start = nextStart
      onChange(nextStart, nextEnd)
      onSeek?.(nextStart)
    } else {
      nextEnd = Math.min(max, Math.max(nextStart + gap, val))
      latestRef.current.end = nextEnd
      onChange(nextStart, nextEnd)
      onSeek?.(nextEnd)
    }
  }

  const startDrag = (handle: 'start' | 'end', e: React.PointerEvent<HTMLDivElement | HTMLButtonElement>) => {
    if (disabled || max <= min) return
    e.preventDefault()
    e.stopPropagation()
    activeRef.current = handle
    setActiveHandle(handle)
    onDragStateChange?.(true)
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
    applyValue(handle, timeFromClientX(e.clientX))
  }

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || max <= min) return
    const val = timeFromClientX(e.clientX)
    const distStart = Math.abs(val - safeStart)
    const distEnd = Math.abs(val - safeEnd)
    const chosen: 'start' | 'end' = distStart <= distEnd ? 'start' : 'end'
    startDrag(chosen, e)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement | HTMLButtonElement>) => {
    if (!activeRef.current) return
    applyValue(activeRef.current, timeFromClientX(e.clientX))
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement | HTMLButtonElement>) => {
    if (!activeRef.current) return
    activeRef.current = null
    setActiveHandle(null)
    onDragStateChange?.(false)
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch {}
    onCommit?.(latestRef.current.start, latestRef.current.end)
  }

  const nudge = (handle: 'start' | 'end', delta: number) => {
    if (disabled || max <= min) return
    const base = handle === 'start' ? safeStart : safeEnd
    applyValue(handle, Number((base + delta).toFixed(2)))
    onCommit?.(latestRef.current.start, latestRef.current.end)
  }

  return (
    <div
      ref={trackRef}
      data-dual-slider="1"
      onPointerDown={onTrackPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        position: 'relative',
        height: 22,
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        touchAction: 'none',
        userSelect: 'none'
      }}
    >
      {/* Full track */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 6,
          borderRadius: 3,
          background: 'rgba(100,116,139,0.28)',
          border: '1px solid var(--border-col)'
        }}
      >
        {/* Active selected range */}
        <div
          data-dual-range-fill="1"
          style={{
            position: 'absolute',
            left: `${startPct}%`,
            width: `${Math.max(0, endPct - startPct)}%`,
            top: -1,
            bottom: -1,
            borderRadius: 3,
            background: 'linear-gradient(180deg, #60a5fa, #2563eb)',
            boxShadow: '0 0 0 1px #1d4ed8'
          }}
        />
      </div>

      {/* Start Handle */}
      <button
        type="button"
        aria-label="Start Time"
        aria-valuemin={min}
        aria-valuemax={Number((safeEnd - gap).toFixed(2))}
        aria-valuenow={safeStart}
        data-handle="start"
        disabled={disabled}
        onPointerDown={(e) => startDrag('start', e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); nudge('start', e.shiftKey ? -5 : -0.5) }
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); nudge('start', e.shiftKey ? 5 : 0.5) }
        }}
        style={{
          position: 'absolute',
          left: `${startPct}%`,
          transform: 'translateX(-50%)',
          width: 14,
          height: 18,
          padding: 0,
          borderRadius: 4,
          border: activeHandle === 'start' ? '2px solid #1e40af' : '1px solid #1d4ed8',
          background: 'linear-gradient(180deg, #ffffff, #dbeafe)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
          cursor: disabled ? 'not-allowed' : 'ew-resize',
          zIndex: activeHandle === 'start' ? 3 : 2
        }}
      />

      {/* End Handle */}
      <button
        type="button"
        aria-label="End Time"
        aria-valuemin={Number((safeStart + gap).toFixed(2))}
        aria-valuemax={max}
        aria-valuenow={safeEnd}
        data-handle="end"
        disabled={disabled}
        onPointerDown={(e) => startDrag('end', e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); nudge('end', e.shiftKey ? -5 : -0.5) }
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); nudge('end', e.shiftKey ? 5 : 0.5) }
        }}
        style={{
          position: 'absolute',
          left: `${endPct}%`,
          transform: 'translateX(-50%)',
          width: 14,
          height: 18,
          padding: 0,
          borderRadius: 4,
          border: activeHandle === 'end' ? '2px solid #b45309' : '1px solid #d97706',
          background: 'linear-gradient(180deg, #fef3c7, #fbbf24)',
          boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
          cursor: disabled ? 'not-allowed' : 'ew-resize',
          zIndex: activeHandle === 'end' ? 3 : 2
        }}
      />
    </div>
  )
}
