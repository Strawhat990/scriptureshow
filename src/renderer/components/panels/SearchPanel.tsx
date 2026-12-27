import React, { useRef, useState } from 'react'
import type { SearchRange, SearchResult, VerseRef } from '@shared/types'
import { formatRefLabel } from '@shared/books'

interface Props {
  activeVersion: string
  language: string
  currentRef: VerseRef
  searchInputRef: React.RefObject<HTMLInputElement | null>
  onPreview: (ref: VerseRef) => void
  onShow: (ref: VerseRef) => void
}

const RANGES: Array<[SearchRange, string]> = [
  ['ALL', 'All Bible'],
  ['OT', 'Old Testament'],
  ['NT', 'New Testament'],
  ['GOSPELS', 'Gospels'],
  ['LAW', 'Law'],
  ['HISTORY', 'History'],
  ['WISDOM', 'Wisdom'],
  ['PROPHET1', 'Major Prophets'],
  ['PROPHET2', 'Minor Prophets'],
  ['PAUL', 'Paul Epistles'],
  ['EPISTLES', 'General Epistles'],
  ['CURRENT_BOOK', 'Current Book'],
  ['CURRENT_CHAPTER', 'Current Chapter']
]

export function SearchPanel({ activeVersion, language, currentRef, searchInputRef, onPreview, onShow }: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [range, setRange] = useState<SearchRange>('ALL')
  const [wholeWords, setWholeWords] = useState(false)
  const [accentSensitive, setAccentSensitive] = useState(false)
  const [wildcards, setWildcards] = useState(false)
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState('')
  const reqIdRef = useRef(0)

  const runSearch = async () => {
    if (!query.trim()) return
    const reqId = ++reqIdRef.current
    setStatus('Searching…')
    try {
      const res = await window.scriptureShow.search({
        query,
        version: activeVersion,
        range,
        currentBook: currentRef.book,
        currentChapter: currentRef.chapter,
        wholeWords,
        accentSensitive,
        wildcards,
        limit: 2000
      })
      if (reqId !== reqIdRef.current) return
      setResults(res.results)
      setStatus(res.totalCount === 0 ? 'Not found.' : res.truncated ? `>2000 (showing 2000)` : `Found: ${res.totalCount}`)
    } catch (err) {
      if (reqId !== reqIdRef.current) return
      setResults([])
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <div className="col" style={{ height: '100%', gap: 3 }}>
      <span style={{ fontSize: 10.5, fontWeight: 600 }}>Text</span>
      <input
        ref={searchInputRef}
        type="text"
        placeholder="Word / phrase [F6]"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
      />
      <div className="col" style={{ gap: 2, fontSize: 10.5 }}>
        <label className="chk-label"><input type="checkbox" checked={accentSensitive} onChange={(e) => setAccentSensitive(e.target.checked)} /> Accent sensitive</label>
        <label className="chk-label"><input type="checkbox" checked={wholeWords} onChange={(e) => setWholeWords(e.target.checked)} /> Find whole words only</label>
        <label className="chk-label"><input type="checkbox" checked={wildcards} onChange={(e) => setWildcards(e.target.checked)} /> Use wildcards (*?)</label>
      </div>
      <div className="row" style={{ gap: 3 }}>
        <select className="grow" value={range} onChange={(e) => setRange(e.target.value as SearchRange)} style={{ fontSize: 10.5 }}>
          {RANGES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
        </select>
        <button className="ui-btn" style={{ padding: '2px 10px', fontWeight: 600 }} onClick={() => void runSearch()}>Search</button>
      </div>
      {status && <div className="muted" style={{ fontSize: 10 }}>{status}</div>}
      <div className="white-box grow" style={{ padding: 1, minHeight: 40 }}>
        {results.map((r, i) => (
          <div
            key={`${r.book}_${r.chapter}_${r.verse}_${i}`}
            className="list-item col"
            style={{ alignItems: 'flex-start', gap: 0 }}
            onClick={() => onPreview({ book: r.book, chapter: r.chapter, verse: r.verse })}
            onDoubleClick={() => onShow({ book: r.book, chapter: r.chapter, verse: r.verse })}
          >
            <b style={{ fontSize: 10.5 }}>{formatRefLabel(r.book, r.chapter, r.verse, undefined, language)}</b>
            <span className="muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%', fontSize: 10 }}>
              {r.text.replace(/<[^>]+>/g, '')}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
