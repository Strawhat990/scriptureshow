import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppConfig,
  BibleMeta,
  LiveState,
  MediaStatusEvent,
  PanelId,
  ScreenInfo,
  ThemeConfig,
  VerseRef
} from '@shared/types'
import { argbToCss, deepMergeConfig, DEFAULT_PANELS } from '@shared/defaults'
import { getBookById } from '@shared/books'
import { DEFAULT_SHORTCUTS } from '@shared/shortcuts'
import enStrings from '@shared/i18n/en.json'
import taStrings from '@shared/i18n/ta.json'
import { publishMicLevel } from './lib/micLevelBus'
import { ErrorBoundary } from './components/ErrorBoundary'
import { HeaderBar } from './components/HeaderBar'
import { ReferencePanel } from './components/panels/ReferencePanel'
import { BrowserPanel, type BrowserMode } from './components/panels/BrowserPanel'
import { ControlPanel } from './components/panels/ControlPanel'
import { MonitorPanel } from './components/panels/MonitorPanel'
import { ProgramPanel } from './components/panels/ProgramPanel'
import { SearchPanel } from './components/panels/SearchPanel'
import { HistoryPanel } from './components/panels/HistoryPanel'
import { VoicePanel } from './components/panels/VoicePanel'
import { OptionsPanel, type OptionsTabId } from './components/panels/OptionsPanel'
import { SetupWizardModal } from './components/SetupWizardModal'
import appLogo from './assets/logo.png'

// Inline AudioWorklet processor: off-thread 16 kHz mono Int16 resampling from any hardware sampleRate
const PCM_WORKLET_CODE = `
class Pcm16Resampler extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.phase = 0;
    this.buf = [];
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || !ch.length) return true;
    let sum = 0;
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    const rms = Math.min(1, Math.sqrt(sum / ch.length) * 4);
    let pos = this.phase;
    while (pos < ch.length) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = ch[idx];
      const s1 = idx + 1 < ch.length ? ch[idx + 1] : s0;
      const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
      this.buf.push(sample < 0 ? sample * 32768 : sample * 32767);
      pos += this.ratio;
    }
    this.phase = pos - ch.length;
    if (this.buf.length >= 1024) {
      const out = Int16Array.from(this.buf);
      this.buf.length = 0;
      this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm16-resampler', Pcm16Resampler);
`

function BsPanel({
  title,
  flex,
  children
}: {
  title: string
  flex?: number | string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="bs-panel" style={flex !== undefined ? { flex } : undefined}>
      <div className="bs-panel-header">{title}</div>
      <div className="bs-panel-body">{children}</div>
    </section>
  )
}

