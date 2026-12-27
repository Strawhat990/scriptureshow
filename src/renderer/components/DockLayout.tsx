import React, { useEffect, useRef, useState } from 'react'
import type { PanelId, PanelRect } from '@shared/types'

interface DockPanelProps {
  rect: PanelRect
  title: string
  onUpdate: (next: PanelRect) => void
  onFocus: (id: PanelId) => void
  children: React.ReactNode
}

export function DockPanel({ rect, title, onUpdate, onFocus, children }: DockPanelProps): React.JSX.Element | null {
  const elRef = useRef<HTMLDivElement | null>(null)
  const [draft, setDraft] = useState<PanelRect | null>(null)
  const draftRef = useRef<PanelRect | null>(null)
  const [drag, setDrag] = useState<{ mode: 'move' | 'resize'; startX: number; startY: number; orig: PanelRect } | null>(null)

  useEffect(() => {
    if (!drag) return
    const onMove = (e: MouseEvent) => {
      const parent = elRef.current?.parentElement
      const maxW = parent?.clientWidth || window.innerWidth
      const maxH = parent?.clientHeight || window.innerHeight
      const dx = e.clientX - drag.startX
      const dy = e.clientY - drag.startY
      const next: PanelRect =
        drag.mode === 'move'
          ? {
              ...drag.orig,
              x: Math.max(0, Math.min(Math.max(0, maxW - 80), drag.orig.x + dx)),
              y: Math.max(0, Math.min(Math.max(0, maxH - 36), drag.orig.y + dy))
            }
          : {
              ...drag.orig,
              w: Math.max(150, Math.min(Math.max(150, maxW - drag.orig.x), drag.orig.w + dx)),
              h: Math.max(90, Math.min(Math.max(90, maxH - drag.orig.y), drag.orig.h + dy))
            }
      draftRef.current = next
      setDraft(next)
    }
    const onUp = () => {
      const committed = draftRef.current
      draftRef.current = null
      setDraft(null)
      setDrag(null)
      if (committed) onUpdate(committed)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [drag, onUpdate])

  const shown = draft ?? rect
  if (!shown.visible) return null

  return (
    <div
      ref={elRef}
      className="dock-panel"
      style={{ left: shown.x, top: shown.y, width: shown.w, height: shown.h, zIndex: shown.zIndex }}
      onMouseDown={() => onFocus(shown.id)}
    >
      <div
        className="panel-header"
        onMouseDown={(e) => {
          onFocus(shown.id)
          const orig = { ...rect }
          draftRef.current = orig
          setDrag({ mode: 'move', startX: e.clientX, startY: e.clientY, orig })
        }}
      >
        <span>{title}</span>
        <button
          className="panel-close"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onUpdate({ ...rect, visible: false })}
          title={`Hide ${title}`}
        >
          ×
        </button>
      </div>
      <div className="panel-body">{children}</div>
      <div
        className="panel-resize-handle"
        onMouseDown={(e) => {
          e.stopPropagation()
          onFocus(shown.id)
          const orig = { ...rect }
          draftRef.current = orig
          setDrag({ mode: 'resize', startX: e.clientX, startY: e.clientY, orig })
        }}
      />
    </div>
  )
}
