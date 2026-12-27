import React, { useMemo, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Download, Info } from 'lucide-react'
import type { AppConfig, BibleMeta, VerseRef } from '@shared/types'
import { BIBLE_BOOKS, formatRefLabel, getBookById } from '@shared/books'
import { parseScriptureReference } from '@shared/refParser'

interface Props {
  config: AppConfig
  bibles: BibleMeta[]
  previewRef: VerseRef
  refInputRef: React.RefObject<HTMLInputElement | null>
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
  onSaveConfig: (patch: Partial<AppConfig>) => void
  onOpenBiblesTab: () => void
}

export function ReferencePanel({
  config,
  bibles,
  previewRef,
  refInputRef,
  onPreview,
  onShow,
  onSaveConfig,
  onOpenBiblesTab
}: Props): React.JSX.Element {
  const [quickRef, setQuickRef] = useState('')
  const [infoBible, setInfoBible] = useState<BibleMeta | null>(null)
  const book = getBookById(previewRef.book) || BIBLE_BOOKS[0]
  const chCount = book.chapterCounts.length
  const vCount = book.chapterCounts[previewRef.chapter - 1] || 1
  const primaryVer = config.activeVersions[0] || bibles[0]?.id || 'KJV'

  const sortedBooks = useMemo(() => {
    const arr = [...BIBLE_BOOKS]
    if (config.brwAbcBooks) {
      arr.sort((a, b) =>
        config.language === 'ta' ? a.taName.localeCompare(b.taName) : a.enName.localeCompare(b.enName)
      )
    }
    return arr
  }, [config.brwAbcBooks, config.language])

  const toggleVersion = (id: string) => {
    const cur = config.activeVersions
    let next: string[]
    if (cur.includes(id)) {
      if (cur.length === 1) return
      next = cur.filter((v) => v !== id)
    } else {
      if (cur.length >= 5) next = [...cur.slice(0, 4), id]
      else next = [...cur, id]
    }
    onSaveConfig({ activeVersions: next })
  }

  const jumpQuick = (goLive = false) => {
    const parsed = parseScriptureReference(quickRef)
    if (parsed) {
      if (goLive) onShow(parsed.ref)
      else onPreview(parsed.ref)
      setQuickRef('')
    }
  }

  const selectedBible = bibles.find((b) => b.id === primaryVer) || bibles[0]

  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      {/* Bible Version Checklist */}
      <div className="col" style={{ gap: 2 }}>
        <span style={{ fontSize: 10.5, fontWeight: 600 }}>Bible Version</span>
        <div className="white-box" style={{ height: 84, padding: 1 }}>
          {bibles.map((b) => {
            const active = config.activeVersions.includes(b.id)
            return (
              <div
                key={b.id}
                className={`list-item ${active && b.id === primaryVer ? 'selected' : ''}`}
                onClick={() => toggleVersion(b.id)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <input type="checkbox" checked={active} readOnly style={{ margin: 0, pointerEvents: 'none' }} />
                  <span>{b.shortName}</span>
                  <span className="muted" style={{ fontSize: 9.5 }}>{b.language.slice(0, 2).toUpperCase()}</span>
                </span>
              </div>
            )
          })}
        </div>
        <div className="row" style={{ gap: 3 }}>
          <button
            className="ui-btn grow"
            onClick={() => selectedBible && setInfoBible(selectedBible)}
            title="Bible version information"
          >
            <Info size={11} /> Information
          </button>
          <button
            className="ui-btn"
            style={{ padding: '3px 6px', color: '#1d4ed8' }}
            onClick={onOpenBiblesTab}
            title="Import / manage Bibles"
          >
            <Download size={12} />
          </button>
        </div>
      </div>

      {/* Book List (clean white matching photo, optional pastel category colors) */}
      <div className="col grow" style={{ minHeight: 120, gap: 2 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10.5, fontWeight: 600 }}>Book</span>
          <label className="chk-label muted" style={{ fontSize: 10 }}>
            <input type="checkbox" checked={config.brwAbcBooks} onChange={(e) => onSaveConfig({ brwAbcBooks: e.target.checked })} /> A-Z
          </label>
        </div>
        <div className="white-box grow" style={{ padding: 1 }}>
          {sortedBooks.map((b) => {
            const selected = b.id === previewRef.book
            const catClass = config.brwColorBooks && !selected ? `cat-${b.category}` : ''
            return (
              <div
                key={b.id}
                className={`list-item ${selected ? 'selected' : ''} ${catClass}`}
                onClick={() => onPreview({ book: b.id, chapter: 1, verse: 1 })}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {config.language === 'ta' ? b.taName : b.enName}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Side-by-side Chapter / Verse Selects + Arrow Controls */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 4px', alignItems: 'center' }}>
        <span style={{ fontSize: 10.5, fontWeight: 600 }}>Chapter</span>
        <span style={{ fontSize: 10.5, fontWeight: 600 }}>Verse</span>
        <select
          value={previewRef.chapter}
          onChange={(e) => onPreview({ book: previewRef.book, chapter: Number(e.target.value), verse: 1 })}
        >
          {Array.from({ length: chCount }, (_, i) => i + 1).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={previewRef.verse}
          onChange={(e) => onPreview({ ...previewRef, verse: Number(e.target.value), endVerse: undefined })}
        >
          {Array.from({ length: vCount }, (_, i) => i + 1).map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 3 }}>
        <button className="ui-btn" style={{ padding: '2px 0' }} title="Previous Chapter" onClick={() => onPreview({ book: previewRef.book, chapter: Math.max(1, previewRef.chapter - 1), verse: 1 })}>
          <ArrowLeft size={13} />
        </button>
        <button className="ui-btn" style={{ padding: '2px 0' }} title="Next Chapter" onClick={() => onPreview({ book: previewRef.book, chapter: Math.min(chCount, previewRef.chapter + 1), verse: 1 })}>
          <ArrowRight size={13} />
        </button>
        <button className="ui-btn" style={{ padding: '2px 0' }} title="Previous Verse" onClick={() => onPreview({ ...previewRef, verse: Math.max(1, previewRef.verse - 1), endVerse: undefined })}>
          <ArrowUp size={13} />
        </button>
        <button className="ui-btn" style={{ padding: '2px 0' }} title="Next Verse" onClick={() => onPreview({ ...previewRef, verse: Math.min(vCount, previewRef.verse + 1), endVerse: undefined })}>
          <ArrowDown size={13} />
        </button>
      </div>

      {/* Quick Reference Box [F5] + View button */}
      <div className="col" style={{ gap: 2 }}>
        <span style={{ fontSize: 10.5, fontWeight: 600 }}>Reference</span>
        <input
          ref={refInputRef}
          type="text"
          placeholder="Jn 3:16 / மத் 5:11 [F5]"
          value={quickRef}
          onChange={(e) => setQuickRef(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              jumpQuick(e.ctrlKey || e.shiftKey)
            }
          }}
        />
        <button className="ui-btn" onClick={() => (quickRef.trim() ? jumpQuick(false) : onPreview(previewRef))} title="View / Preview [F9]">
          View
        </button>
      </div>

      <div className="muted" style={{ fontSize: 10, paddingTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {formatRefLabel(previewRef.book, previewRef.chapter, previewRef.verse, previewRef.endVerse, config.language, primaryVer)}
      </div>

      {infoBible && (
        <div className="modal-backdrop" data-modal-open="1" onClick={() => setInfoBible(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 420 }}>
            <h3 style={{ margin: '0 0 8px' }}>About Bible Module: {infoBible.fullName}</h3>
            <div className="field-grid" style={{ fontSize: 11 }}>
              <b>Short Name</b><span>{infoBible.shortName}</span>
              <b>Language</b><span>{infoBible.language}</span>
              <b>Description</b><span>{infoBible.description}</span>
              <b>Translator</b><span>{infoBible.translator || '—'}</span>
              <b>Copyright</b><span>{infoBible.copyright}</span>
              <b>Source</b><span>{infoBible.source}</span>
              <b>Last Update</b><span>{infoBible.lastUpdate}</span>
              <b>OT / NT / Apoc</b><span>{infoBible.hasOT ? 'Yes' : 'No'} / {infoBible.hasNT ? 'Yes' : 'No'} / {infoBible.hasApocrypha ? 'Yes' : 'No'}</span>
              <b>Words of Christ</b><span>{infoBible.hasWordsOfChrist ? 'Yes' : 'No'}</span>
              <b>Verse Mapping</b><span>{infoBible.verseMapping}</span>
              <b>Protected</b><span>{infoBible.protected ? 'Yes' : 'No'}</span>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
              <button className="ui-btn primary" onClick={() => setInfoBible(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