export function App(): React.JSX.Element {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [themes, setThemes] = useState<ThemeConfig[]>([])
  const [bibles, setBibles] = useState<BibleMeta[]>([])
  const [screens, setScreens] = useState<ScreenInfo[]>([])
  const [profiles, setProfiles] = useState<string[]>(['Default'])
  const [state, setState] = useState<LiveState | null>(null)
  const [browserMode, setBrowserMode] = useState<BrowserMode>('verses')
  const [optionsTab, setOptionsTab] = useState<OptionsTabId>('themes')
  const [helpOpen, setHelpOpen] = useState(false)
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false)
  const [setupWizardOpen, setSetupWizardOpen] = useState(false)
  const [winState, setWinState] = useState({ maximized: false, fullscreen: false })
  const [micError, setMicError] = useState<string | null>(null)
  const [mediaStatus, setMediaStatus] = useState<MediaStatusEvent | null>(null)
  const [programIdx, setProgramIdx] = useState(0)
  const [toast, setToast] = useState<string | null>(null)
  const [themesSaveState, setThemesSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  const refInputRef = useRef<HTMLInputElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const workletNodeRef = useRef<AudioWorkletNode | null>(null)
  const isTogglingMicRef = useRef(false)
  const toastTimerRef = useRef<number | null>(null)
  const themesSaveSeqRef = useRef(0)
  const themesSavedTimerRef = useRef<number | null>(null)
  const themesRef = useRef<ThemeConfig[]>([])
  themesRef.current = themes

  const i18n = (config?.language === 'ta' ? taStrings : enStrings) as Record<string, string>
  const t = useCallback((key: string) => i18n[key] || key, [i18n])

  const notify = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500)
  }, [])

  const stopMic = useCallback(() => {
    try { workletNodeRef.current?.disconnect() } catch {}
    workletNodeRef.current = null
    mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop())
    mediaStreamRef.current = null
    void audioCtxRef.current?.close()
    audioCtxRef.current = null
    publishMicLevel(0)
  }, [])

  useEffect(() => {
    void window.scriptureShow.getBootstrap().then((b: {
      config: AppConfig
      themes: ThemeConfig[]
      bibles: BibleMeta[]
      state: LiveState
      profiles: string[]
      screens: ScreenInfo[]
    }) => {
      setConfig(b.config)
      setThemes(b.themes)
      setBibles(b.bibles)
      setState(b.state)
      setProgramIdx(b.state.programIndex ?? 0)
      setProfiles(b.profiles)
      setScreens(b.screens)
    })
    void window.scriptureShow.getWinState().then((ws) => setWinState(ws)).catch(() => {})
    const offWin = window.scriptureShow.onWinState((ws) => setWinState(ws))
    const offState = window.scriptureShow.onState((s) => {
      setState(s)
      if (Array.isArray(s.screens)) setScreens(s.screens)
      if (typeof s.programIndex === 'number') setProgramIdx(s.programIndex)
      if (!s.voiceStatus.listening || s.voiceStatus.workerState === 'stopped' || s.voiceStatus.workerState === 'error') {
        stopMic()
      }
    })
    const offCfg = window.scriptureShow.onConfigUpdate((c) => setConfig(c))
    const offThm = window.scriptureShow.onThemesUpdate((th) => setThemes(th))
    const offTick = window.scriptureShow.onAutoPlayTick((tick) => {
      setState((prev) => (prev ? { ...prev, autoPlayState: tick.state, autoPlayIndex: tick.index, autoPlayProgress: tick.progress } : prev))
    })
    const offMedia = window.scriptureShow.onMediaStatus((m) => setMediaStatus(m))
    return () => {
      offWin()
      offState()
      offCfg()
      offThm()
      offTick()
      offMedia()
      stopMic()
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      if (themesSavedTimerRef.current) window.clearTimeout(themesSavedTimerRef.current)
    }
  }, [stopMic])

  // Stop mic immediately if user switches voice input to NDI
  useEffect(() => {
    if (config?.voice.inputKind === 'ndi') stopMic()
  }, [config?.voice.inputKind, stopMic])

  // Apply skin CSS variables & night mode
  useEffect(() => {
    if (!config) return
    const r = document.documentElement.style
    r.setProperty('--skin-1', argbToCss(config.skin.col1))
    r.setProperty('--skin-2', argbToCss(config.skin.col2))
    r.setProperty('--skin-3', argbToCss(config.skin.col3))
    r.setProperty('--skin-4', argbToCss(config.skin.col4))
    r.setProperty('--skin-5', argbToCss(config.skin.col5))
    r.setProperty('--app-font-size', `${config.appFontSize}px`)
    document.body.classList.toggle('light-mode', !config.nightMode)
    document.body.classList.toggle('bs-night', config.nightMode)
  }, [config])

  // Real tooltip toggle wiring (suppress/restore native title attributes when tooltips disabled)
  useEffect(() => {
    if (!config) return
    const enabled = config.tooltips
    const onOver = (e: MouseEvent) => {
      let el = e.target as HTMLElement | null
      while (el) {
        if (!enabled) {
          const t = el.getAttribute('title')
          if (t !== null) {
            el.setAttribute('data-bs-saved-title', t)
            el.removeAttribute('title')
          }
        } else {
          const saved = el.getAttribute('data-bs-saved-title')
          if (saved !== null) {
            el.setAttribute('title', saved)
            el.removeAttribute('data-bs-saved-title')
          }
        }
        el = el.parentElement
      }
    }
    if (enabled) {
      document.querySelectorAll('[data-bs-saved-title]').forEach((node) => {
        const s = node.getAttribute('data-bs-saved-title')
        if (s !== null) node.setAttribute('title', s)
        node.removeAttribute('data-bs-saved-title')
      })
    }
    document.addEventListener('mouseover', onOver, true)
    return () => document.removeEventListener('mouseover', onOver, true)
  }, [config?.tooltips])

  const saveConfig = useCallback((patch: Partial<AppConfig>) => {
    setConfig((prev) => (prev ? deepMergeConfig(prev, patch) : prev))
    void window.scriptureShow.saveConfig(patch).catch((err) => {
      notify(`Save config failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }, [notify])

  const saveThemes = useCallback((nextOrUpdater: ThemeConfig[] | ((prev: ThemeConfig[]) => ThemeConfig[])) => {
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(themesRef.current) : nextOrUpdater
    themesRef.current = next
    setThemes(next)
    const seq = ++themesSaveSeqRef.current
    setThemesSaveState('saving')
    if (themesSavedTimerRef.current) window.clearTimeout(themesSavedTimerRef.current)
    void window.scriptureShow.saveThemes(next).then((resolved) => {
      if (seq !== themesSaveSeqRef.current) return
      if (Array.isArray(resolved)) {
        themesRef.current = resolved
        setThemes(resolved)
      }
      setThemesSaveState('saved')
      themesSavedTimerRef.current = window.setTimeout(() => setThemesSaveState('idle'), 1800)
    }).catch((err) => {
      if (seq === themesSaveSeqRef.current) setThemesSaveState('error')
      notify(`Save themes failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }, [notify])

  const togglePanel = useCallback((id: PanelId) => {
    setConfig((prev) => {
      if (!prev) return prev
      const p = prev.panels[id]
      if (id === 'voice' && p.visible) setVoiceSettingsOpen(false)
      const nextPanels = { ...prev.panels, [id]: { ...p, visible: !p.visible } }
      void window.scriptureShow.saveConfig({ panels: nextPanels })
      return { ...prev, panels: nextPanels }
    })
  }, [])

  const openOptionsTab = useCallback((nextTab: OptionsTabId) => {
    setOptionsTab(nextTab)
    setConfig((prev) => {
      if (!prev || prev.panels.opt.visible) return prev
      const nextPanels = { ...prev.panels, opt: { ...prev.panels.opt, visible: true } }
      void window.scriptureShow.saveConfig({ panels: nextPanels })
      return { ...prev, panels: nextPanels }
    })
  }, [])

  const openVoiceSetup = useCallback(() => {
    setVoiceSettingsOpen(true)
    setConfig((prev) => {
      if (!prev || prev.panels.voice.visible) return prev
      const nextPanels = { ...prev.panels, voice: { ...prev.panels.voice, visible: true } }
      void window.scriptureShow.saveConfig({ panels: nextPanels })
      return { ...prev, panels: nextPanels }
    })
  }, [])

  const resetLayout = useCallback(() => {
    const fresh = JSON.parse(JSON.stringify(DEFAULT_PANELS)) as AppConfig['panels']
    saveConfig({ panels: fresh })
    notify('Panel layout reset to defaults.')
  }, [saveConfig, notify])

  const refreshScreens = useCallback(async (): Promise<ScreenInfo[]> => {
    try {
      const list = (await window.scriptureShow.listScreens()) as ScreenInfo[]
      if (Array.isArray(list)) setScreens(list)
      return Array.isArray(list) ? list : []
    } catch (err) {
      notify(`Display detect failed: ${err instanceof Error ? err.message : String(err)}`)
      return []
    }
  }, [notify])

  const toggleMonitorMode = useCallback(() => {
    if (!state) return
    const nextMode = state.monitorMode === 'live' ? 'preview' : 'live'
    setState((s) => (s ? { ...s, monitorMode: nextMode } : s))
    void window.scriptureShow.setMonitorMode(nextMode)
  }, [state])

  const toggleAppMaximize = useCallback(() => {
    void window.scriptureShow.toggleMaximize().then((ws) => setWinState(ws))
  }, [])

  const toggleAppFullscreen = useCallback(() => {
    void window.scriptureShow.toggleAppFullscreen().then((fs) => {
      setWinState((prev) => ({ ...prev, fullscreen: fs }))
    })
  }, [])

  const toggleDisplay1Fullscreen = useCallback(() => {
    void window.scriptureShow.toggleDisplayFullscreen(1).catch((err) => notify(String(err)))
  }, [notify])

  const toggleVoiceListen = useCallback(async () => {
    if (!state || !config || isTogglingMicRef.current) return
    const nextOn = !state.voiceStatus.listening
    setMicError(null)
    if (!nextOn) {
      stopMic()
      void window.scriptureShow.voiceListen(false)
      return
    }
    if (config.voice.inputKind === 'mic') {
      isTogglingMicRef.current = true
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: config.voice.micDeviceId ? { exact: config.voice.micDeviceId } : undefined,
            channelCount: 1,
            echoCancellation: !config.voice.rawMicAudio,
            noiseSuppression: !config.voice.rawMicAudio,
            autoGainControl: !config.voice.rawMicAudio
          }
        })
        mediaStreamRef.current = stream
        const ctx = new AudioContext()
        audioCtxRef.current = ctx
        const blobUrl = URL.createObjectURL(new Blob([PCM_WORKLET_CODE], { type: 'application/javascript' }))
        try {
          await ctx.audioWorklet.addModule(blobUrl)
        } finally {
          URL.revokeObjectURL(blobUrl)
        }
        const src = ctx.createMediaStreamSource(stream)
        const node = new AudioWorkletNode(ctx, 'pcm16-resampler')
        node.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
          publishMicLevel(ev.data.rms)
          window.scriptureShow.voicePushPcm(ev.data.pcm)
        }
        src.connect(node)
        workletNodeRef.current = node
      } catch (err) {
        stopMic()
        const msg = err instanceof Error ? err.message : 'Microphone access denied'
        setMicError(msg)
        notify(`Microphone error: ${msg}`)
        isTogglingMicRef.current = false
        return
      } finally {
        isTogglingMicRef.current = false
      }
    }
    void window.scriptureShow.voiceListen(true)
  }, [state, config, stopMic, notify])

  const stopVoiceWorker = useCallback(() => {
    stopMic()
    void window.scriptureShow.voiceStop()
  }, [stopMic])

  const stepVerse = useCallback((delta: number) => {
    if (!state) return
    const cur = state.previewRef
    const book = getBookById(cur.book)
    if (!book) return
    const maxV = book.chapterCounts[cur.chapter - 1] || 1
    let nextC = cur.chapter
    let nextV = cur.verse + delta
    if (nextV < 1 && nextC > 1) {
      nextC--
      nextV = book.chapterCounts[nextC - 1] || 1
    } else if (nextV > maxV && nextC < book.chapterCounts.length) {
      nextC++
      nextV = 1
    } else {
      nextV = Math.max(1, Math.min(maxV, nextV))
    }
    const nextRef: VerseRef = { book: cur.book, chapter: nextC, verse: nextV }
    if (state.visible && !state.frozen) void window.scriptureShow.showLive(nextRef)
    else void window.scriptureShow.setPreview(nextRef)
  }, [state])

  // Global keyboard shortcuts with modal-Escape guard & F11 double-fire guard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)
      if (e.key === 'Enter' && e.altKey) { e.preventDefault(); toggleAppFullscreen(); return }
      if (e.key === 'Escape') {
        const modal = document.querySelector('[data-modal-open="1"]') as HTMLElement | null
        if (modal) {
          e.preventDefault()
          modal.click()
          return
        }
        e.preventDefault()
        void window.scriptureShow.hideLive()
        return
      }
      if (e.key === 'F1') { e.preventDefault(); setHelpOpen((o) => !o) }
      else if (e.key === 'F2' && state) {
        e.preventDefault()
        const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `prg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        const next = [...state.program, { id, ref: { ...state.previewRef } }]
        void window.scriptureShow.setProgram(next)
        setProgramIdx(next.length - 1)
      }
      else if (e.key === 'F3') { e.preventDefault(); void window.scriptureShow.loadPrgDialog().catch((err) => notify(String(err))) }
      else if (e.key === 'F4' && state) { e.preventDefault(); void window.scriptureShow.savePrgDialog(state.program).catch((err) => notify(String(err))) }
      else if (e.key === 'F5') {
        e.preventDefault()
        if (config && !config.panels.ref.visible) togglePanel('ref')
        setTimeout(() => refInputRef.current?.focus(), 30)
      }
      else if (e.key === 'F6') {
        e.preventDefault()
        if (config && !config.panels.src.visible) togglePanel('src')
        setTimeout(() => searchInputRef.current?.focus(), 30)
      }
      else if (e.key === 'F7') { e.preventDefault(); toggleMonitorMode() }
      else if (e.key === 'F8') { e.preventDefault(); setBrowserMode('books') }
      else if (e.key === 'F9' && state) {
        e.preventDefault()
        void window.scriptureShow.setPreview(state.previewRef)
        void window.scriptureShow.setMonitorMode('preview')
      }
      else if (e.key === 'F10') { e.preventDefault(); void window.scriptureShow.toggleShowFreeze() }
      else if (e.key === 'F11' && !state?.globalHotkeyActive) {
        e.preventDefault()
        void toggleVoiceListen()
      }
      else if (e.key === 'F12') { e.preventDefault(); void window.scriptureShow.exit() }
      else if (e.key === 'PageUp' && !inInput) { e.preventDefault(); stepVerse(-1) }
      else if (e.key === 'PageDown' && !inInput) { e.preventDefault(); stepVerse(1) }
      else if ((e.key === '+' || e.key === '=') && !inInput && state?.program.length) {
        e.preventDefault()
        const idx = Math.min(state.program.length - 1, programIdx + 1)
        setProgramIdx(idx)
        void window.scriptureShow.setProgramIndex(idx)
        void window.scriptureShow.showLive(state.program[idx].ref)
      }
      else if (e.key === '-' && !inInput && state?.program.length) {
        e.preventDefault()
        const idx = Math.max(0, programIdx - 1)
        setProgramIdx(idx)
        void window.scriptureShow.setProgramIndex(idx)
        void window.scriptureShow.showLive(state.program[idx].ref)
      }
    }
    window.addEventListener('keydown', onKey)
    const offShort = window.scriptureShow.onShortcut((id) => {
      if (id === 'voicePtt') void toggleVoiceListen()
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      offShort()
    }
  }, [state, config, programIdx, toggleVoiceListen, stepVerse, toggleMonitorMode, toggleAppFullscreen, togglePanel, notify])

  // Dynamic 4-column grid: sidebars clamp cleanly on 1440p/4K so extra width goes to Browser & Monitor
  const gridTemplateColumns = useMemo(() => {
    if (!config) return ''
    const cols: string[] = []
    if (config.panels.ref.visible) cols.push('clamp(160px, 14vw, 240px)')
    if (config.panels.brw.visible || config.panels.ctl.visible) cols.push('minmax(275px, 1fr)')
    if (config.panels.mon.visible || config.panels.opt.visible) cols.push('minmax(335px, 1.22fr)')
    if (config.panels.prg.visible || config.panels.src.visible || config.panels.hst.visible || config.panels.voice.visible) cols.push('clamp(178px, 16vw, 270px)')
    return cols.length ? cols.join(' ') : '1fr'
  }, [config])

  if (!config || !state) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#cfe2fa', color: '#132238', fontWeight: 600 }}>
        Loading ScriptureShow…
      </div>
    )
  }

  const showCol1 = config.panels.ref.visible
  const showCol2 = config.panels.brw.visible || config.panels.ctl.visible
  const showCol3 = config.panels.mon.visible || config.panels.opt.visible
  const showCol4 = config.panels.prg.visible || config.panels.src.visible || config.panels.hst.visible || config.panels.voice.visible

  return (
    <ErrorBoundary label="ScriptureShow">
      <div className="app-shell">
        <HeaderBar
          config={config}
          state={state}
          appMaximized={winState.maximized}
          appFullscreen={winState.fullscreen}
          t={t}
          onTogglePanel={togglePanel}
          onOpenVoiceTab={openVoiceSetup}
          onOpenUpdatesTab={() => openOptionsTab('preferences')}
          onToggleNight={() => saveConfig({ nightMode: !config.nightMode })}
          onToggleOnTop={() => saveConfig({ alwaysOnTop: !config.alwaysOnTop })}
          onToggleVoice={() => void toggleVoiceListen()}
          onToggleMaximize={toggleAppMaximize}
          onToggleDisplay1Fullscreen={toggleDisplay1Fullscreen}
          onOpenHelp={() => setHelpOpen(true)}
        />

        <div className="bs-grid-workspace" style={{ gridTemplateColumns }}>
          {/* Column 1: Reference */}
          {showCol1 && (
            <div className="bs-col">
              <BsPanel title={t('panel.ref')} flex="1">
                <ReferencePanel
                  config={config}
                  bibles={bibles}
                  previewRef={state.previewRef}
                  refInputRef={refInputRef}
                  onPreview={(r) => void window.scriptureShow.setPreview(r)}
                  onShow={(r) => void window.scriptureShow.showLive(r)}
                  onSaveConfig={saveConfig}
                  onOpenBiblesTab={() => openOptionsTab('bibles')}
                />
              </BsPanel>
            </div>
          )}

          {/* Column 2: Browser + Control */}
          {showCol2 && (
            <div className="bs-col">
              {config.panels.brw.visible && (
                <BsPanel title={t('panel.brw')} flex="3.1">
                  <BrowserPanel
                    config={config}
                    bibles={bibles}
                    state={state}
                    mode={browserMode}
                    onSetMode={setBrowserMode}
                    onPreview={(r) => void window.scriptureShow.setPreview(r)}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                    onFreeze={(r) => void window.scriptureShow.freezeVerse(r)}
                    onHide={() => void window.scriptureShow.hideLive()}
                    onAddProgram={(r) => {
                      const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `prg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
                      void window.scriptureShow.setProgram([...state.program, { id, ref: r }])
                    }}
                    onHighlight={(txt) => void window.scriptureShow.setHighlight(txt)}
                    onChangeFontSize={(brwFontSize) => saveConfig({ brwFontSize })}
                  />
                </BsPanel>
              )}
              {config.panels.ctl.visible && (
                <BsPanel title={t('panel.ctl')} flex="1">
                  <ControlPanel
                    state={state}
                    language={config.language}
                    disp1WinEnabled={config.displays[0]?.winEnabled ?? false}
                    t={t}
                    onToggleShowFreeze={() => void window.scriptureShow.toggleShowFreeze()}
                    onHide={() => void window.scriptureShow.hideLive()}
                    onToggleMonitorMode={toggleMonitorMode}
                    onToggleFullscreenOutput={toggleDisplay1Fullscreen}
                    onStepVerse={stepVerse}
                    onPart={(d) => void window.scriptureShow.setPart(d)}
                    onToggleVoice={() => void toggleVoiceListen()}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                  />
                </BsPanel>
              )}
            </div>
          )}

          {/* Column 3: Monitor + Options (incl. Themes, Configure, Display, Preferences, Bibles, AutoPlay) */}
          {showCol3 && (
            <div className="bs-col">
              {config.panels.mon.visible && (
                <BsPanel title={t('panel.mon')} flex="1.15">
                  <MonitorPanel
                    config={config}
                    state={state}
                    screens={screens}
                    onToggleMonitorMode={toggleMonitorMode}
                    onShowPreviewLive={() => void window.scriptureShow.showLive(state.previewRef)}
                  />
                </BsPanel>
              )}
              {config.panels.opt.visible && (
                <BsPanel title={t('panel.opt')} flex="1.3">
                  <OptionsPanel
                    tab={optionsTab}
                    onTabChange={setOptionsTab}
                    config={config}
                    themes={themes}
                    bibles={bibles}
                    screens={screens}
                    profiles={profiles}
                    state={state}
                    mediaStatus={mediaStatus}
                    themesSaveState={themesSaveState}
                    t={t}
                    onNotify={notify}
                    onResetLayout={resetLayout}
                    onRefreshScreens={refreshScreens}
                    onSaveConfig={saveConfig}
                    onSaveThemes={saveThemes}
                    onBiblesChanged={setBibles}
                    onSetVerseList={(refs) => void window.scriptureShow.setVerseList(refs)}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                  />
                </BsPanel>
              )}
            </div>
          )}

          {/* Column 4: Program + Search + History + Voice */}
          {showCol4 && (
            <div className="bs-col">
              {config.panels.prg.visible && (
                <BsPanel title={t('panel.prg')} flex="1.15">
                  <ProgramPanel
                    items={state.program}
                    selIdx={programIdx}
                    onSelectIdx={(i) => {
                      setProgramIdx(i)
                      void window.scriptureShow.setProgramIndex(i)
                    }}
                    language={config.language}
                    previewRef={state.previewRef}
                    onChange={(items) => void window.scriptureShow.setProgram(items)}
                    onPreview={(r) => void window.scriptureShow.setPreview(r)}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                  />
                </BsPanel>
              )}
              {config.panels.src.visible && (
                <BsPanel title={t('panel.src')} flex="0.85">
                  <SearchPanel
                    activeVersion={config.activeVersions[0] || bibles[0]?.id || 'KJV'}
                    language={config.language}
                    currentRef={state.previewRef}
                    searchInputRef={searchInputRef}
                    onPreview={(r) => void window.scriptureShow.setPreview(r)}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                  />
                </BsPanel>
              )}
              {config.panels.hst.visible && (
                <BsPanel title={t('panel.hst')} flex="0.55">
                  <HistoryPanel
                    items={state.history}
                    onPreview={(r) => void window.scriptureShow.setPreview(r)}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                  />
                </BsPanel>
              )}
              {config.panels.voice.visible && (
                <BsPanel title={t('panel.voice')} flex="1.7">
                  <VoicePanel
                    config={config}
                    state={state}
                    micError={micError}
                    settingsOpen={voiceSettingsOpen}
                    onSettingsOpenChange={setVoiceSettingsOpen}
                    onOpenSystemSetup={() => setSetupWizardOpen(true)}
                    onToggleListen={() => void toggleVoiceListen()}
                    onStopWorker={stopVoiceWorker}
                    onSaveConfig={saveConfig}
                    onShow={(r) => void window.scriptureShow.showLive(r)}
                    onPreview={(r) => void window.scriptureShow.setPreview(r)}
                  />
                </BsPanel>
              )}
            </div>
          )}
        </div>

        {/* Status Footer */}
        <div className="status-bar">
          <span>
            Bibles: {config.activeVersions.join(', ')} · OBS: {state.obsUrlBase}/overlay/1 · NDI: {state.ndiStatus.runtimeFound ? (state.ndiStatus.bridgeRunning ? 'Active' : 'Ready') : 'Not Installed'}
          </span>
          <span>
            Voice: {state.voiceStatus.listening ? 'LISTENING' : state.voiceStatus.workerState} · {config.profile}
          </span>
        </div>

        {/* Toast notification for IPC / media / import errors */}
        {toast && (
          <div
            onClick={() => setToast(null)}
            style={{
              position: 'fixed',
              bottom: 30,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(15, 23, 42, 0.94)',
              color: '#f8fafc',
              border: '1px solid #38bdf8',
              borderRadius: 6,
              padding: '7px 14px',
              fontSize: 12,
              zIndex: 10000,
              boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
              cursor: 'pointer'
            }}
          >
            {toast}
          </div>
        )}

        {/* Keyboard Shortcuts Help Modal [F1] */}
        {helpOpen && (
          <div className="modal-backdrop" data-modal-open="1" onClick={() => setHelpOpen(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 420 }}>
              <div className="row" style={{ gap: 10, marginBottom: 8 }}>
                <img src={appLogo} alt="ScriptureShow" width={36} height={36} style={{ display: 'block', flexShrink: 0 }} />
                <h3 style={{ margin: 0 }}>ScriptureShow — Keyboard Shortcuts</h3>
              </div>
              <div className="field-grid" style={{ fontSize: 11 }}>
                {DEFAULT_SHORTCUTS.map((s) => (
                  <React.Fragment key={s.id}>
                    <code style={{ fontWeight: 700 }}>{s.key}</code>
                    <span>{s.label}</span>
                  </React.Fragment>
                ))}
                <code style={{ fontWeight: 700 }}>Alt+Enter</code>
                <span>Toggle App Fullscreen</span>
                <code style={{ fontWeight: 700 }}>Ctrl+Wheel</code>
                <span>Zoom Monitor preview</span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
                <button className="ui-btn" onClick={() => { setHelpOpen(false); setSetupWizardOpen(true) }}>System Setup…</button>
                <button className="ui-btn primary" onClick={() => setHelpOpen(false)}>Close</button>
              </div>
            </div>
          </div>
        )}

        <SetupWizardModal open={setupWizardOpen} onClose={() => setSetupWizardOpen(false)} />
      </div>
    </ErrorBoundary>
  )
}
