import React, { useMemo, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Download, Info } from 'lucide-react'
import type { AppConfig, BibleMeta, VerseRef } from '@shared/types'
import { BIBLE_BOOKS, formatRefLabel, getAvailableBookLangs, getBookById, getBookDisplayName, resolveBookListLang } from '@shared/books'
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
  const selectedBible = bibles.find((b) => b.id === primaryVer) || bibles[0]
  const bookLang = resolveBookListLang(config.brwBookLang, 'en')
  const availableBookLangs = useMemo(
    () => getAvailableBookLangs(bibles, config.brwBookLang),
    [bibles, config.brwBookLang]
  )

  const sortedBooks = useMemo(() => {
    const arr = [...BIBLE_BOOKS]
    if (config.brwAbcBooks) {
      arr.sort((a, b) =>
        getBookDisplayName(a.id, bookLang).localeCompare(getBookDisplayName(b.id, bookLang), bookLang)
      )
    }
    return arr
  }, [config.brwAbcBooks, bookLang])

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

  const swapPrimarySecondary = () => {
    const cur = config.activeVersions
    if (cur.length < 2) return
    onSaveConfig({ activeVersions: [cur[1], cur[0], ...cur.slice(2)] })
  }

  const jumpQuick = (goLive = false) => {
    const parsed = parseScriptureReference(quickRef)
    if (parsed) {
      if (goLive) onShow(parsed.ref)
      else onPreview(parsed.ref)
      setQuickRef('')
    }
  }

  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      {/* Bible Version Checklist (strict selection order: 1 = Primary/Top, 2 = Secondary/Bottom) */}
      <div className="col" style={{ gap: 2 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10.5, fontWeight: 600 }}>Bible Version</span>
          {config.activeVersions.length >= 2 && (
            <button
              className="ui-btn"
              style={{ padding: '1px 5px', fontSize: 9.5 }}
              onClick={swapPrimarySecondary}
              title="Swap Primary (1) and Secondary (2) order"
            >
              <ArrowUpDown size={10} /> 1⇄2
            </button>
          )}
        </div>
        <div className="white-box" style={{ height: 102, padding: 1 }}>
          {bibles.map((b) => {
            const orderIdx = config.activeVersions.indexOf(b.id)
            const active = orderIdx >= 0
            const isPrimary = orderIdx === 0
            const isSecondary = orderIdx === 1
            const onlyOne = active && config.activeVersions.length === 1
            const badgeBg = isPrimary ? '#eab308' : isSecondary ? '#0ea5e9' : '#64748b'
            const badgeFg = isPrimary ? '#111827' : '#ffffff'
            return (
              <div
                key={b.id}
                className={`list-item ${isPrimary ? 'selected' : ''}`}
                data-bible-id={b.id}
                data-order={active ? orderIdx + 1 : 0}
                title={onlyOne ? 'At least 1 translation must stay active' : isPrimary ? 'Primary (Top block)' : isSecondary ? 'Secondary (Bottom block)' : 'Click to add'}
                onClick={() => toggleVersion(b.id)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                  <input type="checkbox" checked={active} readOnly style={{ margin: 0, pointerEvents: 'none' }} />
                  <span style={{ fontWeight: active ? 700 : 400 }}>{b.shortName}</span>
                  <span className="muted" style={{ fontSize: 9.5 }}>{b.language.slice(0, 2).toUpperCase()}</span>
                </span>
                {active && (
                  <span
                    data-order-badge={orderIdx + 1}
                    title={isPrimary ? 'Primary (Top)' : isSecondary ? 'Secondary (Bottom)' : `Translation ${orderIdx + 1}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: 15,
                      height: 14,
                      padding: '0 3px',
                      borderRadius: 7,
                      fontSize: 9,
                      fontWeight: 700,
                      background: badgeBg,
                      color: badgeFg,
                      flexShrink: 0
                    }}
                  >
                    {orderIdx + 1}
                  </span>
                )}
              </div>
            )
          })}
        </div>
        {config.activeVersions.length >= 1 && (
          <div className="muted" style={{ fontSize: 9.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {config.activeVersions.slice(0, 2).map((id, idx) => {
              const meta = bibles.find((b) => b.id === id)
              const tag = meta?.shortName || id
              return `${idx + 1}:${tag}${idx === 0 ? '↑' : '↓'}`
            }).join(' · ')}
            {config.activeVersions.length > 2 ? ` +${config.activeVersions.length - 2}` : ''}
          </div>
        )}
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
        <div className="row" style={{ justifyContent: 'space-between', gap: 3 }}>
          <div className="row" style={{ gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 10.5, fontWeight: 600 }}>Book</span>
            <div
              className="seg-group seg-xs"
              role="group"
              aria-label="Book list language"
              data-role="book-lang-toggle"
            >
              {availableBookLangs.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className={`seg-btn ${bookLang === lang ? 'active' : ''}`}
                  aria-pressed={bookLang === lang}
                  title={
                    lang === 'ta'
                      ? 'Show book names in Tamil'
                      : lang === 'hi'
                        ? 'Show book names in Hindi'
                        : 'Show book names in English'
                  }
                  onClick={() => onSaveConfig({ brwBookLang: lang })}
                >
                  {lang.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <label className="chk-label muted" style={{ fontSize: 10, flexShrink: 0 }}>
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
                  {getBookDisplayName(b.id, bookLang)}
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
        {formatRefLabel(previewRef.book, previewRef.chapter, previewRef.verse, previewRef.endVerse, bookLang, primaryVer)}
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
