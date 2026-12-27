import React from 'react'
import type { HistoryItem, VerseRef } from '@shared/types'

interface Props {
  items: HistoryItem[]
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
}

export function HistoryPanel({ items, onPreview, onShow }: Props): React.JSX.Element {
  return (
    <div className="white-box" style={{ height: '100%', padding: 1 }}>
      {items.map((h, i) => (
        <div
          key={`${h.shownAt}_${i}`}
          className="list-item"
          onClick={() => onPreview(h.ref)}
          onDoubleClick={() => onShow(h.ref)}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.label}</span>
          <span className="muted" style={{ fontSize: 9.5, flexShrink: 0 }}>
            {new Date(h.shownAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      ))}
      {!items.length && <div className="muted" style={{ padding: 6 }}>No verses shown yet.</div>}
    </div>
  )
}
