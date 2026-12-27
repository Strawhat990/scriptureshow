import React, { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Play, Square } from 'lucide-react'
import type { AppConfig, LiveState, VerseRef } from '@shared/types'
import { formatRefLabel } from '@shared/books'
import { subscribeMicLevel } from '../../lib/micLevelBus'

interface Props {
  config: AppConfig
  state: LiveState
  micError?: string | null
  onToggleListen: () => void
  onStopWorker: () => void
  onSaveConfig: (patch: Partial<AppConfig>) => void
  onShow: (ref: VerseRef) => void
  onPreview: (ref: VerseRef) => void
}

export function VoicePanel({ config, state, micError, onToggleListen, onStopWorker, onSaveConfig, onShow, onPreview }: Props): React.JSX.Element {
  const [testTxt, setTestTxt] = useState('')
  const vuBarRef = useRef<HTMLDivElement | null>(null)
  const vs = state.voiceStatus
  const vc = config.voice

  // Direct DOM width updates — zero React re-renders from 15.6 Hz mic meter!
  useEffect(() => {
    return subscribeMicLevel((lvl) => {
      const el = vuBarRef.current
      if (!el) return
      const pct = Math.min(100, Math.round(lvl * 100))
      el.style.width = `${pct}%`
      el.style.background = lvl > 0.7 ? '#dc2626' : '#16a34a'
    })
  }, [])

  return (
    <div className="col" style={{ gap: 5, flexShrink: 0 }}>
      <div className="row" style={{ gap: 4 }}>
        <button className={`ui-btn grow ${vs.listening ? 'danger' : 'ok'}`} style={{ height: 28, fontWeight: 700 }} onClick={onToggleListen}>
          {vs.listening ? <><MicOff size={13} /> Stop Listening</> : <><Mic size={13} /> Start Voice [{vc.pttHotkey}]</>}
        </button>
        <button className="ui-btn" style={{ height: 28 }} onClick={() => window.scriptureShow.voiceStart()} title="Start local GPU ASR worker">
          <Play size={11} /> Start GPU
        </button>
        <button className="ui-btn" style={{ height: 28 }} onClick={onStopWorker} title="Stop worker & release mic">
          <Square size={10} /> Stop
        </button>
      </div>

      {/* Live Mic VU Meter (direct DOM update, zero re-renders) */}
      <div style={{ height: 6, background: '#cbd5e1', borderRadius: 3, overflow: 'hidden', border: '1px solid var(--border-col)' }}>
        <div ref={vuBarRef} style={{ height: '100%', width: '0%', background: '#16a34a', transition: 'width 50ms linear' }} />
      </div>

      {/* Compact 2-column Engine Status Card */}
      <div className="white-box" style={{ padding: '4px 6px', fontSize: 10.5 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 8px' }}>
          <div>Worker: <b style={{ color: vs.workerState === 'ready' ? '#15803d' : vs.workerState === 'missing-env' ? '#b45309' : 'var(--text-main)' }}>{vs.workerState}</b></div>
          <div>Profile: <b>{vs.activeProfile || vc.profile}</b></div>
          <div style={{ gridColumn: '1 / -1' }} className="muted">
            {vs.gpuName ? `${vs.gpuName}${vs.vramTotalMb ? ` (${Math.round(vs.vramUsedMb)}/${Math.round(vs.vramTotalMb)} MB)` : ''} · ` : ''}
            VAD {vs.vadMs}ms · ASR {vs.asrMs}ms · Parse {vs.parseMs}ms
          </div>
          {vs.loadedEngines.length > 0 && <div style={{ gridColumn: '1 / -1' }} className="muted">{vs.loadedEngines.join(' + ')}</div>}
        </div>
        {micError && <div style={{ color: '#b91c1c', marginTop: 2 }}>Mic: {micError}</div>}
        {vs.error && <div style={{ color: '#b91c1c', marginTop: 2 }}>{vs.error}</div>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        <div className="col" style={{ gap: 2 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600 }}>Language</span>
          <select value={vc.languageMode} onChange={(e) => onSaveConfig({ voice: { ...vc, languageMode: e.target.value as AppConfig['voice']['languageMode'] } })}>
            <option value="auto">Auto (TA + EN)</option>
            <option value="ta">Tamil Only</option>
            <option value="en">English Only</option>
          </select>
        </div>
        <div className="col" style={{ gap: 2 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600 }}>Trigger</span>
          <select value={vc.triggerMode} onChange={(e) => onSaveConfig({ voice: { ...vc, triggerMode: e.target.value as AppConfig['voice']['triggerMode'] } })}>
            <option value="instant">Instant Live</option>
            <option value="preview">Preview + Enter</option>
            <option value="ptt">Push-to-Talk</option>
          </select>
        </div>
      </div>

      <label className="chk-label" style={{ fontSize: 10.5 }}>
        <input
          type="checkbox"
          checked={vc.pauseOnManualClick !== false}
          onChange={(e) => onSaveConfig({ voice: { ...vc, pauseOnManualClick: e.target.checked } })}
        /> Pause voice auto-jump (3.5s) after manual click
      </label>

      <div className="white-box" style={{ padding: '4px 6px', fontSize: 10.5, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <div><span className="muted" style={{ fontSize: 9.5 }}>EN (Whisper):</span><div style={{ minHeight: 16 }}>{vs.lastTranscriptEn || '—'}</div></div>
        <div><span className="muted" style={{ fontSize: 9.5 }}>TA (Qwen3/Conformer):</span><div style={{ minHeight: 16 }}>{vs.lastTranscriptTa || '—'}</div></div>
      </div>

      {vs.lastMatch && (
        <div className="row" style={{ padding: '4px 6px', borderRadius: 4, background: 'rgba(22,163,74,0.14)', border: '1px solid #16a34a', justifyContent: 'space-between', gap: 6 }}>
          <div>
            <b style={{ fontSize: 11 }}>{formatRefLabel(vs.lastMatch.ref.book, vs.lastMatch.ref.chapter, vs.lastMatch.ref.verse, vs.lastMatch.ref.endVerse, config.language)}</b>
            <span className="muted" style={{ marginLeft: 6 }}>{vs.lastMatch.source.toUpperCase()} · {Math.round(vs.lastMatch.confidence * 100)}%</span>
          </div>
          <div className="row" style={{ gap: 3 }}>
            <button className="ui-btn" style={{ padding: '2px 7px' }} onClick={() => onPreview(vs.lastMatch!.ref)}>Preview</button>
            <button className="ui-btn ok" style={{ padding: '2px 7px' }} onClick={() => onShow(vs.lastMatch!.ref)}>Go Live</button>
          </div>
        </div>
      )}

      {vs.quoteCandidates.length > 0 && (
        <div className="col" style={{ gap: 2 }}>
          <span className="muted">Quoted Verse Matches:</span>
          {vs.quoteCandidates.map((q, i) => (
            <div key={i} className="list-item" onClick={() => onPreview({ book: q.book, chapter: q.chapter, verse: q.verse })} onDoubleClick={() => onShow({ book: q.book, chapter: q.chapter, verse: q.verse })}>
              <span>{formatRefLabel(q.book, q.chapter, q.verse, undefined, config.language)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="row" style={{ gap: 4 }}>
        <input
          type="text"
          className="grow"
          placeholder="Test EN / TA / Tanglish (e.g. matthre 5:11 / மத்தேயு 5:11)"
          value={testTxt}
          onChange={(e) => setTestTxt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && testTxt.trim()) {
              void window.scriptureShow.voiceTestTranscript(testTxt)
              setTestTxt('')
            }
          }}
        />
        <button className="ui-btn primary" onClick={() => { if (testTxt.trim()) { void window.scriptureShow.voiceTestTranscript(testTxt); setTestTxt('') } }}>Test</button>
      </div>
    </div>
  )
}
