import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Eye, Pause, Play, Snowflake, Square } from 'lucide-react'
import type { AppConfig, BibleMeta, LiveState, VerseRecord, VerseRef } from '@shared/types'
import { BIBLE_BOOKS, formatRefLabel, getBookById, getBookDisplayName, resolveBookListLang } from '@shared/books'
import { parseWordsOfChrist } from '@shared/textFormatter'

export type BrowserMode = 'books' | 'chapters' | 'pick-verse' | 'verses'

interface Props {
  config: AppConfig
  bibles?: BibleMeta[]
  state: LiveState
  mode: BrowserMode
  onSetMode: (m: BrowserMode) => void
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
  onFreeze: (ref: VerseRef) => void
  onHide: () => void
  onAddProgram: (ref: VerseRef) => void
  onHighlight: (text: string) => void
  onChangeFontSize: (size: number) => void
}

export function BrowserPanel({
  config,
  bibles,
  state,
  mode,
  onSetMode,
  onPreview,
  onShow,
  onFreeze,
  onHide,
  onAddProgram,
  onHighlight,
  onChangeFontSize
}: Props): React.JSX.Element {
  const [chapterData, setChapterData] = useState<Record<string, VerseRecord[]>>({})
  // Guided selection state kept local until the user explicitly chooses a verse in Step 3
  const [pickedBookId, setPickedBookId] = useState<number>(state.previewRef.book)
  const [pickedChapter, setPickedChapter] = useState<number>(state.previewRef.chapter)

  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({})
  const lastClickedKeyRef = useRef<string>('')
  const pendingScrollKeyRef = useRef<string>('')
  const lastHighlightRef = useRef<string>('')
  const mouseDownPosRef = useRef<{ x: number; y: number } | null>(null)
  const dragIntentRef = useRef(false)

  const ref = state.previewRef
  const activeBook = getBookById(ref.book) || BIBLE_BOOKS[0]
  const draftBook = getBookById(pickedBookId) || activeBook
  const activeVers = config.activeVersions.length ? config.activeVersions : ['KJV']
  const chCount = activeBook.chapterCounts.length
  const vCount = activeBook.chapterCounts[ref.chapter - 1] || 1
  const draftChCount = draftBook.chapterCounts.length
  const draftVCount = draftBook.chapterCounts[Math.max(0, Math.min(draftChCount - 1, pickedChapter - 1))] || 1

  // Keep draft picker synced whenever user enters Step 2/3 from Verse Browser
  const openBooksStep = () => {
    setPickedBookId(ref.book)
    setPickedChapter(ref.chapter)
    onSetMode('books')
  }
  const openChaptersStep = (bookId = mode === 'pick-verse' ? pickedBookId : ref.book) => {
    setPickedBookId(bookId)
    setPickedChapter(1)
    onSetMode('chapters')
  }
  const openPickVerseStep = (bookId = pickedBookId, chapter = mode === 'verses' ? ref.chapter : pickedChapter) => {
    setPickedBookId(bookId)
    setPickedChapter(chapter)
    onSetMode('pick-verse')
  }

  // Scroll Verse Browser to active verse (centered when opened from Step 3 guided picker!)
  useEffect(() => {
    if (mode !== 'verses') return
    const key = `${ref.book}:${ref.chapter}:${ref.verse}`
    if (pendingScrollKeyRef.current === key) {
      const tr = rowRefs.current[ref.verse]
      if (tr) {
        tr.scrollIntoView({ block: 'center', behavior: 'auto' })
        pendingScrollKeyRef.current = ''
      }
      return
    }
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
    try { window.getSelection()?.removeAllRanges() } catch {}
    const isAlreadyLive =
      state.visible &&
      !state.frozen &&
      state.liveRef.book === ref.book &&
      state.liveRef.chapter === ref.chapter &&
      state.liveRef.verse === v &&
      !state.liveRef.endVerse
    if (!isAlreadyLive) {
      onShow({ book: ref.book, chapter: ref.chapter, verse: v })
    }
  }

  const commitGuidedVerse = (v: number, goLive = false) => {
    const target: VerseRef = { book: pickedBookId, chapter: pickedChapter, verse: v }
    pendingScrollKeyRef.current = `${target.book}:${target.chapter}:${target.verse}`
    try { window.getSelection()?.removeAllRanges() } catch {}
    if (goLive) onShow(target)
    else onPreview(target)
    onSetMode('verses')
  }

  const bookLang = resolveBookListLang(config.brwBookLang, 'en')
  const bookLabel = (b: typeof activeBook) => getBookDisplayName(b.id, bookLang)
  const crumbBook = mode === 'verses' ? activeBook : draftBook
  const crumbChapter = mode === 'verses' ? ref.chapter : pickedChapter

  return (
    <div className="col" style={{ height: '100%', gap: 3 }}>
      {/* Clickable Breadcrumb Navigation Bar (Book > Chapter > Verse) */}
      <div className="bs-crumb-bar" data-role="browser-breadcrumb">
        <button
          type="button"
          className={`bs-crumb-btn ${mode === 'books' ? 'active' : ''}`}
          onClick={openBooksStep}
          title="Step 1: Pick a Bible Book [F8]"
        >
          Books
        </button>
        {(mode === 'chapters' || mode === 'pick-verse' || mode === 'verses') && (
          <>
            <span className="bs-crumb-sep">›</span>
            <button
              type="button"
              className={`bs-crumb-btn ${mode === 'chapters' ? 'active' : ''}`}
              onClick={() => openChaptersStep(crumbBook.id)}
              title="Step 2: Pick a Chapter"
            >
              {bookLabel(crumbBook)}
            </button>
          </>
        )}
        {(mode === 'pick-verse' || mode === 'verses') && (
          <>
            <span className="bs-crumb-sep">›</span>
            <button
              type="button"
              className={`bs-crumb-btn ${mode === 'pick-verse' ? 'active' : ''}`}
              onClick={() => openPickVerseStep(crumbBook.id, crumbChapter)}
              title="Step 3: Pick a Verse"
            >
              Ch {crumbChapter}
            </button>
          </>
        )}
        {mode === 'verses' && (
          <>
            <span className="bs-crumb-sep">›</span>
            <button
              type="button"
              className="bs-crumb-btn active"
              onClick={() => openPickVerseStep(ref.book, ref.chapter)}
              title={`Current: ${formatRefLabel(ref.book, ref.chapter, ref.verse, ref.endVerse, bookLang, activeVers[0])}`}
            >
              v.{ref.verse}{ref.endVerse && ref.endVerse > ref.verse ? `–${ref.endVerse}` : ''}
            </button>
            <span className="muted" style={{ marginLeft: 'auto', fontSize: 10, paddingRight: 3 }}>
              [{activeVers[0]}]
            </span>
          </>
        )}
      </div>

      {/* STEP 1: Book Selection Grid */}
      {mode === 'books' && (
        <div className="white-box grow col" style={{ gap: 0, overflow: 'hidden' }} data-browser-step="books">
          <div className="bs-step-grid-hdr">
            <span>Step 1 of 3 — Select a Book</span>
            <button type="button" className="ui-btn" style={{ padding: '1px 6px', fontSize: 10.5 }} onClick={() => onSetMode('verses')}>
              Back to Browser
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 3, padding: 5, alignContent: 'start', overflow: 'auto', flex: 1 }}>
            {BIBLE_BOOKS.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`ui-btn cat-${b.category}`}
                style={{
                  fontSize: 11,
                  fontWeight: b.id === ref.book ? 700 : 500,
                  border: b.id === ref.book ? '2px solid #1d4ed8' : '1px solid #64748b',
                  padding: '4px 5px'
                }}
                onClick={() => {
                  setPickedBookId(b.id)
                  setPickedChapter(1)
                  onSetMode('chapters')
                }}
              >
                {bookLabel(b)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* STEP 2: Chapter Selection Grid */}
      {mode === 'chapters' && (
        <div className="white-box grow col" style={{ gap: 0, overflow: 'hidden' }} data-browser-step="chapters">
          <div className="bs-step-grid-hdr">
            <button type="button" className="ui-btn" style={{ padding: '1px 6px', fontSize: 10.5 }} onClick={openBooksStep}>
              <ArrowLeft size={11} /> Books
            </button>
            <span>Step 2 of 3 — {bookLabel(draftBook)} ({draftChCount} chapters)</span>
          </div>
          <div className="bs-num-grid grow">
            {draftBook.chapterCounts.map((_, idx) => {
              const c = idx + 1
              const isCurrent = draftBook.id === ref.book && c === ref.chapter
              return (
                <button
                  key={c}
                  type="button"
                  className={`ui-btn bs-num-tile ${isCurrent ? 'primary' : ''}`}
                  onClick={() => {
                    setPickedChapter(c)
                    onSetMode('pick-verse')
                  }}
                >
                  {c}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* STEP 3: Verse Selection Grid (navigates to Verse Browser ONLY after choosing a verse) */}
      {mode === 'pick-verse' && (
        <div className="white-box grow col" style={{ gap: 0, overflow: 'hidden' }} data-browser-step="pick-verse">
          <div className="bs-step-grid-hdr">
            <button type="button" className="ui-btn" style={{ padding: '1px 6px', fontSize: 10.5 }} onClick={() => openChaptersStep(pickedBookId)}>
              <ArrowLeft size={11} /> Chapters
            </button>
            <span>Step 3 of 3 — {bookLabel(draftBook)} {pickedChapter} ({draftVCount} verses)</span>
          </div>
          <div className="bs-num-grid grow">
            {Array.from({ length: draftVCount }, (_, idx) => idx + 1).map((v) => {
              const isCurrent = draftBook.id === ref.book && pickedChapter === ref.chapter && v === ref.verse
              return (
                <button
                  key={v}
                  type="button"
                  className={`ui-btn bs-num-tile ${isCurrent ? 'primary' : ''}`}
                  title={`Open ${bookLabel(draftBook)} ${pickedChapter}:${v} in Verse Browser (double-click to Go Live)`}
                  onClick={() => commitGuidedVerse(v, false)}
                  onDoubleClick={() => commitGuidedVerse(v, true)}
                >
                  {v}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* STEP 4: Main Verse Browser + Inline Chapters/Verses Quick-Jump Strip */}
      {mode === 'verses' && (
        <div
          className="white-box grow col"
          style={{ gap: 0, overflow: 'hidden' }}
          data-browser-step="verses"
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
                  const btnState = isFrozen ? 'frozen' : isPly ? 'playing' : isLive ? 'live' : isPrev ? 'preview' : 'idle'
                  const btnClass =
                    btnState === 'frozen'
                      ? 'shwbut is-frozen'
                      : btnState === 'playing'
                        ? 'shwbut is-playing'
                        : btnState === 'live'
                          ? 'shwbut is-live'
                          : btnState === 'preview'
                            ? 'shwbut is-preview'
                            : 'shwbut'
                  const btnTitle =
                    btnState === 'frozen'
                      ? 'Frozen live — click to resume live'
                      : btnState === 'playing'
                        ? 'Playing in AutoPlay — click to stop/hide'
                        : btnState === 'live'
                          ? 'Currently live — click to hide'
                          : btnState === 'preview'
                            ? 'Selected in Preview — click to show live'
                            : 'Show Live immediately'

                  return (
                    <tr
                      key={row.verse}
                      ref={(el) => { rowRefs.current[row.verse] = el }}
                      data-verse={row.verse}
                      className={cls}
                      onClick={() => {
                        if (dragIntentRef.current) {
                          dragIntentRef.current = false
                          return
                        }
                        selectVerseDirect(row.verse)
                      }}
                    >
                      <td className="col1">
                        <span className="nrver">{row.chapter} : {row.verse}</span>
                        <div className="row-acts">
                          <button
                            className={btnClass}
                            data-verse-btn-state={btnState}
                            title={btnTitle}
                            onClick={(e) => {
                              e.stopPropagation()
                              lastClickedKeyRef.current = `${row.book}:${row.chapter}:${row.verse}`
                              if (isLive && !isFrozen) {
                                onHide()
                              } else {
                                onShow({ book: row.book, chapter: row.chapter, verse: row.verse })
                              }
                            }}
                          >
                            {isFrozen ? (
                              <Pause size={11} fill="currentColor" strokeWidth={2.2} />
                            ) : isLive || isPly ? (
                              <Square size={10} fill="currentColor" strokeWidth={2} />
                            ) : isPrev ? (
                              <Eye size={12} strokeWidth={2.2} />
                            ) : (
                              <Play size={11} fill="currentColor" strokeWidth={1.8} />
                            )}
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
                        <div className="row-frz">
                          <button
                            type="button"
                            className={`frzbut ${isFrozen ? 'is-frozen' : ''}`}
                            data-verse-frz-state={isFrozen ? 'frozen' : isLive ? 'live' : 'idle'}
                            aria-pressed={isFrozen}
                            title={
                              isFrozen
                                ? 'Verse is frozen — click to unfreeze'
                                : isLive
                                  ? 'Freeze this live verse'
                                  : 'Show and freeze this verse'
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              lastClickedKeyRef.current = `${row.book}:${row.chapter}:${row.verse}`
                              onFreeze({ book: row.book, chapter: row.chapter, verse: row.verse })
                            }}
                          >
                            <Snowflake size={10} strokeWidth={2.2} />
                            <span>{isFrozen ? 'Unfreeze' : 'Freeze'}</span>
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
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bottom mode switcher + font zoom slider */}
      <div className="row" style={{ justifyContent: 'space-between', paddingTop: 2 }}>
        <div className="row" style={{ gap: 2 }}>
          <button className={`ui-btn ${mode === 'books' ? 'primary' : ''}`} onClick={openBooksStep}>Books</button>
          <button className={`ui-btn ${mode === 'chapters' ? 'primary' : ''}`} onClick={() => openChaptersStep(ref.book)}>Chapters</button>
          <button className={`ui-btn ${mode === 'pick-verse' ? 'primary' : ''}`} onClick={() => openPickVerseStep(ref.book, ref.chapter)}>Pick v.</button>
          <button className={`ui-btn ${mode === 'verses' ? 'primary' : ''}`} onClick={() => onSetMode('verses')}>Browser</button>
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
            style={{ width: 92 }}
          />
        </div>
      </div>
    </div>
  )
}
