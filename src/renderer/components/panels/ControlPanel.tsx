import React from 'react'
import { ArrowDown, ArrowUp, Eye, Maximize2, Minimize2, Mic, MicOff } from 'lucide-react'
import type { LiveState, VerseRef } from '@shared/types'
import { formatRefLabel } from '@shared/books'

interface Props {
  state: LiveState
  language: string
  disp1WinEnabled: boolean
  t: (k: string) => string
  onToggleShowFreeze: () => void
  onHide: () => void
  onToggleMonitorMode: () => void
  onToggleFullscreenOutput: () => void
  onStepVerse: (delta: number) => void
  onPart: (delta: number) => void
  onToggleVoice: () => void
  onShow: (ref?: VerseRef) => void
}

export function ControlPanel({
  state,
  language,
  disp1WinEnabled,
  t,
  onToggleShowFreeze,
  onHide,
  onToggleMonitorMode,
  onToggleFullscreenOutput,
  onStepVerse,
  onPart,
  onToggleVoice
}: Props): React.JSX.Element {
  const showLabel = !state.visible ? t('ctl.show') : state.frozen ? t('ctl.unfreeze') : t('ctl.freeze')
  const showCls = !state.visible ? '' : state.frozen ? 'is-frozen' : 'is-live'

  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      {/* Photo-matched 2x2 Bold Bevel Grid: Show/Hide (left) + ↑/↓ (right) */}
      <div className="grow" style={{ display: 'grid', gridTemplateColumns: '1.8fr 1fr', gridTemplateRows: '1fr 1fr', gap: 4 }}>
        <button className={`ctl-big-btn ${showCls}`} onClick={onToggleShowFreeze} title="Show / Freeze / Unfreeze [F10]">
          {showLabel}
        </button>
        <button className="ctl-big-btn" onClick={() => onStepVerse(-1)} title="Previous Verse [PgUp]">
          <ArrowUp size={20} strokeWidth={2.5} />
        </button>
        <button
          className={`ctl-big-btn ${state.visible ? 'is-hide-active' : 'is-hide-dim'}`}
          onClick={onHide}
          title="Hide Live Scripture [Esc]"
        >
          {t('ctl.hide')}
        </button>
        <button className="ctl-big-btn" onClick={() => onStepVerse(1)} title="Next Verse [PgDn]">
          <ArrowDown size={20} strokeWidth={2.5} />
        </button>
      </div>

      {/* Compact status footer */}
      <div className="row" style={{ justifyContent: 'space-between', fontSize: 10.5, paddingTop: 1 }}>
        <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {state.visible
            ? `Live: ${formatRefLabel(state.liveRef.book, state.liveRef.chapter, state.liveRef.verse, state.liveRef.endVerse, language)}${state.frozen ? ' (Frozen)' : ''}`
            : 'Hidden'}
        </span>
        <div className="row" style={{ gap: 3, flexShrink: 0 }}>
          {state.partCount > 1 && (
            <>
              <button className="ui-btn" style={{ height: 22, padding: '0 6px' }} onClick={() => onPart(-1)}>‹</button>
              <span className="muted">{state.partIndex + 1}/{state.partCount}</span>
              <button className="ui-btn" style={{ height: 22, padding: '0 6px' }} onClick={() => onPart(1)}>›</button>
            </>
          )}
          <button
            className={`ui-btn ${state.monitorMode === 'preview' ? 'warn' : ''}`}
            style={{ height: 22, padding: '0 7px', fontSize: 10.5 }}
            onClick={onToggleMonitorMode}
            title="Toggle Live/Preview [F7]"
          >
            <Eye size={11} /> {state.monitorMode === 'live' ? 'Live' : 'Prev'}
          </button>
          <button
            className={`ui-btn ${disp1WinEnabled ? 'ok' : ''}`}
            style={{ height: 22, width: 24, padding: 0 }}
            onClick={onToggleFullscreenOutput}
            title="Toggle Display 1 Fullscreen"
          >
            {disp1WinEnabled ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>
          <button
            className={`ui-btn ${state.voiceStatus.listening ? 'danger' : ''}`}
            style={{ height: 22, width: 24, padding: 0 }}
            onClick={onToggleVoice}
            title="Toggle Voice"
          >
            {state.voiceStatus.listening ? <Mic size={11} /> : <MicOff size={11} />}
          </button>
        </div>
      </div>
    </div>
  )
}
