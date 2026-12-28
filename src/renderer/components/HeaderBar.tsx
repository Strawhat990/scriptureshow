import React from 'react'
import { Copy, Download, Minimize2, Mic, MicOff, Monitor, Moon, Pin, Square, Sun, Minus, X, Tv } from 'lucide-react'
import type { AppConfig, LiveState, PanelId } from '@shared/types'
import { formatRefLabel } from '@shared/books'
import logoHeader from '../assets/logo-header.png'

const PANEL_BUTTONS: Array<[PanelId, string]> = [
  ['ref', 'Reference'],
  ['brw', 'Browser'],
  ['ctl', 'Control'],
  ['mon', 'Monitor'],
  ['opt', 'Options'],
  ['prg', 'Program'],
  ['src', 'Search'],
  ['hst', 'History'],
  ['voice', 'Voice']
]

interface Props {
  config: AppConfig
  state: LiveState
  appMaximized: boolean
  appFullscreen: boolean
  t: (k: string) => string
  onTogglePanel: (id: PanelId) => void
  onOpenVoiceTab: () => void
  onOpenUpdatesTab: () => void
  onToggleNight: () => void
  onToggleOnTop: () => void
  onToggleVoice: () => void
  onToggleMaximize: () => void
  onToggleDisplay1Fullscreen: () => void
  onOpenHelp: () => void
}

export function HeaderBar({
  config,
  state,
  appMaximized,
  appFullscreen,
  t,
  onTogglePanel,
  onOpenVoiceTab,
  onOpenUpdatesTab,
  onToggleNight,
  onToggleOnTop,
  onToggleVoice,
  onToggleMaximize,
  onToggleDisplay1Fullscreen,
  onOpenHelp
}: Props): React.JSX.Element {
  const disp1On = config.displays[0]?.winEnabled
  const primaryVer = config.activeVersions[0] || 'KJV'
  const headerRef = state.visible
    ? formatRefLabel(state.liveRef.book, state.liveRef.chapter, state.liveRef.verse, state.liveRef.endVerse, config.language, primaryVer)
    : formatRefLabel(state.previewRef.book, state.previewRef.chapter, state.previewRef.verse, state.previewRef.endVerse, config.language, primaryVer)

  return (
    <header className="bs-chrome">
      {/* Row 1: Classic Glossy Blue Title Bar */}
      <div className="bs-titlebar">
        <div className="bs-brand">
          <img
            src={logoHeader}
            alt="ScriptureShow"
            width={22}
            height={22}
            draggable={false}
            style={{ display: 'block', flexShrink: 0 }}
          />
          <span>ScriptureShow</span>
          {state.instanceNumber > 1 && <span className="instance-badge">#{state.instanceNumber}</span>}
        </div>

        <div className="bs-title-ref">{headerRef}</div>

        <div className="row no-drag" style={{ gap: 2 }}>
          <button className={`win-btn ${config.alwaysOnTop ? 'active' : ''}`} onClick={onToggleOnTop} title="Always on top">
            <Pin size={11} />
          </button>
          <button className="win-btn" onClick={onToggleNight} title={config.nightMode ? 'Switch to Classic Blue Light Theme' : 'Switch to Night Mode'}>
            {config.nightMode ? <Sun size={11} /> : <Moon size={11} />}
          </button>
          <button className="win-btn" onClick={() => window.scriptureShow.minimize()} title="Minimize">
            <Minus size={11} />
          </button>
          <button
            className={`win-btn ${appFullscreen || appMaximized ? 'active' : ''}`}
            onClick={onToggleMaximize}
            title={appFullscreen ? 'Exit Fullscreen [Alt+Enter]' : appMaximized ? 'Restore Down' : 'Maximize (keeps taskbar visible · Alt+Enter for fullscreen)'}
          >
            {appFullscreen ? <Minimize2 size={11} /> : appMaximized ? <Copy size={10} /> : <Square size={10} />}
          </button>
          <button className="win-btn close" onClick={() => window.scriptureShow.exit()} title="Exit [F12]">
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Row 2: Soft Silver-Blue Pill Toolbar */}
      <div className="bs-toolbar">
        <div className="row" style={{ gap: 3, overflow: 'hidden' }}>
          {PANEL_BUTTONS.map(([id, label]) => (
            <button
              key={id}
              className={`tb-pill ${config.panels[id]?.visible ? 'active' : ''}`}
              onClick={() => onTogglePanel(id)}
              title={`Toggle ${label} panel`}
            >
              {t(`panel.${id}`) || label}
            </button>
          ))}
          <button className="tb-link" onClick={onOpenHelp} title="Keyboard Shortcuts [F1]">Help</button>
          <button className="tb-link" onClick={() => window.scriptureShow.exit()} title="Exit [F12]">Exit</button>
        </div>

        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
          {(state.updateStatus?.state === 'available' || state.updateStatus?.state === 'downloaded') && (
            <button
              className="tb-pill"
              style={
                state.updateStatus.state === 'downloaded'
                  ? { background: 'linear-gradient(180deg,#4ade80,#16a34a)', borderColor: '#15803d', color: '#fff' }
                  : { background: 'linear-gradient(180deg,#fde047,#f59e0b)', borderColor: '#b45309', color: '#111827' }
              }
              onClick={onOpenUpdatesTab}
              title={state.updateStatus.message || 'Software update'}
            >
              <Download size={11} />
              <span>{state.updateStatus.state === 'downloaded' ? `Install v${state.updateStatus.latestVersion}` : `v${state.updateStatus.latestVersion}`}</span>
            </button>
          )}
          <button
            className={`tb-pill ${state.voiceStatus.listening ? 'voice-live' : ''}`}
            onClick={onToggleVoice}
            onContextMenu={(e) => { e.preventDefault(); onOpenVoiceTab() }}
            title={`Toggle Voice-to-Verse (${config.voice.pttHotkey}) · Right-click for Voice settings`}
          >
            {state.voiceStatus.listening ? <Mic size={12} /> : <MicOff size={12} />}
            <span>{state.voiceStatus.listening ? 'Listening…' : 'Voice'}</span>
          </button>
          <button className="tb-pill" onClick={onOpenVoiceTab} title="Open Voice Settings">
            <span>Setup</span>
          </button>
          <button className="tb-pill" onClick={() => window.scriptureShow.openNdiMonitor()} title="Open NDI Video Monitor">
            <Monitor size={12} />
            <span>NDI</span>
          </button>
          <button
            className={`tb-pill ${disp1On ? 'active' : ''}`}
            onClick={onToggleDisplay1Fullscreen}
            title={disp1On ? 'Exit Display 1 Fullscreen' : 'Launch Display 1 Fullscreen Output'}
          >
            <Tv size={12} />
            <span>{disp1On ? 'Out ON' : 'Full Out'}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
