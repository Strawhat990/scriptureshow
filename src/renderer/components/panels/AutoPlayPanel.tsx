import React, { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, FolderOpen, Pause, Play, Plus, Save, Square, Trash2 } from 'lucide-react'
import type { AppConfig, LiveState, ThemeConfig, TransitionEffect, VerseRef } from '@shared/types'
import { formatRefLabel } from '@shared/books'
import { ColorButton } from '../ColorPickerDialog'

interface Props {
  config: AppConfig
  themes: ThemeConfig[]
  state: LiveState
  onSaveConfig: (patch: Partial<AppConfig>) => void
  onSetVerseList: (refs: VerseRef[]) => void
  onShow: (ref: VerseRef) => void
  onNotify?: (msg: string) => void
}

export function AutoPlayPanel({ config, themes, state, onSaveConfig, onSetVerseList, onShow, onNotify }: Props): React.JSX.Element {
  const [dbs, setDbs] = useState<string[]>([])
  const [topics, setTopics] = useState<string[]>([])
  const ap = config.autoPlay

  useEffect(() => {
    void window.scriptureShow.listVerseDbs().then((list: string[]) => {
      setDbs(list)
      if (list.length && !list.includes(ap.database)) {
        onSaveConfig({ autoPlay: { ...ap, database: list[0], topic: '' } })
      }
    })
  }, [])

  useEffect(() => {
    if (!ap.database) return
    void window.scriptureShow.listTopics(ap.database).then(setTopics)
  }, [ap.database])

  const loadFromDb = async (topic: string) => {
    const entries = await window.scriptureShow.queryVerseDb(ap.database, topic) as Array<{ ref: VerseRef }>
    onSetVerseList(entries.map((e) => e.ref))
  }

  const update = (patch: Partial<AppConfig['autoPlay']>) => {
    onSaveConfig({ autoPlay: { ...ap, ...patch } })
  }

  return (
    <div className="col" style={{ gap: 6 }}>
      {/* Database & Topic */}
      <div className="opt-card">
        <div className="field-grid">
          <label>Database</label>
          <div className="row">
            <select className="grow" value={ap.database} onChange={(e) => update({ database: e.target.value, topic: '' })}>
              {dbs.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <button
              className="ui-btn"
              style={{ padding: '3px 6px' }}
              onClick={async () => {
                try {
                  const count = await window.scriptureShow.importVdbDialog()
                  if (count && count > 0) {
                    const list = await window.scriptureShow.listVerseDbs() as string[]
                    setDbs(list)
                    if (ap.database) {
                      setTopics(await window.scriptureShow.listTopics(ap.database))
                    }
                    onNotify?.(`Imported ${count} verse database entry/entries.`)
                  }
                } catch (err) {
                  onNotify?.(`Verse DB import failed: ${err instanceof Error ? err.message : String(err)}`)
                }
              }}
              title="Import .vdb"
            >
              <Plus size={12} />
            </button>
          </div>
          <label>Topic</label>
          <div className="row">
            <select className="grow" value={ap.topic} onChange={(e) => { update({ topic: e.target.value }); void loadFromDb(e.target.value) }}>
              <option value="">All Topics</option>
              {topics.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <button className="ui-btn" onClick={() => void loadFromDb('')}>Load</button>
          </div>
        </div>
      </div>

      {/* VerseList controls — distinct Load / Save labels! */}
      <div className="row wrap" style={{ gap: 4 }}>
        <button className="ui-btn" onClick={() => onSetVerseList([...state.verseList, { ...state.previewRef }])}><Plus size={11} /> Add Current</button>
        <button className="ui-btn" onClick={() => onSetVerseList([])}>Clear</button>
        <button className="ui-btn" title="Load .vls (Ctrl-click to append)" onClick={async (e) => {
          try {
            const refs = await window.scriptureShow.loadVlsDialog(e.ctrlKey)
            if (refs) onSetVerseList(refs)
          } catch (err) {
            onNotify?.(`Load .vls failed: ${err instanceof Error ? err.message : String(err)}`)
          }
        }}><FolderOpen size={11} /> Load .vls</button>
        <button className="ui-btn" title="Save VerseList (.vls)" onClick={() => {
          void window.scriptureShow.saveVlsDialog(state.verseList).catch((err) => onNotify?.(`Save .vls failed: ${err instanceof Error ? err.message : String(err)}`))
        }}><Save size={11} /> Save .vls</button>
      </div>

      <div className="white-box" style={{ minHeight: 74, maxHeight: 112, padding: 2 }}>
        {state.verseList.map((r, i) => (
          <div
            key={`${r.book}_${r.chapter}_${r.verse}_${i}`}
            className={`list-item ${state.autoPlayState !== 'stopped' && state.autoPlayIndex === i ? 'selected' : ''}`}
            onDoubleClick={() => onShow(r)}
          >
            <span>{formatRefLabel(r.book, r.chapter, r.verse, r.endVerse, config.language)}</span>
            <button className="ui-btn" style={{ padding: '1px 4px' }} title="Remove" onClick={() => onSetVerseList(state.verseList.filter((_, idx) => idx !== i))}>
              <Trash2 size={10} />
            </button>
          </div>
        ))}
        {!state.verseList.length && <div className="muted" style={{ padding: 6 }}>Select a Topic or add verses.</div>}
      </div>

      {/* Balanced playback row */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 1fr 34px 34px', gap: 4 }}>
        <button className="ui-btn ok" onClick={() => (state.autoPlayState === 'stopped' ? window.scriptureShow.autoPlayStart() : window.scriptureShow.autoPlayPause())}>
          {state.autoPlayState === 'playing' ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Play</>}
        </button>
        <button className="ui-btn danger" onClick={() => window.scriptureShow.autoPlayStop()} title="Stop AutoPlay">
          <Square size={11} /> Stop
        </button>
        <button className="ui-btn" onClick={() => window.scriptureShow.autoPlayStep(-1)} title="Previous verse"><ChevronUp size={13} /></button>
        <button className="ui-btn" onClick={() => window.scriptureShow.autoPlayStep(1)} title="Next verse"><ChevronDown size={13} /></button>
      </div>
      <div className="row" style={{ gap: 4 }}>
        <button className="ui-btn grow" onClick={() => {
          void window.scriptureShow.loadPlsDialog().catch((err) => onNotify?.(`Load .pls failed: ${err instanceof Error ? err.message : String(err)}`))
        }}><FolderOpen size={11} /> Open PlayList (.pls)</button>
        <button className="ui-btn grow" onClick={() => {
          void window.scriptureShow.savePlsDialog().catch((err) => onNotify?.(`Save .pls failed: ${err instanceof Error ? err.message : String(err)}`))
        }}><Save size={11} /> Save PlayList (.pls)</button>
      </div>

      {/* Timing & Settings */}
      <div className="opt-card">
        <div className="slider-row">
          <label>Interval</label>
          <input type="range" min={3} max={120} value={ap.timeSeconds} onChange={(e) => update({ timeSeconds: Number(e.target.value) })} />
          <span className="val-badge">{ap.timeSeconds} s</span>
        </div>
        <div className="field-grid">
          <label>Theme</label>
          <select value={ap.themeId} onChange={(e) => update({ themeId: e.target.value })}>
            <option value="RANDOM">RANDOM</option>
            {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <label>Transition</label>
          <select value={ap.transitionEffect} onChange={(e) => update({ transitionEffect: e.target.value as TransitionEffect })}>
            {['Random', 'None', 'Fade', 'SlideLeft', 'SlideRight', 'SlideUp', 'SlideDown', 'Zoom', 'Stretch', 'FlipX', 'FlipY', 'Blur'].map((eff) => <option key={eff} value={eff}>{eff}</option>)}
          </select>
        </div>
        <div className="slider-row">
          <label>Trans. Dur</label>
          <input type="range" min={0.1} max={3} step={0.1} value={ap.transitionDuration} onChange={(e) => update({ transitionDuration: Number(e.target.value) })} />
          <span className="val-badge">{ap.transitionDuration.toFixed(1)} s</span>
        </div>
        <div className="field-grid">
          <label>Progress Line</label>
          <div className="row" style={{ gap: 6 }}>
            <input type="number" min={0} max={20} value={ap.lineWidth} onChange={(e) => update({ lineWidth: Number(e.target.value) })} style={{ width: 52 }} />
            <span className="muted">px</span>
            <ColorButton value={ap.lineColor} onChange={(lineColor) => update({ lineColor })} label="Progress Line Color" showHex />
          </div>
        </div>
        <div className="chk-grid-2" style={{ paddingTop: 2 }}>
          <label className="chk-label"><input type="checkbox" checked={ap.loop} onChange={(e) => update({ loop: e.target.checked })} /> Loop continuously</label>
          <label className="chk-label"><input type="checkbox" checked={ap.shuffle} onChange={(e) => update({ shuffle: e.target.checked })} /> Shuffle list</label>
          <label className="chk-label"><input type="checkbox" checked={ap.lowerThirdOnly} onChange={(e) => update({ lowerThirdOnly: e.target.checked })} /> Lower-third only</label>
          <label className="chk-label"><input type="checkbox" checked={ap.blankSlideBetweenChapters} onChange={(e) => update({ blankSlideBetweenChapters: e.target.checked })} /> Blank between chap.</label>
          <label className="chk-label"><input type="checkbox" checked={ap.mergeRef} onChange={(e) => update({ mergeRef: e.target.checked })} /> Merge ref w/ text</label>
          <label className="chk-label"><input type="checkbox" checked={ap.startUp} onChange={(e) => update({ startUp: e.target.checked })} /> Play at startup</label>
        </div>
      </div>
    </div>
  )
}
