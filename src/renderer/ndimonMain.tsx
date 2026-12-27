import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { AppConfig, NdiMonConfig } from '@shared/types'
import { DEFAULT_NDIMON } from '@shared/defaults'

function NdiMonitorApp(): React.JSX.Element {
  const [cfg, setCfg] = useState<NdiMonConfig>(DEFAULT_NDIMON)
  const [sources, setSources] = useState<string[]>([])
  const [frame, setFrame] = useState<string | null>(null)
  const [showBar, setShowBar] = useState(true)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const gainRef = useRef<GainNode | null>(null)
  const nextPlayTimeRef = useRef(0)
  const volumeRef = useRef(DEFAULT_NDIMON.volume)

  useEffect(() => {
    volumeRef.current = cfg.volume
    if (gainRef.current) gainRef.current.gain.value = cfg.volume
  }, [cfg.volume])

  useEffect(() => {
    void window.scriptureShow.getBootstrap().then((b: { config: { ndiMon: NdiMonConfig }; state: { ndiStatus: { sources: string[] } } }) => {
      setCfg(b.config.ndiMon)
      volumeRef.current = b.config.ndiMon.volume
      setSources(b.state.ndiStatus.sources)
      if (b.config.ndiMon.ndiSource) {
        void window.scriptureShow.ndiConnectReceiver('ndimon', b.config.ndiMon.ndiSource, b.config.ndiMon.bandwidth, true)
      }
    })
    const offState = window.scriptureShow.onState((s) => setSources(s.ndiStatus.sources))
    const offCfg = window.scriptureShow.onConfigUpdate((c: AppConfig) => {
      setCfg(c.ndiMon)
    })
    const offFrame = window.scriptureShow.onNdiFrame((msg) => {
      const m = msg as { id?: string; jpegBase64?: string }
      if (m.id === 'ndimon' && m.jpegBase64) setFrame(`data:image/jpeg;base64,${m.jpegBase64}`)
    })
    const offAudio = window.scriptureShow.onNdiAudio(({ sampleRate, pcmBase64 }) => {
      if (volumeRef.current <= 0.001) return
      try {
        if (!audioCtxRef.current) {
          const ctx = new AudioContext({ sampleRate: sampleRate || 16000 })
          const gain = ctx.createGain()
          gain.gain.value = volumeRef.current
          gain.connect(ctx.destination)
          audioCtxRef.current = ctx
          gainRef.current = gain
          nextPlayTimeRef.current = ctx.currentTime + 0.08
        }
        const ctx = audioCtxRef.current
        if (ctx.state === 'suspended') void ctx.resume()
        const bin = atob(pcmBase64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        const i16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2))
        if (!i16.length) return
        const buf = ctx.createBuffer(1, i16.length, sampleRate || 16000)
        const ch = buf.getChannelData(0)
        for (let i = 0; i < i16.length; i++) ch[i] = i16[i] / 32768
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(gainRef.current!)
        const now = ctx.currentTime
        if (nextPlayTimeRef.current < now || nextPlayTimeRef.current - now > 0.6) {
          nextPlayTimeRef.current = now + 0.06
        }
        src.start(nextPlayTimeRef.current)
        nextPlayTimeRef.current += buf.duration
      } catch {
        // ignore audio decode error
      }
    })
    return () => {
      offState()
      offCfg()
      offFrame()
      offAudio()
      void audioCtxRef.current?.close()
    }
  }, [])

  const update = (patch: Partial<NdiMonConfig>) => {
    const next = { ...cfg, ...patch }
    setCfg(next)
    void window.scriptureShow.saveConfig({ ndiMon: next })
    if (patch.ndiSource !== undefined || patch.bandwidth !== undefined) {
      if (next.ndiSource) {
        void window.scriptureShow.ndiConnectReceiver('ndimon', next.ndiSource, next.bandwidth, true)
      } else {
        void window.scriptureShow.ndiDisconnectReceiver('ndimon')
      }
    }
  }

  const objFit =
    cfg.stretch === 'Fill' ? 'fill' : cfg.stretch === 'UniformToFill' ? 'cover' : cfg.stretch === 'None' ? 'none' : 'contain'

  return (
    <div
      style={{ width: '100vw', height: '100vh', position: 'relative', background: '#000', cursor: cfg.hideMouse ? 'none' : 'default' }}
      onMouseEnter={() => setShowBar(true)}
      onMouseLeave={() => setShowBar(false)}
    >
      {frame ? (
        <img src={frame} alt="NDI Feed" style={{ width: '100%', height: '100%', objectFit: objFit }} />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 13, textAlign: 'center', padding: 16 }}>
          <div>{cfg.ndiSource ? `Waiting for ${cfg.ndiSource}…` : 'Select an NDI source above'}</div>
          {cfg.ndiSource && (
            <div style={{ fontSize: 11, color: '#64748b' }}>
              Ensure Display NDI is enabled and press Show in ScriptureShow.
            </div>
          )}
        </div>
      )}

      {cfg.guidelines === 'Thirds' && (
        <svg style={{ position: 'absolute', inset: 0, pointerEvents: 'none', width: '100%', height: '100%' }}>
          <line x1="33.3%" y1="0" x2="33.3%" y2="100%" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          <line x1="66.6%" y1="0" x2="66.6%" y2="100%" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          <line x1="0" y1="33.3%" x2="100%" y2="33.3%" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          <line x1="0" y1="66.6%" x2="100%" y2="66.6%" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
        </svg>
      )}
      {cfg.guidelines === 'Safe' && (
        <svg style={{ position: 'absolute', inset: 0, pointerEvents: 'none', width: '100%', height: '100%' }}>
          <rect x="5%" y="5%" width="90%" height="90%" fill="none" stroke="rgba(250,204,21,0.6)" strokeDasharray="6 4" />
          <rect x="10%" y="10%" width="80%" height="80%" fill="none" stroke="rgba(56,189,248,0.6)" strokeDasharray="4 4" />
        </svg>
      )}
      {cfg.guidelines === 'Crosshair' && (
        <svg style={{ position: 'absolute', inset: 0, pointerEvents: 'none', width: '100%', height: '100%' }}>
          <line x1="50%" y1="0" x2="50%" y2="100%" stroke="rgba(56,189,248,0.6)" />
          <line x1="0" y1="50%" x2="100%" y2="50%" stroke="rgba(56,189,248,0.6)" />
        </svg>
      )}

      {showBar && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            display: 'flex',
            gap: 6,
            padding: 6,
            background: 'rgba(15,23,42,0.88)',
            borderBottom: '1px solid #334155',
            fontSize: 11,
            alignItems: 'center',
            flexWrap: 'wrap'
          }}
        >
          <select value={cfg.ndiSource} onChange={(e) => update({ ndiSource: e.target.value })}>
            <option value="">-- NDI Source --</option>
            {sources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button onClick={() => window.scriptureShow.ndiRefreshSources()}>Refresh</button>
          <select value={cfg.bandwidth} onChange={(e) => update({ bandwidth: e.target.value as NdiMonConfig['bandwidth'] })}>
            <option value="highest">Highest BW</option>
            <option value="lowest">Lowest BW</option>
            <option value="audioOnly">Audio Only</option>
          </select>
          <select value={cfg.stretch} onChange={(e) => update({ stretch: e.target.value as NdiMonConfig['stretch'] })}>
            <option value="Uniform">Uniform</option>
            <option value="Fill">Fill</option>
            <option value="UniformToFill">Crop/Cover</option>
            <option value="None">1:1 None</option>
          </select>
          <select value={cfg.guidelines} onChange={(e) => update({ guidelines: e.target.value as NdiMonConfig['guidelines'] })}>
            <option value="None">No Guides</option>
            <option value="Thirds">Rule of Thirds</option>
            <option value="Safe">Safe Action/Title</option>
            <option value="Crosshair">Crosshair</option>
          </select>
          <label><input type="checkbox" checked={cfg.hideMouse} onChange={(e) => update({ hideMouse: e.target.checked })} /> Hide Mouse</label>
          <label><input type="checkbox" checked={cfg.lockSizePosition} onChange={(e) => update({ lockSizePosition: e.target.checked })} /> Lock</label>
          <label><input type="checkbox" checked={cfg.onTop} onChange={(e) => update({ onTop: e.target.checked })} /> On Top</label>
          <label>Vol <input type="range" min={0} max={1} step={0.05} value={cfg.volume} onChange={(e) => update({ volume: Number(e.target.value) })} style={{ width: 60 }} /></label>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<NdiMonitorApp />)
