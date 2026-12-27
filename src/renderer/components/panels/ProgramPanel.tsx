import React from 'react'
import { ArrowDown, ArrowUp, CornerDownLeft, X } from 'lucide-react'
import type { ProgramItem, VerseRef } from '@shared/types'
import { formatRefLabel } from '@shared/books'

interface Props {
  items: ProgramItem[]
  selIdx: number
  onSelectIdx: (idx: number) => void
  language: string
  previewRef: VerseRef
  onChange: (items: ProgramItem[]) => void
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
}

export function ProgramPanel({ items, selIdx, onSelectIdx, language, previewRef, onChange, onPreview, onShow }: Props): React.JSX.Element {
  const safeIdx = items.length ? Math.max(0, Math.min(items.length - 1, selIdx)) : 0

  const addCurrent = () => {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `prg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const next = [...items, { id, ref: { ...previewRef } }]
    onChange(next)
    onSelectIdx(next.length - 1)
  }

  const move = (dir: -1 | 1) => {
    if (!items.length) return
    const target = safeIdx + dir
    if (target < 0 || target >= items.length) return
    const copy = [...items]
    const [it] = copy.splice(safeIdx, 1)
    copy.splice(target, 0, it)
    onSelectIdx(target)
    onChange(copy)
  }

  const removeSelected = () => {
    if (!items.length) return
    const next = items.filter((_, idx) => idx !== safeIdx)
    onChange(next)
    onSelectIdx(Math.max(0, Math.min(next.length - 1, safeIdx)))
  }

  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      {/* Photo-matched white list + narrow right vertical icon rail */}
      <div className="row grow" style={{ alignItems: 'stretch', gap: 3, minHeight: 80 }}>
        <div className="white-box grow" style={{ padding: 1 }}>
          {items.map((it, i) => (
            <div
              key={it.id}
              className={`list-item ${i === safeIdx ? 'selected' : ''}`}
              onClick={() => { onSelectIdx(i); onPreview(it.ref) }}
              onDoubleClick={() => { onSelectIdx(i); onShow(it.ref) }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {formatRefLabel(it.ref.book, it.ref.chapter, it.ref.verse, it.ref.endVerse, language, it.ref.version)}
              </span>
            </div>
          ))}
          {!items.length && <div className="muted" style={{ padding: 6 }}>Empty — F2 to add.</div>}
        </div>
        <div className="col" style={{ width: 22, gap: 2, justifyContent: 'space-between' }}>
          <button className="ui-btn" style={{ padding: '4px 0' }} onClick={() => move(-1)} title="Move Up"><ArrowUp size={11} /></button>
          <div className="col" style={{ gap: 2 }}>
            <button className="ui-btn" style={{ padding: '3px 0' }} onClick={() => { if (items[safeIdx]) onShow(items[safeIdx].ref) }} title="Go Live"><CornerDownLeft size={11} /></button>
            <button className="ui-btn" style={{ padding: '3px 0' }} onClick={removeSelected} title="Remove selected"><X size={11} /></button>
          </div>
          <button className="ui-btn" style={{ padding: '4px 0' }} onClick={() => move(1)} title="Move Down"><ArrowDown size={11} /></button>
        </div>
      </div>

      {/* 2x2 bevel action buttons matching photo */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
        <button className="ui-btn" onClick={addCurrent} title="Add Current [F2]">Add</button>
        <button className="ui-btn" onClick={() => { onChange([]); onSelectIdx(0) }} title="Empty Program">Empty</button>
        <button className="ui-btn" onClick={async () => { const loaded = await window.scriptureShow.loadPrgDialog(); if (loaded) { onChange(loaded); onSelectIdx(0) } }} title="Load .prg [F3]">Load</button>
        <button className="ui-btn" onClick={() => window.scriptureShow.savePrgDialog(items)} title="Save .prg [F4]">Save as…</button>
      </div>
      <div className="muted" style={{ fontSize: 10 }}>service.prg ({items.length})</div>
    </div>
  )
}
