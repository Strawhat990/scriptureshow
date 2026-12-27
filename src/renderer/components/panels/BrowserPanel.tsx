import React, { useEffect, useRef, useState } from 'react'
import type { AppConfig, LiveState, VerseRecord, VerseRef } from '@shared/types'
import { BIBLE_BOOKS, formatRefLabel, getBookById } from '@shared/books'
import { parseWordsOfChrist } from '@shared/textFormatter'

interface Props {
  config: AppConfig
  state: LiveState
  mode: 'books' | 'chapters' | 'verses'
  onSetMode: (m: 'books' | 'chapters' | 'verses') => void
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
  onFreeze: () => void
  onHide: () => void
  onAddProgram: (ref: VerseRef) => void
  onHighlight: (text: string) => void
  onChangeFontSize: (size: number) => void
}

export function BrowserPanel({
  config,
  state,
  mode,
  onSetMode,
  onPreview,
  onShow,
  onAddProgram,
  onHighlight,
  onChangeFontSize
}: Props): React.JSX.Element {
  const [chapterData, setChapterData] = useState<Record<string, VerseRecord[]>>({})
  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({})
  const lastClickedKeyRef = useRef<string>('')
  const lastHighlightRef = useRef<string>('')
  const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null)
  const dragIntentRef = useRef(false)

  const ref = state.previewRef
  const book = getBookById(ref.book) || BIBLE_BOOKS[0]
  const activeVers = config.activeVersions.length ? config.activeVersions : ['KJV']
  const chCount = book.chapterCounts.length
  const vCount = book.chapterCounts[ref.chapter - 1] || 1

  // Only scroll when the reference changed EXTERNALLY (Voice, Search, Reference, PgUp/PgDn) — never on direct mouse click!
  useEffect(() => {
    if (mode !== 'verses') return
    const key = `${ref.book}:${ref.chapter}:${ref.verse}`
    if (lastClickedKeyRef.current === key) {
      lastClickedKeyRef.current = ''
      return
    }
    const tr = rowRefs.current[ref.verse]
    if (tr) tr.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [ref.book, ref.chapter, ref.verse, mode, chapterData])

  useEffect(() => {
    let cancelled = false
    Promise.all(
      activeVers.map(async (v) => [v, await window.scriptureShow.getChapter(v, ref.book, ref.chapter)] as const)
    ).then((entries) => {
      if (cancelled) return
      const map: Record<string, VerseRecord[]> = {}
      for (const [v, rows] of entries) map[v] = rows
      setChapterData(map)
    })
    return () => { cancelled = true }
  }, [ref.book, ref.chapter, activeVers.join(',')])

  const primaryRows = chapterData[activeVers[0]] || []
  const visibleRows = config.brwFullChapter
    ? primaryRows
    : primaryRows.filter((r) => Math.abs(r.verse - ref.verse) <= 1)

  const handleMouseDown = (e: React.MouseEvent) => {
    mouseDownPosRef.current = { x: e.clientX, y: e.clientY }
    dragIntentRef.current = false
  }

  const handleMouseUp = (e: React.MouseEvent) => {
    const start = mouseDownPosRef.current
    mouseDownPosRef.current = null
    const dist = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 0
    if (dist > 6) {
      dragIntentRef.current = true
      const sel = window.getSelection()?.toString().trim() || ''
      if (config.aspect.highlightWords && sel !== lastHighlightRef.current) {
        lastHighlightRef.current = sel
        onHighlight(sel)
      }
    } else if (lastHighlightRef.current !== '') {
      lastHighlightRef.current = ''
      if (config.aspect.highlightWords) onHighlight('')
    }
  }

  const selectVerseDirect = (v: number) => {
    lastClickedKeyRef.current = `${ref.book}:${ref.chapter}:${v}`
    // Clear accidental leftover selection so subsequent clicks always register cleanly
    try { window.getSelection()?.removeAllRanges() } catch {}
    onPreview({ book: ref.book, chapter: ref.chapter, verse: v })
  }

  return (
    <div className="col" style={{ height: '100%', gap: 3 }}>
      {/* Bold reference header strip matching photo */}
      <div style={{ fontWeight: 700, fontSize: 12, padding: '1px 2px', color: 'var(--text-main)' }}>
        {formatRefLabel(ref.book, ref.chapter, ref.verse, ref.endVerse, config.language, activeVers[0])}
      </div>

      {/* Books color-coded grid */}
      {mode === 'books' && (
        <div className="white-box grow" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(98px, 1fr))', gap: 3, padding: 4, alignContent: 'start' }}>
          {BIBLE_BOOKS.map((b) => (
            <button
              key={b.id}
              className={`ui-btn cat-${b.category}`}
              style={{ fontSize: 11, fontWeight: b.id === ref.book ? 700 : 500, border: b.id === ref.book ? '2px solid #1d4ed8' : '1px solid #64748b' }}
              onClick={() => {
                onPreview({ book: b.id, chapter: 1, verse: 1 })
                onSetMode('chapters')
              }}
            >
              {config.language === 'ta' ? b.taName : b.enName}
            </button>
          ))}
        </div>
      )}

      {/* Chapter grid */}
      {mode === 'chapters' && (
        <div className="white-box grow" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(42px, 1fr))', gap: 3, padding: 4, alignContent: 'start' }}>
          {book.chapterCounts.map((_, idx) => {
            const c = idx + 1
            return (
              <button
                key={c}
                className={`ui-btn ${c === ref.chapter ? 'primary' : ''}`}
                onClick={() => {
                  onPreview({ book: ref.book, chapter: c, verse: 1 })
                  onSetMode('verses')
                }}
              >
                {c}
              </button>
            )
          })}
        </div>
      )}

      {/* Photo-matched Crisp White Verse Browser + Inline Chapters/Verses Jump Grids */}
      {mode === 'verses' && (
        <div
          className="white-box grow col"
          style={{ gap: 0, overflow: 'hidden' }}
        >
          <div
            className="bs-browser grow"
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
            style={{
              overflow: 'auto',
              ['--brw-font' as string]: config.brwFontName,
              ['--brw-size' as string]: `${config.brwFontSize}px`
            }}
          >
            {config.brwCustomCss && <style>{config.brwCustomCss}</style>}
            <table className="txtbib">
              <tbody>
                {visibleRows.map((row) => {
                  const isLive =
                    state.visible &&
                    state.liveRef.book === row.book &&
                    state.liveRef.chapter === row.chapter &&
                    row.verse >= state.liveRef.verse &&
                    row.verse <= (state.liveRef.endVerse || state.liveRef.verse)
                  const isFrozen = isLive && state.frozen
                  const isPrev = state.previewRef.book === row.book && state.previewRef.chapter === row.chapter && state.previewRef.verse === row.verse
                  const isPly = state.autoPlayState === 'playing' && isLive
                  const cls = isFrozen ? 'bibrow frzrow' : isPly ? 'bibrow plyrow' : isLive ? 'bibrow shwrow' : isPrev ? 'bibrow prvrow' : 'bibrow'

                  return (
                    <tr
                      key={row.verse}
                      ref={(el) => { rowRefs.current[row.verse] = el }}
                      className={cls}
                      onClick={() => {
                        if (dragIntentRef.current) {
                          dragIntentRef.current = false
                          return
                        }
                        selectVerseDirect(row.verse)
                      }}
                      onDoubleClick={() => {
                        lastClickedKeyRef.current = `${row.book}:${row.chapter}:${row.verse}`
                        onShow({ book: row.book, chapter: row.chapter, verse: row.verse })
                      }}
                    >
                      <td className="col1">
                        <span className="nrver">{row.chapter} : {row.verse}</span>
                        <div className="row-acts">
                          <button
                            className="shwbut"
                            title="Show Live immediately"
                            onClick={(e) => {
                              e.stopPropagation()
                              lastClickedKeyRef.current = `${row.book}:${row.chapter}:${row.verse}`
                              onShow({ book: row.book, chapter: row.chapter, verse: row.verse })
                            }}
                          >
                            ▶
                          </button>
                          <button
                            title="Add to Program"
                            onClick={(e) => {
                              e.stopPropagation()
                              onAddProgram({ book: row.book, chapter: row.chapter, verse: row.verse })
                            }}
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td>
                        {activeVers.map((ver, vi) => {
                          const vr = (chapterData[ver] || []).find((x) => x.verse === row.verse)
                          if (!vr) return null
                          const segs = parseWordsOfChrist(vr.text)
                          return (
                            <div key={ver} style={{ marginTop: vi > 0 ? 3 : 0 }}>
                              {activeVers.length > 1 && <span className="nrver" style={{ marginRight: 4, fontSize: '74%' }}>[{ver}]</span>}
                              <span className="txtver">
                                {segs.map((s, si) =>
                                  s.isWoC ? <span key={si} className="Isus">{s.text}</span> : <React.Fragment key={si}>{s.text}</React.Fragment>
                                )}
                              </span>
                            </div>
                          )
                        })}
                      </td>
                    </tr>
                  )
                })}
                {!visibleRows.length && (
                  <tr><td colSpan={2} style={{ padding: 12, textAlign: 'center' }} className="muted">No verses loaded for this chapter.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Signature BibleShow Inline Chapters & Verses Quick-Jump Grids */}
          <div className="bs-quick-jump">
            <div style={{ marginBottom: 2 }}>
              <span className="bs-jump-label">Chapters:</span>
              {Array.from({ length: chCount }, (_, i) => i + 1).map((c) => (
                <button
                  key={c}
                  className={`bs-jump-num ${c === ref.chapter ? 'active' : ''}`}
                  onClick={() => onPreview({ book: ref.book, chapter: c, verse: 1 })}
                >
                  {c}
                </button>
              ))}
            </div>
            <div>
              <span className="bs-jump-label">Verses:</span>
              {Array.from({ length: vCount }, (_, i) => i + 1).map((v) => (
                <button
                  key={v}
                  className={`bs-jump-num ${v === ref.verse ? 'active' : ''}`}
                  onClick={() => selectVerseDirect(v)}
                  onDoubleClick={() => onShow({ book: ref.book, chapter: ref.chapter, verse: v })}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom mode switcher + font zoom slider matching photo */}
      <div className="row" style={{ justifyContent: 'space-between', paddingTop: 2 }}>
        <div className="row" style={{ gap: 2 }}>
          <button className={`ui-btn ${mode === 'books' ? 'primary' : ''}`} onClick={() => onSetMode('books')}>Books</button>
          <button className={`ui-btn ${mode === 'chapters' ? 'primary' : ''}`} onClick={() => onSetMode('chapters')}>Chapters</button>
          <button className={`ui-btn ${mode === 'verses' ? 'primary' : ''}`} onClick={() => onSetMode('verses')}>Verses</button>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <input
            type="range"
            min={11}
            max={26}
            step={1}
            value={config.brwFontSize}
            onChange={(e) => onChangeFontSize(Number(e.target.value))}
            title={`Browser font size (${config.brwFontSize}px)`}
            style={{ width: 96 }}
          />
        </div>
      </div>
    </div>
  )
}
