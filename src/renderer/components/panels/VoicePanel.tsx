import React, { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, Play, Settings, Square } from 'lucide-react'
import type { AppConfig, LiveState, VerseRef, VoiceEngineProfile } from '@shared/types'
import { BIBLE_BOOKS, formatRefLabel } from '@shared/books'
import { subscribeMicLevel } from '../../lib/micLevelBus'

interface Props {
  config: AppConfig
  state: LiveState
  micError?: string | null
  settingsOpen: boolean
  onSettingsOpenChange: (open: boolean) => void
  onOpenSystemSetup?: () => void
  onToggleListen: () => void
  onStopWorker: () => void
  onSaveConfig: (patch: Partial<AppConfig>) => void
  onShow: (ref: VerseRef) => void
  onPreview: (ref: VerseRef) => void
}

function VoiceSlider({
  label,
  value,
  min,
  max,
  step,
  formatValue,
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  formatValue: (v: number) => string
  onChange: (v: number) => void
}): React.JSX.Element {
  return (
    <div className="slider-row">
      <label title={label}>{label}</label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="val-badge">{formatValue(value)}</span>
    </div>
  )
}

export function VoicePanel({
  config,
  state,
  micError,
  settingsOpen,
  onSettingsOpenChange,
  onOpenSystemSetup,
  onToggleListen,
  onStopWorker,
  onSaveConfig,
  onShow,
  onPreview
}: Props): React.JSX.Element {
  const [testTxt, setTestTxt] = useState('')
  const [newKeyterm, setNewKeyterm] = useState('')
  const [newAliasPhrase, setNewAliasPhrase] = useState('')
  const [newAliasBookId, setNewAliasBookId] = useState(40)
  const [micDevices, setMicDevices] = useState<Array<{ deviceId: string; label: string }>>([])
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

  // Enumerate microphones whenever Settings modal opens
  useEffect(() => {
    if (!settingsOpen || !navigator.mediaDevices?.enumerateDevices) return
    void navigator.mediaDevices.enumerateDevices().then((list) => {
      setMicDevices(
        list
          .filter((d) => d.kind === 'audioinput')
          .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }))
      )
    }).catch(() => {})
  }, [settingsOpen])

  const submitTest = () => {
    const trimmed = testTxt.trim()
    if (!trimmed) return
    void window.scriptureShow.voiceTestTranscript(trimmed)
    setTestTxt('')
  }

  const addKeyterm = () => {
    const term = newKeyterm.trim()
    if (!term) return
    onSaveConfig({ voice: { ...vc, customKeyterms: [...vc.customKeyterms, term] } })
    setNewKeyterm('')
  }

  const addCustomAlias = () => {
    const phrase = newAliasPhrase.trim()
    if (!phrase) return
    const next = [...(vc.customAliases ?? []), { phrase, bookId: newAliasBookId }]
    onSaveConfig({ voice: { ...vc, customAliases: next } })
    setNewAliasPhrase('')
  }

  const workerColor =
    vs.workerState === 'ready' ? '#15803d'
      : vs.workerState === 'missing-env' ? '#b45309'
        : vs.workerState === 'error' ? '#b91c1c'
          : 'var(--text-main)'

  return (
    <div className="col" style={{ gap: 3, minWidth: 0 }}>
      {/* Primary live mic toggle */}
      <button
        className={`ui-btn ${vs.listening ? 'danger' : 'ok'}`}
        style={{ height: 24, flexShrink: 0, fontWeight: 700, width: '100%', padding: '1px 6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        onClick={onToggleListen}
        title={`Toggle Voice Listening (${vc.pttHotkey})`}
      >
        {vs.listening
          ? <><MicOff size={12} /> Stop [{vc.pttHotkey}]</>
          : <><Mic size={12} /> Start [{vc.pttHotkey}]</>}
      </button>

      {/* Compact utility row */}
      <div className="row" style={{ gap: 3, minWidth: 0, flexShrink: 0 }}>
        <button
          className="ui-btn grow"
          style={{ height: 21, padding: '1px 4px', fontSize: 10.5 }}
          onClick={() => window.scriptureShow.voiceStart()}
          title="Start local GPU ASR worker"
        >
          <Play size={10} /> GPU
        </button>
        <button
          className="ui-btn grow"
          style={{ height: 21, padding: '1px 4px', fontSize: 10.5 }}
          onClick={onStopWorker}
          title="Stop worker & release mic"
        >
          <Square size={9} /> Stop
        </button>
        <button
          className="ui-btn"
          style={{ height: 21, padding: '1px 6px', fontSize: 10.5, flexShrink: 0 }}
          onClick={() => onSettingsOpenChange(true)}
          title="Voice Engine, Microphone & Hotkey Settings"
        >
          <Settings size={11} />
        </button>
      </div>

      {/* Live Mic VU Meter (direct DOM update, zero re-renders) */}
      <div style={{ height: 5, background: '#cbd5e1', borderRadius: 3, overflow: 'hidden', border: '1px solid var(--border-col)', flexShrink: 0 }}>
        <div ref={vuBarRef} style={{ height: '100%', width: '0%', background: '#16a34a', transition: 'width 50ms linear' }} />
      </div>

      {/* Compact Engine Status Card */}
      <div className="white-box" style={{ padding: '2px 5px', fontSize: 10, lineHeight: 1.25, flexShrink: 0 }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 4 }}>
          <span>Worker: <b style={{ color: workerColor }}>{vs.workerState}</b></span>
          <span className="muted" style={{ fontSize: 9.5 }}>{vs.asrMs}ms</span>
        </div>
        {(vs.gpuName || vs.loadedEngines.length > 0) && (
          <div className="muted" style={{ fontSize: 9.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${vs.gpuName || ''} ${vs.loadedEngines.join(' + ')}`.trim()}>
            {vs.gpuName ? `${vs.gpuName}${vs.vramTotalMb ? ` (${Math.round(vs.vramUsedMb)}/${Math.round(vs.vramTotalMb)}MB)` : ''}` : vs.loadedEngines.join(' + ')}
          </div>
        )}
        {(vs.vramTotalMb > 0 || (vs.gpuUtilPct ?? 0) > 0) && (
          <div className="row" style={{ justifyContent: 'space-between', fontSize: 9.2, gap: 4 }}>
            <span style={{ color: (vs.vramPct ?? 0) >= 69 ? '#b91c1c' : (vs.vramPct ?? 0) >= 60 ? '#b45309' : '#15803d' }}>
              VRAM {vs.vramPct ?? Math.round((vs.vramUsedMb / Math.max(1, vs.vramTotalMb)) * 100)}%
            </span>
            <span style={{ color: (vs.gpuUtilPct ?? 0) >= 68 ? '#b91c1c' : (vs.gpuUtilPct ?? 0) >= 60 ? '#b45309' : '#15803d' }}>
              GPU {vs.gpuUtilPct ?? 0}%{vs.gpuThrottled ? ' · throttled' : ''}
            </span>
          </div>
        )}
        {micError && <div style={{ color: '#b91c1c', wordBreak: 'break-word' }}>Mic: {micError}</div>}
        {vs.error && <div style={{ color: '#b91c1c', wordBreak: 'break-word' }}>{vs.error}</div>}
        {vs.workerState === 'missing-env' && onOpenSystemSetup && (
          <button
            type="button"
            className="ui-btn primary"
            style={{ width: '100%', marginTop: 3, padding: '2px 5px', fontSize: 10 }}
            onClick={onOpenSystemSetup}
          >
            Install Voice / System Setup
          </button>
        )}
      </div>

      {/* Compact side-by-side Language & Trigger selects */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3, flexShrink: 0 }}>
        <select
          title="Voice recognition language"
          style={{ width: '100%', minWidth: 0, fontSize: 10, padding: '1px 2px', height: 21 }}
          value={vc.languageMode}
          onChange={(e) => onSaveConfig({ voice: { ...vc, languageMode: e.target.value as AppConfig['voice']['languageMode'] } })}
        >
          <option value="auto">Auto TA+EN</option>
          <option value="ta">Tamil Only</option>
          <option value="en">English Only</option>
        </select>
        <select
          title="Verse trigger mode"
          style={{ width: '100%', minWidth: 0, fontSize: 10, padding: '1px 2px', height: 21 }}
          value={vc.triggerMode}
          onChange={(e) => onSaveConfig({ voice: { ...vc, triggerMode: e.target.value as AppConfig['voice']['triggerMode'] } })}
        >
          <option value="instant">Instant Live</option>
          <option value="preview">Preview</option>
          <option value="ptt">Push-to-Talk</option>
        </select>
      </div>

      {/* Live EN / TA Transcript Box */}
      <div className="white-box" style={{ padding: '2px 5px', fontSize: 10, lineHeight: 1.25, flexShrink: 0 }}>
        <div style={{ wordBreak: 'break-word' }}>
          <span className="muted" style={{ fontSize: 9 }}>EN: </span>
          <span>{vs.lastTranscriptEn || '—'}</span>
        </div>
        <div style={{ wordBreak: 'break-word', marginTop: 1, borderTop: '1px solid rgba(125,158,197,0.25)', paddingTop: 1 }}>
          <span className="muted" style={{ fontSize: 9 }}>TA: </span>
          <span>{vs.lastTranscriptTa || '—'}</span>
        </div>
      </div>

      {/* Matched Verse Card */}
      {vs.lastMatch && (
        <div
          className="col"
          style={{
            padding: '2px 5px',
            gap: 2,
            borderRadius: 4,
            background: 'rgba(22,163,74,0.14)',
            border: '1px solid #16a34a',
            flexShrink: 0
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', gap: 3 }}>
            <b style={{ fontSize: 10, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {formatRefLabel(vs.lastMatch.ref.book, vs.lastMatch.ref.chapter, vs.lastMatch.ref.verse, vs.lastMatch.ref.endVerse, config.language)}
            </b>
            <span className="muted" style={{ fontSize: 9.5, flexShrink: 0 }}>
              {vs.lastMatch.engine ? `${vs.lastMatch.engine} · ` : ''}{Math.round(vs.lastMatch.confidence * 100)}%
            </span>
          </div>
          <div className="row" style={{ gap: 3 }}>
            <button className="ui-btn grow" style={{ padding: '1px 4px', fontSize: 10 }} onClick={() => onPreview(vs.lastMatch!.ref)}>Prev</button>
            <button className="ui-btn ok grow" style={{ padding: '1px 4px', fontSize: 10 }} onClick={() => onShow(vs.lastMatch!.ref)}>Live</button>
          </div>
        </div>
      )}

      {/* Quoted Verse Candidates */}
      {vs.quoteCandidates.length > 0 && (
        <div className="col" style={{ gap: 1, flexShrink: 0 }}>
          <span className="muted" style={{ fontSize: 9.5 }}>Quoted matches:</span>
          {vs.quoteCandidates.slice(0, 3).map((q, i) => (
            <div
              key={i}
              className="list-item"
              style={{ fontSize: 10, padding: '1px 4px' }}
              onClick={() => onPreview({ book: q.book, chapter: q.chapter, verse: q.verse })}
              onDoubleClick={() => onShow({ book: q.book, chapter: q.chapter, verse: q.verse })}
            >
              <span>{formatRefLabel(q.book, q.chapter, q.verse, undefined, config.language)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Quick Test Transcript Input */}
      <div className="row" style={{ gap: 3, flexShrink: 0 }}>
        <input
          type="text"
          className="grow"
          style={{ minWidth: 0, fontSize: 10, height: 21 }}
          placeholder="e.g. matthew 5:11"
          value={testTxt}
          onChange={(e) => setTestTxt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitTest()
          }}
        />
        <button className="ui-btn primary" style={{ padding: '1px 6px', fontSize: 10, height: 21, flexShrink: 0 }} onClick={submitTest}>Test</button>
      </div>

      {/* Voice Settings Modal (Engine Profile, Mic, Hotkey, Confidence, Cooldown, Keyterms) */}
      {settingsOpen && (
        <div className="modal-backdrop" data-modal-open="1" onClick={() => onSettingsOpenChange(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 440 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>Voice Engine & Microphone Settings</h3>
              <button className="ui-btn" style={{ padding: '2px 8px' }} onClick={() => onSettingsOpenChange(false)}>Close</button>
            </div>

            <div className="opt-card">
              <div className="field-grid">
                <label>Engine Profile</label>
                <select value={vc.profile} onChange={(e) => onSaveConfig({ voice: { ...vc, profile: e.target.value as VoiceEngineProfile } })}>
                  <option value="auto">Auto-Detect GPU (best available &lt;=70% GPU)</option>
                  <option value="rtx5080-best">Best RTX 5080 (&lt;=70% GPU: Indic-Transcribe + Qwen3 + Whisper + Rescue)</option>
                  <option value="ultra-rtx5080">Ultra RTX 5080 (Whisper-Turbo + Tamil-Qwen3 1.7B)</option>
                  <option value="fast-dual">Fast Dual (Whisper-Turbo + Indic)</option>
                  <option value="dev-4gb">Dev 4GB (GTX 1650 Low VRAM)</option>
                  <option value="whisper-turbo">Whisper Large-v3-Turbo Only</option>
                  <option value="tamil-qwen3">Tamil-ASR-Qwen3 1.7B Only</option>
                  <option value="indic-conformer">IndicConformer 600M Only</option>
                  <option value="cpu">CPU Fallback</option>
                </select>
                <label>Input Source</label>
                <select value={vc.inputKind} onChange={(e) => onSaveConfig({ voice: { ...vc, inputKind: e.target.value as 'mic' | 'ndi' } })}>
                  <option value="mic">Microphone / Line-In</option>
                  <option value="ndi">NDI Audio Feed</option>
                </select>
                {vc.inputKind === 'mic' && (
                  <>
                    <label>Microphone</label>
                    <select value={vc.micDeviceId} onChange={(e) => onSaveConfig({ voice: { ...vc, micDeviceId: e.target.value } })}>
                      <option value="">System Default</option>
                      {micDevices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
                    </select>
                  </>
                )}
                {vc.inputKind === 'ndi' && (
                  <>
                    <label>NDI Audio</label>
                    <select value={vc.ndiAudioSource} onChange={(e) => {
                      onSaveConfig({ voice: { ...vc, ndiAudioSource: e.target.value } })
                      if (e.target.value) void window.scriptureShow.ndiConnectReceiver('voice-audio', e.target.value, 'audioOnly', true)
                      else void window.scriptureShow.ndiDisconnectReceiver('voice-audio')
                    }}>
                      <option value="">-- Select NDI Audio --</option>
                      {state.ndiStatus.sources.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </>
                )}
                <label>PTT Hotkey</label>
                <input type="text" value={vc.pttHotkey} onChange={(e) => onSaveConfig({ voice: { ...vc, pttHotkey: e.target.value } })} />
              </div>

              <div className="muted" style={{ fontSize: 10 }}>
                Active profile: <b>{vs.activeProfile || vc.profile}</b> · VAD {vs.vadMs}ms · ASR {vs.asrMs}ms · Parse {vs.parseMs}ms
                {vs.loadedEngines.length > 0 ? ` · ${vs.loadedEngines.join(' + ')}` : ''}
              </div>

              <VoiceSlider
                label="Confidence"
                value={vc.confidenceThreshold}
                min={0.4}
                max={0.98}
                step={0.02}
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onChange={(confidenceThreshold) => onSaveConfig({ voice: { ...vc, confidenceThreshold } })}
              />
              <VoiceSlider
                label="Cooldown"
                value={vc.cooldownMs}
                min={300}
                max={5000}
                step={100}
                formatValue={(v) => `${v}ms`}
                onChange={(cooldownMs) => onSaveConfig({ voice: { ...vc, cooldownMs } })}
              />

              <div className="chk-grid-2">
                <label className="chk-label"><input type="checkbox" checked={Boolean(vc.globalHotkey)} onChange={(e) => onSaveConfig({ voice: { ...vc, globalHotkey: e.target.checked } })} /> Global hotkey</label>
                <label className="chk-label"><input type="checkbox" checked={vc.enableConsensusVoter} onChange={(e) => onSaveConfig({ voice: { ...vc, enableConsensusVoter: e.target.checked } })} /> Consensus voter</label>
                <label className="chk-label"><input type="checkbox" checked={vc.enableQuoteFallback} onChange={(e) => onSaveConfig({ voice: { ...vc, enableQuoteFallback: e.target.checked } })} /> Quote fallback</label>
                <label className="chk-label"><input type="checkbox" checked={vc.autoStartWorker} onChange={(e) => onSaveConfig({ voice: { ...vc, autoStartWorker: e.target.checked } })} /> Auto-start GPU</label>
                <label className="chk-label"><input type="checkbox" checked={vc.enableRescueSlm !== false} onChange={(e) => onSaveConfig({ voice: { ...vc, enableRescueSlm: e.target.checked } })} /> SLM mispronunciation rescue</label>
                <label className="chk-label"><input type="checkbox" checked={Boolean(vc.rawMicAudio)} onChange={(e) => onSaveConfig({ voice: { ...vc, rawMicAudio: e.target.checked } })} /> Raw mic/mixer audio</label>
              </div>
              <label className="chk-label">
                <input
                  type="checkbox"
                  checked={vc.pauseOnManualClick !== false}
                  onChange={(e) => onSaveConfig({ voice: { ...vc, pauseOnManualClick: e.target.checked } })}
                /> Pause voice auto-jump (3.5s) after manual click
              </label>

              {state.hotkeyError && <div style={{ fontSize: 10.5, color: '#b91c1c' }}>{state.hotkeyError}</div>}

              <div className="col" style={{ gap: 3, paddingTop: 2 }}>
                <b style={{ fontSize: 10.5 }}>Custom Preacher Keyterms</b>
                <div className="row">
                  <input
                    type="text"
                    className="grow"
                    placeholder="Add alias or church term…"
                    value={newKeyterm}
                    onChange={(e) => setNewKeyterm(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addKeyterm() }}
                  />
                  <button className="ui-btn" onClick={addKeyterm}>Add</button>
                </div>
                <div className="row wrap" style={{ gap: 3 }}>
                  {vc.customKeyterms.map((k, i) => (
                    <span
                      key={i}
                      className="ui-btn"
                      style={{ padding: '1px 5px', fontSize: 10 }}
                      onClick={() => onSaveConfig({ voice: { ...vc, customKeyterms: vc.customKeyterms.filter((_, idx) => idx !== i) } })}
                    >
                      {k} ×
                    </span>
                  ))}
                </div>
              </div>

              <div className="col" style={{ gap: 3, paddingTop: 4 }}>
                <b style={{ fontSize: 10.5 }}>Mispronunciation Alias Map (Phrase → Book)</b>
                <div className="row" style={{ gap: 3 }}>
                  <input
                    type="text"
                    className="grow"
                    placeholder="e.g. தெசலோனிய"
                    value={newAliasPhrase}
                    onChange={(e) => setNewAliasPhrase(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') addCustomAlias() }}
                  />
                  <select
                    style={{ maxWidth: 130, fontSize: 10 }}
                    value={newAliasBookId}
                    onChange={(e) => setNewAliasBookId(Number(e.target.value))}
                  >
                    {BIBLE_BOOKS.map((b) => (
                      <option key={b.id} value={b.id}>{b.enName}</option>
                    ))}
                  </select>
                  <button className="ui-btn" onClick={addCustomAlias}>Add</button>
                </div>
                <div className="row wrap" style={{ gap: 3 }}>
                  {(vc.customAliases ?? []).map((a, i) => {
                    const bk = BIBLE_BOOKS.find((b) => b.id === a.bookId)
                    return (
                      <span
                        key={i}
                        className="ui-btn"
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        onClick={() => onSaveConfig({ voice: { ...vc, customAliases: (vc.customAliases ?? []).filter((_, idx) => idx !== i) } })}
                      >
                        {a.phrase} → {bk?.enShort || a.bookId} ×
                      </span>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
              {onOpenSystemSetup ? (
                <button
                  className="ui-btn"
                  onClick={() => { onSettingsOpenChange(false); onOpenSystemSetup() }}
                >
                  System Setup & Readiness…
                </button>
              ) : <span />}
              <button className="ui-btn primary" onClick={() => onSettingsOpenChange(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
