import React, { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle, RefreshCw, Download, FolderOpen, X } from 'lucide-react'
import type { SetupProgressEvent, SystemReadiness } from '@shared/types'

interface Props {
  open: boolean
  onClose: () => void
}

function StatusRow({ ok, label, detail, action }: { ok: boolean; label: string; detail: string; action?: React.ReactNode }): React.JSX.Element {
  return (
    <div
      className="row"
      style={{
        justifyContent: 'space-between',
        gap: 8,
        padding: '6px 8px',
        borderRadius: 4,
        border: '1px solid var(--border-col)',
        background: 'rgba(255,255,255,0.65)'
      }}
    >
      <div className="row" style={{ gap: 7, minWidth: 0 }}>
        {ok
          ? <CheckCircle2 size={15} color="#16a34a" style={{ flexShrink: 0 }} />
          : <AlertTriangle size={15} color="#d97706" style={{ flexShrink: 0 }} />}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 11.5 }}>{label}</div>
          <div className="muted" style={{ fontSize: 10, wordBreak: 'break-word' }}>{detail}</div>
        </div>
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  )
}

export function SetupWizardModal({ open, onClose }: Props): React.JSX.Element | null {
  const [info, setInfo] = useState<SystemReadiness | null>(null)
  const [busy, setBusy] = useState<'ndi' | 'voice' | null>(null)
  const [progress, setProgress] = useState<SetupProgressEvent | null>(null)
  const [includeConformer, setIncludeConformer] = useState(false)

  const refresh = () => {
    void window.scriptureShow.checkSystem().then(setInfo).catch(() => {})
  }

  useEffect(() => {
    if (!open) return
    refresh()
    const off = window.scriptureShow.onSetupProgress((ev) => {
      setProgress(ev)
      if (ev.done) {
        setBusy(null)
        refresh()
      }
    })
    return () => off()
  }, [open])

  if (!open) return null

  const runNdi = async () => {
    setBusy('ndi')
    setProgress({ task: 'ndi', step: 'start', pct: 5, msg: 'Starting NDI 6 Runtime installer…' })
    const res = await window.scriptureShow.installNdi()
    setInfo(res.readiness)
    setBusy(null)
  }

  const runVoice = async () => {
    setBusy('voice')
    setProgress({ task: 'voice', step: 'start', pct: 2, msg: 'Starting GPU-aware Voice setup…' })
    const res = await window.scriptureShow.setupVoice({ includeConformer })
    setInfo(res.readiness)
    setBusy(null)
  }

  const runVoiceOffline = async () => {
    setBusy('voice')
    setProgress({ task: 'voice', step: 'start', pct: 2, msg: 'Select offline USB voice bundle folder…' })
    const res = await window.scriptureShow.installVoiceOffline()
    setInfo(res.readiness)
    if (res.canceled) setProgress(null)
    setBusy(null)
  }

  return (
    <div className="modal-backdrop" data-modal-open="1" onClick={() => { if (!busy) onClose() }}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>System Setup & Readiness</h3>
          <div className="row" style={{ gap: 4 }}>
            <button className="ui-btn" disabled={Boolean(busy)} onClick={refresh} title="Re-check components">
              <RefreshCw size={11} /> Recheck
            </button>
            <button className="ui-btn" disabled={Boolean(busy)} onClick={onClose}>
              <X size={12} />
            </button>
          </div>
        </div>

        <div className="muted" style={{ fontSize: 10.5, marginBottom: 8 }}>
          Bible projection works immediately offline. Use 1-click setup below for optional NDI 6 output and offline Tamil + English Voice-to-Verse.
          {info && info.freeDiskGb > 0 ? ` Free disk: ${info.freeDiskGb} GB.` : ''}
        </div>

        {!info ? (
          <div style={{ padding: 16, textAlign: 'center' }} className="muted">Checking system components…</div>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            <StatusRow
              ok
              label="Core App, 4 Bibles & Fonts"
              detail="KJV, WEB, Tamil IRV, Hindi IRV + Noto Tamil & Devanagari fonts bundled offline"
            />
            <StatusRow
              ok={info.ndiBridge.ok}
              label="NDI 6 Sidecar Bridge"
              detail={info.ndiBridge.ok ? 'Self-contained NdiBridge.exe ready (no .NET install needed)' : 'NdiBridge.exe missing in resources'}
            />
            <StatusRow
              ok={info.ffmpeg.ok}
              label="Video Transcoder (FFmpeg)"
              detail={info.ffmpeg.bundled ? 'Bundled ffmpeg.exe ready for .wmv/.avi/.mkv & thumbnails' : 'Using system PATH ffmpeg'}
            />
            <StatusRow
              ok={info.ndiRuntime.ok}
              label="NDI 6 Runtime"
              detail={info.ndiRuntime.ok ? `${info.ndiRuntime.version || 'NDI'} installed` : 'Not installed — required for NDI network video output'}
              action={
                !info.ndiRuntime.ok && (
                  <button className="ui-btn primary" disabled={Boolean(busy)} onClick={() => void runNdi()}>
                    <Download size={11} /> Install NDI
                  </button>
                )
              }
            />
            <StatusRow
              ok={info.voiceVenv.ok}
              label="Voice Python / GPU Engine"
              detail={
                info.voiceVenv.ok
                  ? 'Local voice environment ready'
                  : 'Missing — auto-detects RTX 5080 (cu128), GTX/RTX, or CPU'
              }
              action={
                <div className="row" style={{ gap: 4 }}>
                  <button className="ui-btn primary" disabled={Boolean(busy)} onClick={() => void runVoice()}>
                    <Download size={11} /> {info.voiceVenv.ok ? 'Repair' : 'Install'}
                  </button>
                  <button className="ui-btn" disabled={Boolean(busy)} onClick={() => void runVoiceOffline()} title="Install from air-gapped USB bundle">
                    <FolderOpen size={11} /> USB
                  </button>
                </div>
              }
            />
            <StatusRow
              ok={info.voiceModels.ok}
              label="Offline Speech Models"
              detail={
                info.voiceModels.ok
                  ? `${info.voiceModels.installed.length} model folder(s) cached`
                  : 'Will auto-download matching models during Voice install (or copy via USB)'
              }
            />

            <label className="chk-label" style={{ fontSize: 10.5, paddingTop: 2 }}>
              <input
                type="checkbox"
                checked={includeConformer}
                disabled={Boolean(busy)}
                onChange={(e) => setIncludeConformer(e.target.checked)}
              />
              Also pre-download optional IndicConformer 600M (for 3-engine consensus on RTX 5080)
            </label>
          </div>
        )}

        {progress && (
          <div
            className="col"
            style={{
              marginTop: 10,
              gap: 4,
              padding: '6px 8px',
              borderRadius: 4,
              border: `1px solid ${progress.error ? '#dc2626' : 'var(--border-col)'}`,
              background: progress.error ? 'rgba(220,38,38,0.1)' : 'rgba(59,130,246,0.08)'
            }}
          >
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 10.5 }}>
              <b style={{ color: progress.error ? '#b91c1c' : 'var(--text-main)' }}>
                {progress.error ? 'Setup Error' : progress.done ? 'Setup Complete' : `Installing ${progress.task.toUpperCase()}… ${progress.pct}%`}
              </b>
              {busy && (
                <button className="ui-btn danger" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => void window.scriptureShow.cancelSetup()}>
                  Cancel
                </button>
              )}
            </div>
            <div style={{ height: 6, background: '#cbd5e1', borderRadius: 3, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${progress.error ? 100 : progress.pct}%`,
                  background: progress.error ? '#dc2626' : progress.done ? '#16a34a' : '#2563eb',
                  transition: 'width 200ms ease'
                }}
              />
            </div>
            <div className="muted" style={{ fontSize: 10, wordBreak: 'break-word' }}>{progress.error || progress.msg}</div>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
          <button className="ui-btn primary" disabled={Boolean(busy)} onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}
