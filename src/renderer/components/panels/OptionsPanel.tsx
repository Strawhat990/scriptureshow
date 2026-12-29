import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy, Eraser, FolderOpen, Maximize2, Minimize2, Monitor, Pause, Play, Plus, RefreshCw, Save, Trash2, Upload, X } from 'lucide-react'
import type {
  AppConfig,
  BackgroundMode,
  BibleMeta,
  BoxPlateStyle,
  DisplayAspectMode,
  DisplayCoverage,
  DisplaySource,
  HorizontalAlign,
  LiveState,
  MediaStatusEvent,
  ScreenInfo,
  SlidePayload,
  TextDecoration,
  TextStyle,
  ThemeConfig,
  TransitionEffect,
  VerseRef,
  VerticalAlign
} from '@shared/types'
import { argbToCss, DEFAULT_EFFECTS, DEFAULT_ENHANCE, normalizeArgbHex, SKIN_PRESETS } from '@shared/defaults'
import { ASPECT_MODE_OPTIONS, computeCanvasSize, fitRectInContainer, formatAspectLabel, OUTPUT_RESOLUTION_OPTIONS, resolveTargetDisplay, UI_SCALE_OPTIONS, type OutputResolutionMode } from '@shared/displayUtils'
import { formatMediaTime, normalizeVideoTrim, shouldLoopVideoTime } from '@shared/videoTrim'
import { ColorButton } from '../ColorPickerDialog'
import { DualRangeSlider } from '../DualRangeSlider'
import { SlideCanvas, textStyleCss } from '../SlideCanvas'
import { ConfirmModal, PromptModal } from '../PromptModal'
import { AutoPlayPanel } from './AutoPlayPanel'

export type OptionsTabId = 'themes' | 'configure' | 'preferences' | 'bibles' | 'autoplay'
export type ConfigureSubTabId = 'background' | 'layout' | 'text' | 'aspect' | 'copyright' | 'transitions' | 'display'

interface Props {
  tab: OptionsTabId
  onTabChange: (t: OptionsTabId) => void
  config: AppConfig
  themes: ThemeConfig[]
  bibles: BibleMeta[]
  screens: ScreenInfo[]
  profiles: string[]
  state: LiveState
  mediaStatus: MediaStatusEvent | null
  themesSaveState?: 'idle' | 'saving' | 'saved' | 'error'
  t: (k: string) => string
  onNotify: (msg: string) => void
  onResetLayout: () => void
  onRefreshScreens: () => Promise<ScreenInfo[]>
  onSaveConfig: (patch: Partial<AppConfig>) => void
  onSaveThemes: (themes: ThemeConfig[] | ((prev: ThemeConfig[]) => ThemeConfig[])) => void
  onBiblesChanged: (bibles: BibleMeta[]) => void
  onSetVerseList: (refs: VerseRef[]) => void
  onShow: (ref: VerseRef) => void
}

const TOP_TABS: Array<[OptionsTabId, string]> = [
  ['themes', 'Themes'],
  ['configure', 'Configure'],
  ['preferences', 'Preferences'],
  ['bibles', 'Bibles'],
  ['autoplay', 'AutoPlay']
]

const CONFIGURE_SUBTABS: Array<[ConfigureSubTabId, string]> = [
  ['background', 'Background'],
  ['layout', 'Layout'],
  ['text', 'Text'],
  ['aspect', 'Aspect'],
  ['copyright', 'Copyright'],
  ['transitions', 'Transitions'],
  ['display', 'Display']
]

const TRANSITIONS: TransitionEffect[] = [
  'None', 'Fade', 'SlideLeft', 'SlideRight', 'SlideUp', 'SlideDown',
  'Zoom', 'Stretch', 'FlipX', 'FlipY', 'Ripple', 'Blur', 'Wipe', 'Random'
]

const ENHANCE_LABELS: Array<['brightness' | 'contrast' | 'saturation' | 'gamma' | 'red' | 'green' | 'blue', string]> = [
  ['brightness', 'Brightness'],
  ['contrast', 'Contrast'],
  ['saturation', 'Saturation'],
  ['gamma', 'Gamma'],
  ['red', 'Red'],
  ['green', 'Green'],
  ['blue', 'Blue']
]

const EFFECT_LABELS: Array<['blur' | 'sketch' | 'vignette' | 'transparency', string]> = [
  ['blur', 'Blur'],
  ['sketch', 'Sketch'],
  ['vignette', 'Vignette'],
  ['transparency', 'Transparency']
]

const BOX_COORD_LABELS: Array<['left' | 'top' | 'width' | 'height', string]> = [
  ['left', 'Left'],
  ['top', 'Top'],
  ['width', 'Width'],
  ['height', 'Height']
]

function primaryFontName(family: string): string {
  return (family || '').split(',')[0].replace(/["']/g, '').trim()
}

function isDarkArgb(hex: string): boolean {
  const norm = normalizeArgbHex(hex) || '#FFFFFFFF'
  const r = parseInt(norm.slice(3, 5), 16)
  const g = parseInt(norm.slice(5, 7), 16)
  const b = parseInt(norm.slice(7, 9), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128
}

function shortNdiVersion(raw?: string | null): string {
  if (!raw) return 'NDI'
  const m = raw.match(/\b(\d+\.\d+(?:\.\d+)*)\s*$/)
  return m ? `NDI ${m[1]}` : raw
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  formatValue,
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  formatValue?: (v: number) => string
  onChange: (v: number) => void
}): React.JSX.Element {
  const display = formatValue ? formatValue(value) : `${value}${unit}`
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
      <span className="val-badge">{display}</span>
    </div>
  )
}

function TextStyleEditor({
  title,
  style,
  fonts,
  sampleText,
  onChange
}: {
  title: string
  style: TextStyle
  fonts: string[]
  sampleText?: string
  onChange: (next: TextStyle) => void
}): React.JSX.Element {
  const upd = (patch: Partial<TextStyle>) => onChange({ ...style, ...patch })
  const currentPrimary = primaryFontName(style.fontFamily)
  const inList = fonts.some((f) => f.toLowerCase() === currentPrimary.toLowerCase())
  const darkText = isDarkArgb(style.color)

  return (
    <div className="opt-card">
      <div className="opt-card-hdr"><b>{title}</b></div>
      {sampleText && (
        <div
          style={{
            background: darkText
              ? 'linear-gradient(45deg,#e2e8f0 25%,#f8fafc 25%,#f8fafc 50%,#e2e8f0 50%,#e2e8f0 75%,#f8fafc 75%)'
              : '#0f172a',
            backgroundSize: darkText ? '14px 14px' : undefined,
            border: '1px solid var(--border-col)',
            borderRadius: 4,
            padding: '6px 10px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minHeight: 36,
            display: 'flex',
            alignItems: 'center',
            justifyContent: style.alignH === 'Left' ? 'flex-start' : style.alignH === 'Right' ? 'flex-end' : 'center'
          }}
        >
          <span style={{ ...textStyleCss(style, 0.35), fontSize: Math.max(12, Math.min(24, Math.round(style.maxSize * 0.3))), whiteSpace: 'nowrap' }}>
            {sampleText}
          </span>
        </div>
      )}
      <div className="field-grid">
        <label>Font Family</label>
        <div className="col" style={{ gap: 3 }}>
          <select
            value={inList ? fonts.find((f) => f.toLowerCase() === currentPrimary.toLowerCase())! : '__custom__'}
            onChange={(e) => {
              if (e.target.value !== '__custom__') {
                upd({ fontFamily: `${e.target.value}, "Noto Sans Tamil", sans-serif` })
              }
            }}
          >
            {fonts.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
            ))}
            {!inList && <option value="__custom__">Custom ({currentPrimary || 'none'})</option>}
          </select>
          <input
            type="text"
            value={style.fontFamily}
            onChange={(e) => upd({ fontFamily: e.target.value })}
            placeholder='e.g. "Noto Sans Tamil", Segoe UI, sans-serif'
          />
        </div>
        <label>Weight / Style</label>
        <div className="row">
          <select className="grow" value={style.fontWeight} onChange={(e) => upd({ fontWeight: e.target.value })}>
            {['Normal', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black'].map((w) => <option key={w}>{w}</option>)}
          </select>
          <select className="grow" value={style.fontStyle} onChange={(e) => upd({ fontStyle: e.target.value })}>
            {['Normal', 'Italic', 'Oblique'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <label>Decor / Stretch</label>
        <div className="row">
          <select className="grow" value={style.decoration} onChange={(e) => upd({ decoration: e.target.value as TextDecoration })}>
            {['None', 'Underline', 'LineThrough', 'Overline'].map((d) => <option key={d}>{d}</option>)}
          </select>
          <select className="grow" value={style.fontStretch} onChange={(e) => upd({ fontStretch: e.target.value })}>
            {['Condensed', 'Normal', 'Expanded'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <label>Align H / V</label>
        <div className="row">
          <select className="grow" value={style.alignH} onChange={(e) => upd({ alignH: e.target.value as HorizontalAlign })}>
            {['Left', 'Center', 'Right', 'Justify'].map((a) => <option key={a}>{a}</option>)}
          </select>
          <select className="grow" value={style.alignV} onChange={(e) => upd({ alignV: e.target.value as VerticalAlign })}>
            {['Top', 'Middle', 'Bottom'].map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <label>Text Color</label>
        <ColorButton value={style.color} onChange={(color) => upd({ color })} label={`${title} Color`} showHex />
      </div>

      <SliderRow label="Max Size" value={style.maxSize} min={24} max={220} unit=" px" onChange={(maxSize) => upd({ maxSize })} />
      <div className="row" style={{ gap: 6 }}>
        <div className="grow">
          <SliderRow label="Outline" value={style.outlineThick} min={0} max={8} step={0.2} unit=" px" onChange={(outlineThick) => upd({ outlineThick })} />
        </div>
        <ColorButton value={style.outlineColor} onChange={(outlineColor) => upd({ outlineColor })} label={`${title} Outline Color`} />
      </div>
      <div className="row" style={{ gap: 6 }}>
        <div className="grow">
          <SliderRow label="Shadow Depth" value={style.shadowDepth} min={0} max={16} step={0.5} unit=" px" onChange={(shadowDepth) => upd({ shadowDepth })} />
        </div>
        <ColorButton value={style.shadowColor} onChange={(shadowColor) => upd({ shadowColor })} label={`${title} Shadow Color`} />
      </div>
      <SliderRow label="Shadow Angle" value={style.shadowAngle} min={0} max={360} step={5} unit="°" onChange={(shadowAngle) => upd({ shadowAngle })} />
      <div className="row" style={{ gap: 6 }}>
        <div className="grow">
          <SliderRow label="Glow Radius" value={style.glowRadius} min={0} max={30} unit=" px" onChange={(glowRadius) => upd({ glowRadius })} />
        </div>
        <ColorButton value={style.glowColor} onChange={(glowColor) => upd({ glowColor })} label={`${title} Glow Color`} />
      </div>
    </div>
  )
}

function PlateStyleEditor({
  title,
  plate,
  onChange
}: {
  title: string
  plate?: BoxPlateStyle
  onChange: (next?: BoxPlateStyle) => void
}): React.JSX.Element {
  const enabled = Boolean(plate)
  const p: BoxPlateStyle = plate ?? {
    background: 'rgba(15, 23, 42, 0.78)',
    borderThick: 0,
    borderColor: '#FFFFFFFF',
    borderRadius: 20,
    paddingX: 24,
    paddingY: 10
  }
  const upd = (patch: Partial<BoxPlateStyle>) => onChange({ ...p, ...patch })
  return (
    <div className="opt-card">
      <div className="opt-card-hdr">
        <b>{title}</b>
        <label className="chk-label" style={{ fontSize: 10.5 }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onChange(e.target.checked ? p : undefined)}
          /> Enable Plate
        </label>
      </div>
      {enabled && (
        <>
          <div className="field-grid">
            <label>Fill (CSS)</label>
            <input type="text" value={p.background} onChange={(e) => upd({ background: e.target.value })} placeholder="rgba(...) or linear-gradient(...)" />
            <label>Pad X / Y</label>
            <div className="row" style={{ gap: 6 }}>
              <input type="number" min={0} max={120} value={p.paddingX} onChange={(e) => upd({ paddingX: Number(e.target.value) })} style={{ width: 58 }} />
              <span className="muted">×</span>
              <input type="number" min={0} max={80} value={p.paddingY} onChange={(e) => upd({ paddingY: Number(e.target.value) })} style={{ width: 58 }} />
              <span className="muted">px</span>
            </div>
          </div>
          <SliderRow label="Radius" value={p.borderRadius} min={0} max={80} unit=" px" onChange={(borderRadius) => upd({ borderRadius })} />
          <div className="row" style={{ gap: 6 }}>
            <div className="grow">
              <SliderRow label="Border" value={p.borderThick} min={0} max={12} unit=" px" onChange={(borderThick) => upd({ borderThick })} />
            </div>
            <ColorButton value={p.borderColor} onChange={(borderColor) => upd({ borderColor })} label={`${title} Border Color`} />
          </div>
        </>
      )}
    </div>
  )
}

export function OptionsPanel({
  tab,
  onTabChange,
  config,
  themes,
  bibles,
  screens,
  profiles,
  state,
  mediaStatus,
  themesSaveState = 'idle',
  t,
  onNotify,
  onResetLayout,
  onRefreshScreens,
  onSaveConfig,
  onSaveThemes,
  onBiblesChanged,
  onSetVerseList,
  onShow
}: Props): React.JSX.Element {
  const [subTab, setSubTab] = useState<ConfigureSubTabId>('background')
  const [themeFilter, setThemeFilter] = useState('')
  const [selectedDispIdx, setSelectedDispIdx] = useState<0 | 1 | 2 | 3>(0)
  const [layoutDispId, setLayoutDispId] = useState<1 | 2 | 3 | 4>(1)
  const [bibleFilterMode, setBibleFilterMode] = useState<'all' | 'bundled' | 'imported'>('all')
  const [bibleLang, setBibleLang] = useState('All')
  const [cssModalOpen, setCssModalOpen] = useState(false)
  const [fonts, setFonts] = useState<string[]>([
    'Noto Sans Tamil', 'Noto Serif Tamil', 'Segoe UI', 'Trebuchet MS', 'Georgia', 'Century Gothic', 'Arial'
  ])
  const [dragOverMedia, setDragOverMedia] = useState(false)
  const [mediaBusy, setMediaBusy] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [ndiFrame, setNdiFrame] = useState<string | null>(null)
  const previewVideoRef = useRef<HTMLVideoElement | null>(null)
  const [vidDuration, setVidDuration] = useState(0)
  const [vidDraftTrim, setVidDraftTrim] = useState<{ start: number; end: number } | null>(null)
  const [vidDragging, setVidDragging] = useState(false)
  const [promptState, setPromptState] = useState<{
    title: string
    fields: Array<{ key: string; label: string; defaultValue: string }>
    onSubmit: (vals: Record<string, string>) => void
  } | null>(null)
  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    onConfirm: () => void
  } | null>(null)
  const scrollBodyRef = useRef<HTMLDivElement | null>(null)

  // Always reset Options scroll position when switching tab or Configure sub-tab!
  useEffect(() => {
    if (scrollBodyRef.current) scrollBodyRef.current.scrollTop = 0
  }, [tab, subTab])

  useEffect(() => {
    void window.scriptureShow.listFonts().then((list) => {
      if (Array.isArray(list) && list.length) setFonts(list)
    }).catch(() => {})
    const offNdi = window.scriptureShow.onNdiFrame((msg) => {
      const m = msg as { id?: string; jpegBase64?: string }
      if (m.id === 'bg' && m.jpegBase64) setNdiFrame(`data:image/jpeg;base64,${m.jpegBase64}`)
    })
    return () => offNdi()
  }, [])

  const activeTheme = themes.find((th) => th.id === config.activeThemeId) || themes[0]

  // Reset local preview video duration & drag draft when switching theme or video asset
  useEffect(() => {
    setVidDuration(activeTheme.bgVidDuration || 0)
    setVidDraftTrim(null)
    setVidDragging(false)
  }, [activeTheme.id, activeTheme.bgVidUrl])

  const updateTheme = (patch: Partial<ThemeConfig>) => {
    const targetId = activeTheme.id
    onSaveThemes((prev) => prev.map((th) => (th.id === targetId ? { ...th, ...patch } : th)))
  }

  const updateDisplay = (idx: number, patch: Partial<AppConfig['displays'][number]>) => {
    const next = config.displays.map((d, i) => (i === idx ? { ...d, ...patch } : d)) as AppConfig['displays']
    onSaveConfig({ displays: next })
  }

  const ingestMediaPath = async (rawPath: string) => {
    setMediaError(null)
    setMediaBusy(true)
    try {
      const asset = await window.scriptureShow.registerMedia(rawPath)
      if (asset.kind === 'image') {
        updateTheme({ background: 'Picture', bgPicPath: asset.storedPath, bgPicUrl: asset.url })
      } else {
        setVidDuration(0)
        setVidDraftTrim(null)
        updateTheme({
          background: 'Video',
          bgVidPath: asset.storedPath,
          bgVidUrl: asset.url,
          bgVidPosterUrl: asset.thumbUrl,
          bgVidStart: 0,
          bgVidEnd: undefined,
          bgVidPaused: false,
          bgVidDuration: undefined
        })
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err))
    } finally {
      setMediaBusy(false)
    }
  }

  const handleMediaDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOverMedia(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    const p = window.scriptureShow.getPathForFile(file)
    if (!p) {
      setMediaError('Could not read dropped file path — use Browse button instead.')
      return
    }
    void ingestMediaPath(p)
  }

  const cycleArrange = () => {
    const order: AppConfig['thumbArrange'][] = ['grid', 'horizontal', 'vertical']
    const next = order[(order.indexOf(config.thumbArrange) + 1) % order.length]
    onSaveConfig({ thumbArrange: next })
  }

  const filteredThemes = themes.filter((th) =>
    !themeFilter.trim() || th.name.toLowerCase().includes(themeFilter.trim().toLowerCase())
  )

  const layoutDispCfg = config.displays[layoutDispId - 1]
  const { display: layoutTargetScreen } = resolveTargetDisplay(layoutDispCfg, screens)
  const layoutCanvas = computeCanvasSize(layoutDispCfg.aspectMode, layoutTargetScreen?.bounds, layoutDispCfg.coverage, {
    isLowerThirdTheme: Boolean(activeTheme.isLowerThird),
    customSize: { width: layoutDispCfg.width, height: layoutDispCfg.height },
    targetPhysicalSize: layoutTargetScreen?.physicalSize,
    outputResolution: layoutDispCfg.outputResolution
  })
  const layoutAspectLabel = formatAspectLabel(layoutCanvas.width, layoutCanvas.height)
  const layoutFit = fitRectInContainer(330, 220, layoutCanvas.width, layoutCanvas.height)
  const layoutSlide: SlidePayload = {
    ...(state.previewSlide || state.displaySlides[layoutDispId]),
    displayId: layoutDispId,
    theme: activeTheme,
    visible: true,
    frozen: false,
    blankOnly: false,
    transitionEffect: 'None',
    transitionDuration: 0,
    canvasWidth: layoutCanvas.width,
    canvasHeight: layoutCanvas.height
  }

  return (
    <div className="col" style={{ height: '100%', gap: 0 }}>
      {/* Single-row BibleShow top tabs (no vertical scrollbar stub!) */}
      <div className="tab-strip">
        {TOP_TABS.map(([id, label]) => (
          <button
            key={id}
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => onTabChange(id)}
          >
            {id === 'configure' ? 'Configure' : id === 'autoplay' ? 'AutoPlay' : (t(`opt.${id}`) === `opt.${id}` ? label : t(`opt.${id}`))}
          </button>
        ))}
      </div>

      {/* Configure sub-tab strip */}
      {tab === 'configure' && (
        <div className="subtab-strip">
          {CONFIGURE_SUBTABS.map(([id, label]) => (
            <button
              key={id}
              className={`subtab-btn ${subTab === id ? 'active' : ''}`}
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div
        ref={scrollBodyRef}
        className="grow col"
        style={{
          overflowY: tab === 'themes' || tab === 'bibles' ? 'hidden' : 'auto',
          overflowX: 'hidden',
          gap: 6,
          padding: '6px 3px 3px',
          minHeight: 0
        }}
      >
        {/* 1. THEMES — exact photo layout with crisp contrast & balanced action bar */}
        {tab === 'themes' && (
          <>
            <div className="row" style={{ gap: 5 }}>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Theme:</span>
              <select
                className="grow"
                value={activeTheme.id}
                onChange={(e) => onSaveConfig({ activeThemeId: e.target.value })}
                style={{ minWidth: 80 }}
              >
                {themes.map((th) => <option key={th.id} value={th.id}>{th.name}</option>)}
              </select>
              <span style={{ fontSize: 11, fontWeight: 600 }}>Filter:</span>
              <input
                type="text"
                value={themeFilter}
                onChange={(e) => setThemeFilter(e.target.value)}
                style={{ width: 82 }}
                placeholder="Search…"
              />
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                title="Clear filter"
                onClick={() => setThemeFilter('')}
              >
                <Eraser size={11} />
              </button>
            </div>

            <div className="row wrap" style={{ gap: 3 }}>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                onClick={() => {
                  const id = `thm_${Date.now()}`
                  const copy = { ...structuredClone(activeTheme), id, name: `${activeTheme.name} Copy` }
                  onSaveThemes((prev) => [...prev, copy])
                  onSaveConfig({ activeThemeId: id })
                }}
              >
                <Save size={11} /> Save as
              </button>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                onClick={() => {
                  const id = `thm_${Date.now()}`
                  const fresh: ThemeConfig = {
                    ...structuredClone(activeTheme),
                    id,
                    name: `Theme ${themes.length + 1}`,
                    background: 'Color',
                    bgColor: '#FF1B3A6B',
                    bgPicPath: '',
                    bgPicUrl: '',
                    bgVidPath: '',
                    bgVidUrl: '',
                    bgVidPosterUrl: '',
                    isLowerThird: false,
                    refBoxStyle: undefined,
                    verseBoxStyle: undefined
                  }
                  onSaveThemes((prev) => [...prev, fresh])
                  onSaveConfig({ activeThemeId: id })
                }}
              >
                New
              </button>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px', fontStyle: 'italic' }}
                onClick={() => onTabChange('configure')}
              >
                Configure
              </button>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                onClick={() => setPromptState({
                  title: 'Rename Theme',
                  fields: [{ key: 'name', label: 'Theme Name', defaultValue: activeTheme.name }],
                  onSubmit: (v) => {
                    if (v.name?.trim()) updateTheme({ name: v.name.trim() })
                    setPromptState(null)
                  }
                })}
              >
                Rename
              </button>
              <button
                className="ui-btn danger-text"
                style={{ padding: '3px 6px' }}
                title="Delete theme"
                onClick={() => {
                  if (themes.length <= 1) return
                  setConfirmState({
                    title: 'Delete Theme',
                    message: `Delete theme "${activeTheme.name}"? Displays using it will revert to the global active theme.`,
                    onConfirm: () => {
                      const targetId = activeTheme.id
                      let fallbackId = themes[0]?.id || ''
                      onSaveThemes((prev) => {
                        const rest = prev.filter((th) => th.id !== targetId)
                        if (rest[0]) fallbackId = rest[0].id
                        return rest
                      })
                      if (fallbackId) onSaveConfig({ activeThemeId: fallbackId })
                      setConfirmState(null)
                    }
                  })
                }}
              >
                Delete
              </button>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                onClick={async () => {
                  try {
                    const res = await window.scriptureShow.importThmDialog() as { themes: ThemeConfig[]; theme: ThemeConfig } | null
                    if (res) { onSaveConfig({ activeThemeId: res.theme.id }) }
                  } catch (err) {
                    onNotify(`Theme import failed: ${err instanceof Error ? err.message : String(err)}`)
                  }
                }}
              >
                Import
              </button>
              <button
                className="ui-btn"
                style={{ padding: '3px 6px' }}
                onClick={() => window.scriptureShow.exportThmDialog(activeTheme).catch((err) => onNotify(String(err)))}
              >
                Export
              </button>
              {themesSaveState !== 'idle' && (
                <span
                  data-role="theme-save-badge"
                  className={`chip ${themesSaveState === 'saved' ? 'ok' : themesSaveState === 'error' ? 'live' : 'info'}`}
                  style={{ marginLeft: 'auto', fontSize: 9.5, padding: '1px 6px' }}
                >
                  {themesSaveState === 'saving' ? 'Saving…' : themesSaveState === 'saved' ? 'Saved' : 'Save failed'}
                </span>
              )}
            </div>

            <div className="white-box grow" style={{ padding: 5, minHeight: 110 }}>
              <div
                style={
                  config.thumbArrange === 'horizontal'
                    ? { display: 'flex', overflowX: 'auto', gap: 6, paddingBottom: 4 }
                    : config.thumbArrange === 'vertical'
                      ? { display: 'flex', flexDirection: 'column', gap: 5 }
                      : { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(114, config.thumbSize + 18)}px, 1fr))`, gap: 6 }
                }
              >
                {filteredThemes.map((th) => {
                  const selected = th.id === activeTheme.id
                  const isTransKey = th.background === 'Color' && (th.bgColor || '').toUpperCase().startsWith('#00') && !th.verseBoxStyle
                  const bgCss =
                    th.background === 'Color'
                      ? argbToCss(th.bgColor)
                      : th.background === 'Animation'
                        ? `linear-gradient(125deg, ${argbToCss(th.bgAniColor1)}, ${argbToCss(th.bgAniColor2)}, ${argbToCss(th.bgAniColor3)}, ${argbToCss(th.bgAniColor4)})`
                        : '#0f172a'
                  return (
                    <div
                      key={th.id}
                      onClick={() => onSaveConfig({ activeThemeId: th.id })}
                      onDoubleClick={() => {
                        onSaveConfig({ activeThemeId: th.id })
                        onTabChange('configure')
                      }}
                      title={th.name}
                      style={{
                        cursor: 'pointer',
                        borderRadius: 3,
                        overflow: 'hidden',
                        flexShrink: 0,
                        width: config.thumbArrange === 'horizontal' ? Math.max(106, config.thumbSize + 12) : undefined,
                        border: selected ? '1px solid #1d6fe0' : '1px solid #a8bfd8',
                        background: selected ? '#3399ff' : 'transparent',
                        boxShadow: selected ? '0 0 0 1px rgba(51,153,255,0.45)' : 'none'
                      }}
                    >
                      <div
                        style={{
                          position: 'relative',
                          height: Math.max(50, Math.round(config.thumbSize * 0.58)),
                          backgroundImage: 'linear-gradient(45deg,#cbd5e1 25%,transparent 25%),linear-gradient(-45deg,#cbd5e1 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#cbd5e1 75%),linear-gradient(-45deg,transparent 75%,#cbd5e1 75%)',
                          backgroundSize: '8px 8px',
                          backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0',
                          overflow: 'hidden'
                        }}
                      >
                        <div style={{ position: 'absolute', inset: 0, background: bgCss }}>
                          {th.background === 'Picture' && th.bgPicUrl && (
                            <img src={th.bgPicUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          )}
                          {th.background === 'Video' && th.bgVidPosterUrl && (
                            <img src={th.bgVidPosterUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          )}
                        </div>
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: th.isLowerThird ? 'flex-end' : 'center',
                            padding: 3,
                            gap: 2
                          }}
                        >
                          {th.refBoxStyle && (
                            <div style={{ width: '54%', height: 5, borderRadius: 3, background: th.refBoxStyle.background }} />
                          )}
                          <div
                            style={{
                              width: th.verseBoxStyle ? '92%' : '96%',
                              borderRadius: th.verseBoxStyle ? 3 : isTransKey ? 3 : undefined,
                              background: th.verseBoxStyle?.background || (isTransKey ? 'rgba(15,23,42,0.72)' : undefined),
                              color: argbToCss(th.verseStyle.color),
                              fontFamily: th.verseStyle.fontFamily,
                              fontWeight: 700,
                              fontSize: th.isLowerThird ? 6.5 : 7.2,
                              lineHeight: 1.2,
                              overflow: 'hidden',
                              textAlign: 'center',
                              padding: th.verseBoxStyle || isTransKey ? '2px 4px' : '0 2px',
                              textShadow: '0 1px 2px rgba(0,0,0,0.9)',
                              display: '-webkit-box',
                              WebkitLineClamp: th.isLowerThird ? 2 : 3,
                              WebkitBoxOrient: 'vertical'
                            }}
                          >
                            {th.background === 'NDI'
                              ? 'NDI Key / Fill'
                              : th.background === 'Video'
                                ? '▶ In the beginning God created...'
                                : 'In the beginning God created the heaven and the earth.'}
                          </div>
                        </div>
                      </div>
                      <div
                        style={{
                          fontSize: 9.5,
                          padding: '2px 4px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          color: selected ? '#ffffff' : 'var(--text-main)',
                          fontWeight: selected ? 700 : 500,
                          background: selected ? '#3399ff' : 'transparent'
                        }}
                      >
                        {th.name}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'space-between', paddingTop: 1 }}>
              <button className="ui-btn" onClick={cycleArrange} title={`Arrange: ${config.thumbArrange}`}>
                Arrange: {config.thumbArrange[0].toUpperCase() + config.thumbArrange.slice(1)}
              </button>
              <div className="row" style={{ gap: 6 }}>
                <span className="muted">Size</span>
                <input
                  type="range"
                  min={76}
                  max={148}
                  value={config.thumbSize}
                  onChange={(e) => onSaveConfig({ thumbSize: Number(e.target.value) })}
                  style={{ width: 96 }}
                  title="Thumbnail Size"
                />
              </div>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-main)', padding: '0 2px' }}>
              Current Theme: <b>{activeTheme.name}</b>
            </div>
          </>
        )}

        {/* 2. CONFIGURE → BACKGROUND */}
        {tab === 'configure' && subTab === 'background' && (
          <>
            <div className="seg-group">
              {(['Color', 'Picture', 'Video', 'Animation', 'NDI'] as BackgroundMode[]).map((m) => (
                <button
                  key={m}
                  className={`seg-btn ${activeTheme.background === m ? 'active' : ''}`}
                  onClick={() => updateTheme({ background: m })}
                >
                  {m}
                </button>
              ))}
            </div>

            {activeTheme.background === 'Color' && (
              <div className="opt-card">
                <div className="field-grid">
                  <label>Color & Alpha</label>
                  <ColorButton value={activeTheme.bgColor} onChange={(bgColor) => updateTheme({ bgColor })} label="Background Color" showHex />
                </div>
              </div>
            )}

            {(activeTheme.background === 'Picture' || activeTheme.background === 'Video') && (
              <div className="opt-card">
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragOverMedia(true) }}
                  onDragLeave={() => setDragOverMedia(false)}
                  onDrop={handleMediaDrop}
                  style={{
                    border: `2px dashed ${dragOverMedia ? '#2563eb' : 'var(--border-col)'}`,
                    background: dragOverMedia ? 'rgba(51,153,255,0.16)' : 'var(--bg-input)',
                    borderRadius: 5,
                    padding: '6px 8px',
                    textAlign: 'center',
                    fontSize: 10.5
                  }}
                >
                  <Upload size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  Drop {activeTheme.background === 'Picture' ? 'image (PNG/JPG/WEBP/SVG)' : 'video (MP4/WebM/MOV/WMV/MKV)'} here
                </div>
                <div className="row">
                  <input
                    type="text"
                    className="grow"
                    readOnly
                    value={activeTheme.background === 'Picture' ? activeTheme.bgPicPath : activeTheme.bgVidPath}
                    placeholder={activeTheme.background === 'Picture' ? 'No image selected…' : 'No video selected…'}
                  />
                  <button
                    className="ui-btn primary"
                    disabled={mediaBusy}
                    onClick={async () => {
                      const p = await window.scriptureShow.browseMediaDialog(activeTheme.background === 'Picture' ? 'image' : 'video')
                      if (p) await ingestMediaPath(p)
                    }}
                  >
                    <FolderOpen size={11} /> Browse
                  </button>
                  <button
                    className="ui-btn"
                    title="Clear media"
                    onClick={() => {
                      if (activeTheme.background === 'Picture') {
                        updateTheme({ bgPicPath: '', bgPicUrl: '' })
                      } else {
                        setVidDuration(0)
                        setVidDraftTrim(null)
                        updateTheme({
                          bgVidPath: '',
                          bgVidUrl: '',
                          bgVidPosterUrl: '',
                          bgVidStart: 0,
                          bgVidEnd: undefined,
                          bgVidPaused: false,
                          bgVidDuration: undefined
                        })
                      }
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <span className="muted">Stored locally with SHA-1 deduplication</span>
                  <button
                    className="ui-btn"
                    style={{ padding: '2px 7px', fontSize: 10 }}
                    onClick={async () => {
                      const res = await window.scriptureShow.cleanupUnusedMedia()
                      onNotify(`Cleaned ${res.removed} unused media file(s) (${Math.round(res.freedBytes / 1024)} KB freed).`)
                    }}
                  >
                    Clean unused
                  </button>
                </div>
                {(mediaBusy || (mediaStatus && mediaStatus.stage === 'transcoding')) && (
                  <div style={{ fontSize: 10.5, color: '#b45309', padding: '3px 6px', background: 'rgba(217,119,6,0.14)', borderRadius: 3 }}>
                    {mediaStatus?.message || 'Processing media…'}
                  </div>
                )}
                {mediaError && (
                  <div style={{ fontSize: 10.5, color: '#b91c1c', padding: '3px 6px', background: 'rgba(185,28,28,0.12)', borderRadius: 3 }}>
                    {mediaError}
                  </div>
                )}
                {activeTheme.background === 'Picture' && activeTheme.bgPicUrl && (
                  <img src={activeTheme.bgPicUrl} alt="" style={{ width: '100%', height: 92, flexShrink: 0, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--border-col)' }} />
                )}
                {activeTheme.background === 'Video' && (() => {
                  const totalDur = vidDuration > 0 ? vidDuration : (activeTheme.bgVidDuration || 0)
                  const activeTrim = normalizeVideoTrim(
                    vidDraftTrim ? vidDraftTrim.start : activeTheme.bgVidStart,
                    vidDraftTrim ? vidDraftTrim.end : activeTheme.bgVidEnd,
                    totalDur
                  )
                  const isPaused = Boolean(activeTheme.bgVidPaused)
                  const seekPreview = (t: number) => {
                    const v = previewVideoRef.current
                    if (!v || !Number.isFinite(t)) return
                    try { v.currentTime = Math.max(0, Math.min(totalDur || v.duration || t, t)) } catch {}
                  }
                  const hasCustomTrim =
                    totalDur > 0 && (activeTrim.start > 0.05 || activeTrim.end < totalDur - 0.05)

                  return (
                    <>
                      {activeTheme.bgVidUrl && (
                        <>
                          <video
                            key={activeTheme.bgVidUrl}
                            ref={previewVideoRef}
                            src={activeTheme.bgVidUrl}
                            autoPlay={!isPaused}
                            muted
                            playsInline
                            onLoadedMetadata={(e) => {
                              const el = e.currentTarget
                              const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
                              setVidDuration(dur)
                              el.playbackRate = Math.max(0.25, Math.min(4, activeTheme.bgVidSpeed || 1))
                              const norm = normalizeVideoTrim(activeTheme.bgVidStart, activeTheme.bgVidEnd, dur)
                              try { el.currentTime = norm.start } catch {}
                              if (isPaused) {
                                el.pause()
                              } else {
                                void el.play().catch(() => {})
                              }
                              if (dur > 0 && Math.abs((activeTheme.bgVidDuration || 0) - dur) > 0.25) {
                                updateTheme({ bgVidDuration: Number(dur.toFixed(2)) })
                              }
                            }}
                            onTimeUpdate={(e) => {
                              if (vidDragging) return
                              const el = e.currentTarget
                              const dur = el.duration || totalDur
                              if (!dur || dur <= 0 || el.paused || el.seeking) return
                              const norm = normalizeVideoTrim(
                                vidDraftTrim ? vidDraftTrim.start : activeTheme.bgVidStart,
                                vidDraftTrim ? vidDraftTrim.end : activeTheme.bgVidEnd,
                                dur
                              )
                              if (shouldLoopVideoTime(el.currentTime, norm.start, norm.end, dur)) {
                                try { el.currentTime = norm.start } catch {}
                              }
                            }}
                            onEnded={(e) => {
                              if (vidDragging || isPaused) return
                              const el = e.currentTarget
                              const norm = normalizeVideoTrim(activeTheme.bgVidStart, activeTheme.bgVidEnd, el.duration || totalDur)
                              try { el.currentTime = norm.start } catch {}
                              void el.play().catch(() => {})
                            }}
                            style={{ width: '100%', height: 84, flexShrink: 0, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--border-col)' }}
                          />

                          {/* Dual-handle non-destructive timeframe selector */}
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                              padding: '5px 7px',
                              borderRadius: 4,
                              border: '1px solid var(--border-col)',
                              background: 'rgba(255,255,255,0.48)'
                            }}
                          >
                            <div className="row" style={{ justifyContent: 'space-between', fontSize: 10.5 }}>
                              <span data-role="video-trim-readout" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                Start: {formatMediaTime(activeTrim.start)} | End: {formatMediaTime(activeTrim.end)} | Clip: {formatMediaTime(activeTrim.clipDuration)}
                              </span>
                              <span className="muted" style={{ fontSize: 10 }}>
                                Total: {formatMediaTime(totalDur)}
                              </span>
                            </div>
                            <DualRangeSlider
                              min={0}
                              max={Math.max(1, totalDur || 1)}
                              start={activeTrim.start}
                              end={totalDur > 0 ? activeTrim.end : 1}
                              disabled={totalDur <= 0}
                              onDragStateChange={(dragging) => {
                                setVidDragging(dragging)
                                const v = previewVideoRef.current
                                if (!v) return
                                if (dragging) {
                                  v.pause()
                                } else if (!activeTheme.bgVidPaused) {
                                  const norm = normalizeVideoTrim(
                                    vidDraftTrim ? vidDraftTrim.start : activeTheme.bgVidStart,
                                    vidDraftTrim ? vidDraftTrim.end : activeTheme.bgVidEnd,
                                    v.duration || totalDur
                                  )
                                  if (v.currentTime >= norm.end - 0.04 || v.currentTime < norm.start) {
                                    try { v.currentTime = norm.start } catch {}
                                  }
                                  void v.play().catch(() => {})
                                }
                              }}
                              onChange={(s, e) => setVidDraftTrim({ start: s, end: e })}
                              onSeek={seekPreview}
                              onCommit={(s, e) => {
                                setVidDraftTrim(null)
                                updateTheme({
                                  bgVidStart: s,
                                  bgVidEnd: e,
                                  bgVidDuration: totalDur > 0 ? Number(totalDur.toFixed(2)) : activeTheme.bgVidDuration
                                })
                              }}
                            />
                            <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                              <button
                                type="button"
                                data-role="video-play-pause"
                                className={`ui-btn ${isPaused ? 'ok' : 'primary'}`}
                                style={{ padding: '2px 10px', fontWeight: 600 }}
                                onClick={() => {
                                  const nextPaused = !isPaused
                                  updateTheme({ bgVidPaused: nextPaused })
                                  const v = previewVideoRef.current
                                  if (v) {
                                    if (nextPaused) {
                                      v.pause()
                                    } else {
                                      const dur = v.duration || totalDur
                                      const norm = normalizeVideoTrim(activeTheme.bgVidStart, activeTheme.bgVidEnd, dur)
                                      if (v.currentTime >= norm.end - 0.04 || v.currentTime < norm.start) {
                                        try { v.currentTime = norm.start } catch {}
                                      }
                                      void v.play().catch(() => {})
                                    }
                                  }
                                }}
                              >
                                {isPaused ? <><Play size={11} /> Play</> : <><Pause size={11} /> Pause</>}
                              </button>
                              <button
                                type="button"
                                className="ui-btn"
                                disabled={!hasCustomTrim}
                                style={{ padding: '2px 8px', fontSize: 10.5 }}
                                onClick={() => {
                                  setVidDraftTrim(null)
                                  updateTheme({ bgVidStart: 0, bgVidEnd: undefined })
                                  seekPreview(0)
                                }}
                              >
                                Reset Full
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                      <SliderRow label="Playback Speed" value={activeTheme.bgVidSpeed} min={0.25} max={3} step={0.05} unit="×" onChange={(bgVidSpeed) => {
                        updateTheme({ bgVidSpeed })
                        if (previewVideoRef.current) previewVideoRef.current.playbackRate = Math.max(0.25, Math.min(4, bgVidSpeed))
                      }} />
                    </>
                  )
                })()}
              </div>
            )}

            {activeTheme.background === 'Animation' && (
              <div className="opt-card">
                <div className="field-grid">
                  <label>Gradient Colors</label>
                  <div className="row" style={{ gap: 8 }}>
                    {([['bgAniColor1', '1'], ['bgAniColor2', '2'], ['bgAniColor3', '3'], ['bgAniColor4', '4']] as const).map(([key, num]) => (
                      <div key={key} className="row" style={{ gap: 3 }}>
                        <span className="muted">{num}</span>
                        <ColorButton value={activeTheme[key]} onChange={(val) => updateTheme({ [key]: val })} label={`Gradient Color ${num}`} />
                      </div>
                    ))}
                  </div>
                </div>
                <SliderRow label="Speed" value={activeTheme.bgAniSpeed} min={0} max={25} onChange={(bgAniSpeed) => updateTheme({ bgAniSpeed })} />
              </div>
            )}

            {activeTheme.background === 'NDI' && (
              <div className="opt-card">
                <div className="row">
                  <select className="grow" value={activeTheme.bgNdiSource} onChange={(e) => {
                    updateTheme({ bgNdiSource: e.target.value })
                    if (e.target.value) void window.scriptureShow.ndiConnectReceiver('bg', e.target.value, 'highest', false)
                    else void window.scriptureShow.ndiDisconnectReceiver('bg')
                  }}>
                    <option value="">-- Select NDI Source --</option>
                    {state.ndiStatus.sources.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button className="ui-btn" onClick={() => window.scriptureShow.ndiRefreshSources()} title="Refresh NDI Sources"><RefreshCw size={11} /></button>
                </div>
              </div>
            )}

            <div className="opt-card">
              <div className="opt-card-hdr"><b>Border</b></div>
              <SliderRow label="Thickness" value={activeTheme.bgBorderThick} min={0} max={30} unit=" px" onChange={(bgBorderThick) => updateTheme({ bgBorderThick })} />
              <SliderRow label="Radius" value={activeTheme.bgBorderRadius} min={0} max={80} unit=" px" onChange={(bgBorderRadius) => updateTheme({ bgBorderRadius })} />
              <div className="field-grid">
                <label>Border Color</label>
                <ColorButton value={activeTheme.bgBorderColor} onChange={(bgBorderColor) => updateTheme({ bgBorderColor })} label="Border Color" showHex />
              </div>
            </div>

            <div className="opt-card">
              <div className="opt-card-hdr">
                <b>Enhance</b>
                <button className="ui-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} onClick={() => updateTheme({ enhance: { ...DEFAULT_ENHANCE } })}>Reset</button>
              </div>
              {ENHANCE_LABELS.map(([k, lbl]) => (
                <SliderRow
                  key={k}
                  label={lbl}
                  value={activeTheme.enhance[k]}
                  min={-100}
                  max={100}
                  onChange={(v) => updateTheme({ enhance: { ...activeTheme.enhance, [k]: v } })}
                />
              ))}
            </div>

            <div className="opt-card">
              <div className="opt-card-hdr">
                <b>Effects</b>
                <button className="ui-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} onClick={() => updateTheme({ effects: { ...DEFAULT_EFFECTS } })}>Reset</button>
              </div>
              {EFFECT_LABELS.map(([k, lbl]) => (
                <SliderRow
                  key={k}
                  label={lbl}
                  value={activeTheme.effects[k]}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) => updateTheme({ effects: { ...activeTheme.effects, [k]: v } })}
                />
              ))}
            </div>
          </>
        )}

        {/* 2. CONFIGURE → LAYOUT (zero pillarbars, crisp 3-col sliders) */}
        {tab === 'configure' && subTab === 'layout' && (
          <>
            <div className="opt-card">
              <div className="row wrap" style={{ gap: 10, justifyContent: 'space-between' }}>
                <div className="row" style={{ gap: 12 }}>
                  <label className="chk-label"><input type="checkbox" checked={activeTheme.symmetricalLayout} onChange={(e) => updateTheme({ symmetricalLayout: e.target.checked })} /> Symmetrical</label>
                  <label className="chk-label"><input type="checkbox" checked={activeTheme.symRefUp} onChange={(e) => updateTheme({ symRefUp: e.target.checked })} /> Ref on Top</label>
                </div>
                <div className="row" style={{ gap: 5 }}>
                  <span className="chip info" title={`Canvas ${layoutCanvas.width}×${layoutCanvas.height}`}>{layoutAspectLabel}</span>
                  <select value={layoutDispId} onChange={(e) => setLayoutDispId(Number(e.target.value) as 1 | 2 | 3 | 4)} title="Preview Display">
                    {[1, 2, 3, 4].map((i) => <option key={i} value={i}>Display {i}</option>)}
                  </select>
                </div>
              </div>

              {activeTheme.symmetricalLayout ? (
                <>
                  <SliderRow label="Margin" value={activeTheme.layMargin} min={0} max={15} step={0.5} unit="%" onChange={(layMargin) => updateTheme({ layMargin })} />
                  <SliderRow label="Ref Ratio" value={activeTheme.layProp} min={4} max={40} step={0.5} unit="%" onChange={(layProp) => updateTheme({ layProp })} />
                </>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div className="opt-card" style={{ padding: 6 }}>
                    <b style={{ fontSize: 10.5 }}>Reference Box</b>
                    {BOX_COORD_LABELS.map(([k, lbl]) => (
                      <div key={k} className="row" style={{ gap: 4, fontSize: 10 }}>
                        <span style={{ width: 32 }}>{lbl}</span>
                        <input type="range" min={0} max={100} step={0.5} className="grow" value={Math.round(activeTheme.refBox[k] * 2) / 2} onChange={(e) => updateTheme({ refBox: { ...activeTheme.refBox, [k]: Number(e.target.value) } })} />
                        <span className="val-badge" style={{ width: 38 }}>{Math.round(activeTheme.refBox[k])}%</span>
                      </div>
                    ))}
                  </div>
                  <div className="opt-card" style={{ padding: 6 }}>
                    <b style={{ fontSize: 10.5 }}>Verse Box</b>
                    {BOX_COORD_LABELS.map(([k, lbl]) => (
                      <div key={k} className="row" style={{ gap: 4, fontSize: 10 }}>
                        <span style={{ width: 32 }}>{lbl}</span>
                        <input type="range" min={0} max={100} step={0.5} className="grow" value={Math.round(activeTheme.verseBox[k] * 2) / 2} onChange={(e) => updateTheme({ verseBox: { ...activeTheme.verseBox, [k]: Number(e.target.value) } })} />
                        <span className="val-badge" style={{ width: 38 }}>{Math.round(activeTheme.verseBox[k])}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Centered aspect-locked preview frame matching target display */}
            <div
              data-layout-frame="1"
              style={{
                width: layoutFit.width,
                height: layoutFit.height,
                maxWidth: '100%',
                margin: '0 auto',
                flexShrink: 0,
                border: '1px solid var(--border-col)',
                borderRadius: 4,
                overflow: 'hidden',
                ...(activeTheme.background === 'NDI' || activeTheme.isLowerThird
                  ? {
                      backgroundImage: 'linear-gradient(45deg,#cbd5e1 25%,transparent 25%),linear-gradient(-45deg,#cbd5e1 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#cbd5e1 75%),linear-gradient(-45deg,transparent 75%,#cbd5e1 75%)',
                      backgroundSize: '14px 14px'
                    }
                  : { backgroundColor: '#020617' })
              }}
            >
              <SlideCanvas
                slide={layoutSlide}
                editableLayout={!activeTheme.symmetricalLayout}
                ndiFrameDataUrl={ndiFrame}
                onChangeBoxes={(refBox, verseBox) => updateTheme({ refBox, verseBox })}
              />
            </div>
            {!activeTheme.symmetricalLayout && (
              <span className="muted" style={{ textAlign: 'center' }}>Drag dashed boxes or corner handles directly on the slide (saves on release).</span>
            )}
          </>
        )}

        {/* 2. CONFIGURE → TEXT */}
        {tab === 'configure' && subTab === 'text' && (
          <div className="col" style={{ gap: 6 }}>
            <TextStyleEditor
              title="Reference Font"
              style={activeTheme.refStyle}
              fonts={fonts}
              sampleText="John 3:16 · யோவான் 3:16"
              onChange={(refStyle) => updateTheme({ refStyle })}
            />
            <TextStyleEditor
              title="Scripture Font"
              style={activeTheme.verseStyle}
              fonts={fonts}
              sampleText="For God so loved · தேவன் இவ்வுலகத்தை"
              onChange={(verseStyle) => updateTheme({ verseStyle })}
            />
            <PlateStyleEditor title="Reference Box Plate" plate={activeTheme.refBoxStyle} onChange={(refBoxStyle) => updateTheme({ refBoxStyle })} />
            <PlateStyleEditor title="Verse Box Plate" plate={activeTheme.verseBoxStyle} onChange={(verseBoxStyle) => updateTheme({ verseBoxStyle })} />
            <div className="opt-card">
              <div className="opt-card-hdr"><b>Words of Christ Override</b></div>
              <div className="field-grid">
                <label>Weight / Style</label>
                <div className="row">
                  <select className="grow" value={activeTheme.wocStyle.fontWeight} onChange={(e) => updateTheme({ wocStyle: { ...activeTheme.wocStyle, fontWeight: e.target.value } })}>
                    {['Normal', 'SemiBold', 'Bold', 'ExtraBold'].map((w) => <option key={w}>{w}</option>)}
                  </select>
                  <select className="grow" value={activeTheme.wocStyle.fontStyle} onChange={(e) => updateTheme({ wocStyle: { ...activeTheme.wocStyle, fontStyle: e.target.value } })}>
                    {['Normal', 'Italic', 'Oblique'].map((s) => <option key={s}>{s}</option>)}
                  </select>
                </div>
                <label>Decoration</label>
                <select value={activeTheme.wocStyle.decoration} onChange={(e) => updateTheme({ wocStyle: { ...activeTheme.wocStyle, decoration: e.target.value as TextDecoration } })}>
                  {['None', 'Underline', 'LineThrough', 'Overline'].map((d) => <option key={d}>{d}</option>)}
                </select>
                <label>Override Color</label>
                <ColorButton value={activeTheme.wocStyle.color || '#FFFF8A8A'} onChange={(color) => updateTheme({ wocStyle: { ...activeTheme.wocStyle, color } })} label="Words of Christ Color" showHex />
              </div>
            </div>
          </div>
        )}

        {/* 2. CONFIGURE → ASPECT */}
        {tab === 'configure' && subTab === 'aspect' && (
          <div className="col" style={{ gap: 6 }}>
            <div className="opt-card">
              <div className="opt-card-hdr"><b>Bilingual Slide Hierarchy & Auto-Fit</b></div>
              <label className="chk-label"><input type="checkbox" checked={config.aspect.refAllBooks} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, refAllBooks: e.target.checked } })} /> Show both book names in header (A • B)</label>
              <label className="chk-label"><input type="checkbox" checked={config.aspect.showVersionTag !== false} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, showVersionTag: e.target.checked } })} /> Show inline version tag ([TA], [KJV])</label>
              <label className="chk-label"><input type="checkbox" checked={config.aspect.addAcronym} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, addAcronym: e.target.checked } })} /> Append version acronym in header</label>
              <SliderRow
                label="Middle Gap"
                value={typeof config.aspect.dualGapPct === 'number' ? config.aspect.dualGapPct : 3.5}
                min={0}
                max={15}
                step={0.5}
                unit="%"
                onChange={(dualGapPct) => onSaveConfig({ aspect: { ...config.aspect, dualGapPct } })}
              />
              <SliderRow
                label="Secondary Max"
                value={typeof config.aspect.secondaryScalePct === 'number' ? config.aspect.secondaryScalePct : 95}
                min={60}
                max={100}
                step={2}
                unit="%"
                onChange={(secondaryScalePct) => onSaveConfig({ aspect: { ...config.aspect, secondaryScalePct } })}
              />
              <SliderRow
                label="Line Height"
                value={config.aspect.lineHeight || 1.14}
                min={1.05}
                max={1.5}
                step={0.02}
                formatValue={(v) => `${v.toFixed(2)}×`}
                onChange={(lineHeight) => onSaveConfig({ aspect: { ...config.aspect, lineHeight } })}
              />
            </div>

            <div className="opt-card">
              <label className="chk-label"><input type="checkbox" checked={config.aspect.mergeRefVer} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, mergeRefVer: e.target.checked } })} /> Merge reference with verse text</label>
              <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                <label className="chk-label"><input type="checkbox" checked={config.aspect.highlightWords} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, highlightWords: e.target.checked } })} /> Highlight selected text</label>
                <ColorButton value={config.aspect.highlightColor} onChange={(highlightColor) => onSaveConfig({ aspect: { ...config.aspect, highlightColor } })} label="Highlight Color" showHex />
              </div>
              <label className="chk-label"><input type="checkbox" checked={config.aspect.wordsOfChrist} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, wordsOfChrist: e.target.checked } })} /> Emphasize Words of Christ</label>
              <label className="chk-label"><input type="checkbox" checked={config.aspect.multiPartVer} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, multiPartVer: e.target.checked } })} /> Split long verses into parts</label>
              <SliderRow label="Max Chars" value={config.aspect.maxPartLength} min={80} max={600} step={10} unit=" ch" onChange={(maxPartLength) => onSaveConfig({ aspect: { ...config.aspect, maxPartLength } })} />
              <div className="field-grid">
                <label>Separator</label>
                <select value={config.aspect.verseSeparator} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, verseSeparator: e.target.value } })}>
                  {['⏎', '~', '—', '•', '═', '■', '▪', '▬', '‡', '§'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="chk-grid-2">
                <label className="chk-label"><input type="checkbox" checked={config.aspect.joinVerses} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, joinVerses: e.target.checked } })} /> Join short verses</label>
                <label className="chk-label"><input type="checkbox" checked={config.aspect.endHyphen} onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, endHyphen: e.target.checked } })} /> Avoid end hyphen</label>
              </div>
            </div>

            <div className="opt-card" style={{ opacity: config.aspect.mergeRefVer ? 1 : 0.65 }}>
              <b>Text Form Pattern</b>
              {!config.aspect.mergeRefVer && (
                <span className="muted" style={{ fontSize: 10 }}>Enable &ldquo;Merge reference with verse text&rdquo; to apply this pattern (or set a per-display Text Form).</span>
              )}
              <input
                type="text"
                disabled={!config.aspect.mergeRefVer}
                value={config.aspect.textForm}
                onChange={(e) => onSaveConfig({ aspect: { ...config.aspect, textForm: e.target.value } })}
              />
              <div className="row wrap" style={{ gap: 4 }}>
                {[['Ⓑ', 'Book'], ['Ⓒ', 'Chap'], ['Ⓥ', 'Verse'], ['Ⓢ', 'Text'], ['Ⓣ', 'Ver'], ['⏎', 'Line']].map(([tok, lbl]) => (
                  <button
                    key={tok}
                    className="ui-btn"
                    disabled={!config.aspect.mergeRefVer}
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    onClick={() => onSaveConfig({ aspect: { ...config.aspect, textForm: config.aspect.textForm + tok } })}
                  >
                    {tok} {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 2. CONFIGURE → COPYRIGHT */}
        {tab === 'configure' && subTab === 'copyright' && (
          <div className="col" style={{ gap: 6 }}>
            <div className="opt-card">
              <div className="opt-card-hdr"><b>Overlay Timing & Box</b></div>
              <SliderRow
                label="Duration"
                value={config.copyright.duration}
                min={0}
                max={15}
                step={0.5}
                formatValue={(v) => (v === 0 ? 'Off' : `${v} s`)}
                onChange={(duration) => onSaveConfig({ copyright: { ...config.copyright, duration } })}
              />
              {BOX_COORD_LABELS.map(([k, lbl]) => (
                <SliderRow
                  key={k}
                  label={lbl}
                  value={config.copyright.box[k]}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) => onSaveConfig({ copyright: { ...config.copyright, box: { ...config.copyright.box, [k]: v } } })}
                />
              ))}
            </div>
            <TextStyleEditor title="Copyright Style" style={config.copyright.style} fonts={fonts} onChange={(style) => onSaveConfig({ copyright: { ...config.copyright, style } })} />
          </div>
        )}

        {/* 2. CONFIGURE → TRANSITIONS */}
        {tab === 'configure' && subTab === 'transitions' && (
          <div className="col" style={{ gap: 6 }}>
            {([
              ['Starting Transition', 'startEffect', 'startDuration', 'start'],
              ['Advance Transition', 'advEffect', 'advDuration', 'advance'],
              ['Ending Transition', 'endEffect', 'endDuration', 'end']
            ] as const).map(([label, effKey, durKey, stage]) => (
              <div key={label} className="opt-card">
                <div className="opt-card-hdr">
                  <b>{label}</b>
                  <button className="ui-btn" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={() => void window.scriptureShow.simulateTransition(stage)}>
                    <Play size={10} /> Simulate
                  </button>
                </div>
                <div className="field-grid">
                  <label>Effect</label>
                  <select value={config.transitions[effKey]} onChange={(e) => onSaveConfig({ transitions: { ...config.transitions, [effKey]: e.target.value as TransitionEffect } })}>
                    {TRANSITIONS.map((eff) => <option key={eff}>{eff}</option>)}
                  </select>
                </div>
                <SliderRow
                  label="Duration"
                  value={config.transitions[durKey]}
                  min={0.05}
                  max={2.5}
                  step={0.05}
                  formatValue={(v) => `${v.toFixed(2)} s`}
                  onChange={(v) => onSaveConfig({ transitions: { ...config.transitions, [durKey]: v } })}
                />
              </div>
            ))}
          </div>
        )}

        {/* 2. CONFIGURE → DISPLAY (fixed left-aligned checkboxes, Display 1 wording, clean NDI chips) */}
        {tab === 'configure' && subTab === 'display' && (() => {
          const d = config.displays[selectedDispIdx]
          const resolved = resolveTargetDisplay(d, screens)
          const targetScreen = resolved.display
          const effCanvas = computeCanvasSize(d.aspectMode, targetScreen?.bounds, d.coverage, {
            isLowerThirdTheme: Boolean(themes.find((th) => th.id === (d.themeId || config.activeThemeId))?.isLowerThird),
            customSize: { width: d.width, height: d.height },
            targetPhysicalSize: targetScreen?.physicalSize,
            outputResolution: d.outputResolution
          })
          const effAspectLabel = formatAspectLabel(effCanvas.width, effCanvas.height)
          const obsUrl = `${state.obsUrlBase}/overlay/${d.id}`
          const tally = state.ndiStatus.activeSenders[d.id]
          const tallyColor = tally?.onProgram ? '#ef4444' : tally?.onPreview ? '#22c55e' : '#64748b'
          const tallyTitle = tally?.onProgram ? 'On Program' : tally?.onPreview ? 'On Preview' : 'Idle'

          return (
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 3 }}>
                {[0, 1, 2, 3].map((i) => (
                  <button key={i} className={`ui-btn ${selectedDispIdx === i ? 'primary' : ''} grow`} onClick={() => setSelectedDispIdx(i as 0 | 1 | 2 | 3)}>
                    Display {i + 1}
                  </button>
                ))}
              </div>

              <div className="opt-card">
                <div className="field-grid">
                  <label>Source</label>
                  <select value={d.source} onChange={(e) => updateDisplay(selectedDispIdx, { source: e.target.value as DisplaySource })}>
                    {['Bible', 'None', 'AutoPlay', 'Mirror1', 'Mirror2', 'Mirror3', 'Mirror4']
                      .filter((s) => s !== `Mirror${d.id}`)
                      .map((s) => <option key={s}>{s}</option>)}
                  </select>
                  <label>Theme Override</label>
                  <select value={d.themeId} onChange={(e) => updateDisplay(selectedDispIdx, { themeId: e.target.value })}>
                    <option value="">(Global Active Theme)</option>
                    {themes.map((th) => <option key={th.id} value={th.id}>{th.name}</option>)}
                  </select>
                  <label>Bible Version</label>
                  {d.id === 1 ? (
                    <span className="muted">Uses active Reference versions ({config.activeVersions.join(', ')})</span>
                  ) : (
                    <div className="col" style={{ gap: 3 }}>
                      <label className="chk-label"><input type="checkbox" checked={d.sameBibAsDisplay1} onChange={(e) => updateDisplay(selectedDispIdx, { sameBibAsDisplay1: e.target.checked })} /> Same as Display 1</label>
                      {!d.sameBibAsDisplay1 && (
                        <select value={d.version} onChange={(e) => updateDisplay(selectedDispIdx, { version: e.target.value })}>
                          {bibles.map((b) => <option key={b.id} value={b.id}>{b.fullName}</option>)}
                        </select>
                      )}
                    </div>
                  )}
                  <label>Merge Ref</label>
                  <label className="chk-label">
                    <input type="checkbox" checked={d.mergeRef} onChange={(e) => updateDisplay(selectedDispIdx, { mergeRef: e.target.checked })} />
                    Combine reference into verse text
                  </label>
                  <label>Text Form</label>
                  <input type="text" value={d.textForm} placeholder="(optional e.g. Ⓢ⏎(Ⓑ Ⓒ:Ⓥ))" onChange={(e) => updateDisplay(selectedDispIdx, { textForm: e.target.value })} />
                </div>
              </div>

              <div className="opt-card">
                <div className="opt-card-hdr">
                  <label className="chk-label">
                    <input type="checkbox" checked={d.winEnabled} onChange={(e) => updateDisplay(selectedDispIdx, { winEnabled: e.target.checked })} />
                    <b>Display Window</b>
                  </label>
                  <div className="row" style={{ gap: 4 }}>
                    <button className={`ui-btn ${d.winEnabled ? 'ok' : ''}`} style={{ padding: '2px 7px' }} onClick={() => void window.scriptureShow.toggleDisplayFullscreen(d.id)}>
                      {d.winEnabled ? <><Minimize2 size={11} /> Exit FS</> : <><Maximize2 size={11} /> Fullscreen</>}
                    </button>
                    <button className="ui-btn" style={{ padding: '2px 7px' }} onClick={() => window.scriptureShow.openDisplaySettings()} title="Windows Display Settings"><Monitor size={11} /> Win+P</button>
                  </div>
                </div>
                <div className="field-grid">
                  <label>Screen</label>
                  <div className="row" style={{ gap: 4 }}>
                    <select
                      className="grow"
                      value={resolved.index}
                      onChange={(e) => {
                        const idx = Number(e.target.value)
                        const chosen = screens[idx]
                        updateDisplay(selectedDispIdx, { screenIndex: idx, screenId: chosen?.id })
                      }}
                    >
                      {screens.map((s) => <option key={s.id} value={s.index}>{s.label}</option>)}
                    </select>
                    <button
                      className="ui-btn"
                      style={{ padding: '2px 6px', flexShrink: 0 }}
                      title="Re-detect connected displays"
                      onClick={() => {
                        void onRefreshScreens().then((list) => {
                          onNotify(`Detected ${list.length} display${list.length === 1 ? '' : 's'}.`)
                        })
                      }}
                    >
                      <RefreshCw size={11} /> Detect
                    </button>
                  </div>
                  <label>Aspect Ratio</label>
                  <select
                    value={d.aspectMode || 'auto'}
                    onChange={(e) => updateDisplay(selectedDispIdx, { aspectMode: e.target.value as DisplayAspectMode })}
                  >
                    {ASPECT_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.value === 'auto' && targetScreen
                          ? `Auto — Match Screen (${targetScreen.aspectLabel || effAspectLabel} · ${effCanvas.width}×${effCanvas.height})`
                          : opt.label}
                      </option>
                    ))}
                  </select>
                  <label>Resolution</label>
                  <select
                    value={d.outputResolution || 'auto'}
                    onChange={(e) => updateDisplay(selectedDispIdx, { outputResolution: e.target.value as OutputResolutionMode })}
                  >
                    {OUTPUT_RESOLUTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <label>Coverage</label>
                  <select value={d.coverage} onChange={(e) => updateDisplay(selectedDispIdx, { coverage: e.target.value as DisplayCoverage })}>
                    {['Full Screen', 'Lower Third', 'Upper Third', 'Left Half', 'Right Half', 'Custom'].map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="status-chips">
                  <span className="chip info">{screens.length} display{screens.length === 1 ? '' : 's'} detected</span>
                  {targetScreen && (
                    <>
                      <span className="chip">{targetScreen.physicalSize?.width || targetScreen.bounds.width}×{targetScreen.physicalSize?.height || targetScreen.bounds.height}</span>
                      <span className="chip">{targetScreen.aspectLabel || effAspectLabel}</span>
                      <span className="chip">{Math.round((targetScreen.scaleFactor || 1) * 100)}% DPI</span>
                      {targetScreen.primary && <span className="chip ok">Primary</span>}
                    </>
                  )}
                  <span className="chip ok">Canvas {effCanvas.width}×{effCanvas.height} ({effAspectLabel})</span>
                </div>
                {screens.length === 1 && (
                  <div className="chip warn" style={{ whiteSpace: 'normal', borderRadius: 4, padding: '3px 6px', fontSize: 10, fontWeight: 500 }}>
                    Only 1 display detected. If a projector/TV is connected, press Win+P → Extend, then click Detect.
                  </div>
                )}
                {d.coverage === 'Custom' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, paddingTop: 2 }}>
                    <label className="col" style={{ gap: 1, fontSize: 10 }}>X (px)<input type="number" value={d.left} onChange={(e) => updateDisplay(selectedDispIdx, { left: Number(e.target.value) })} /></label>
                    <label className="col" style={{ gap: 1, fontSize: 10 }}>Y (px)<input type="number" value={d.top} onChange={(e) => updateDisplay(selectedDispIdx, { top: Number(e.target.value) })} /></label>
                    <label className="col" style={{ gap: 1, fontSize: 10 }}>W (px)<input type="number" value={d.width} onChange={(e) => updateDisplay(selectedDispIdx, { width: Number(e.target.value) })} /></label>
                    <label className="col" style={{ gap: 1, fontSize: 10 }}>H (px)<input type="number" value={d.height} onChange={(e) => updateDisplay(selectedDispIdx, { height: Number(e.target.value) })} /></label>
                  </div>
                )}
              </div>

              <div className="opt-card">
                <div className="opt-card-hdr">
                  <label className="chk-label">
                    <input type="checkbox" checked={d.ndiEnabled} onChange={(e) => updateDisplay(selectedDispIdx, { ndiEnabled: e.target.checked })} />
                    <b>NDI 6 Output</b>
                    <span title={`Tally: ${tallyTitle}`} style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: tallyColor, marginLeft: 2 }} />
                  </label>
                  <button className="ui-btn" style={{ padding: '2px 7px' }} onClick={() => window.scriptureShow.openNdiMonitor()}>NDI Monitor</button>
                </div>
                <SliderRow label="Frame Rate" value={d.ndiFps} min={10} max={60} unit=" fps" onChange={(ndiFps) => updateDisplay(selectedDispIdx, { ndiFps })} />
                <label className="chk-label">
                  <input type="checkbox" checked={d.ndiAlpha} onChange={(e) => updateDisplay(selectedDispIdx, { ndiAlpha: e.target.checked })} />
                  Alpha Key / Fill (transparent background)
                </label>
                <div className="status-chips">
                  <span className={`chip ${state.ndiStatus.runtimeFound ? 'ok' : 'warn'}`}>
                    {state.ndiStatus.runtimeFound ? shortNdiVersion(state.ndiStatus.runtimeVersion) : 'Runtime Missing'}
                  </span>
                  <span className={`chip ${state.ndiStatus.bridgeRunning ? 'ok' : 'warn'}`}>
                    {state.ndiStatus.bridgeRunning ? 'Bridge ON' : 'Bridge OFF'}
                  </span>
                  <span className={`chip ${state.ndiStatus.pipeConnected ? 'ok' : 'warn'}`}>
                    {state.ndiStatus.pipeConnected ? 'Pipe OK' : 'Pipe Wait'}
                  </span>
                  <span className="chip info">
                    Frames: {tally?.framesSent ?? state.ndiStatus.framesSent ?? 0}
                  </span>
                  {state.ndiStatus.lastFrameSize && <span className="chip">{state.ndiStatus.lastFrameSize}</span>}
                  <span className={`chip ${tally?.onProgram ? 'live' : tally?.onPreview ? 'ok' : ''}`}>{tallyTitle}</span>
                  {!state.visible && <span className="chip warn">Hidden (press Show)</span>}
                </div>
                {state.ndiStatus.error && <div style={{ color: '#b91c1c', fontSize: 10.5 }}>{state.ndiStatus.error}</div>}
              </div>

              <div className="opt-card">
                <div className="opt-card-hdr">
                  <label className="chk-label">
                    <input type="checkbox" checked={d.dataEnabled} onChange={(e) => updateDisplay(selectedDispIdx, { dataEnabled: e.target.checked })} />
                    <b>Data XML + PNG</b>
                  </label>
                  <button className="ui-btn" style={{ padding: '2px 7px' }} onClick={() => window.scriptureShow.openPath(d.dataFolder || config.dataOutputDir)}><FolderOpen size={11} /> Folder</button>
                </div>
                <div className="row" style={{ gap: 5 }}>
                  <label className="chk-label" style={{ flexShrink: 0 }}>
                    <input type="checkbox" checked={d.obsEnabled} onChange={(e) => updateDisplay(selectedDispIdx, { obsEnabled: e.target.checked })} />
                    OBS
                  </label>
                  <input type="text" readOnly value={obsUrl} className="grow" style={{ fontFamily: 'Consolas, monospace', fontSize: 10.5 }} />
                  <button
                    className="ui-btn"
                    style={{ padding: '2px 7px' }}
                    onClick={() => {
                      void navigator.clipboard.writeText(obsUrl)
                      setCopiedUrl(true)
                      setTimeout(() => setCopiedUrl(false), 1500)
                    }}
                    title="Copy OBS Browser Source URL"
                  >
                    {copiedUrl ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

        {/* 3. PREFERENCES */}
        {tab === 'preferences' && (
          <div className="col" style={{ gap: 6 }}>
            <div className="opt-card">
              <div className="field-grid">
                <label>UI Language</label>
                <select value={config.language} onChange={(e) => onSaveConfig({ language: e.target.value as 'en' | 'ta' })}>
                  <option value="en">English</option>
                  <option value="ta">தமிழ் (Tamil)</option>
                </select>
                <label>Skin Palette</label>
                <select value={config.skin.name} onChange={(e) => {
                  const s = SKIN_PRESETS.find((p) => p.name === e.target.value)
                  if (s) onSaveConfig({ skin: { ...s } })
                }}>
                  {SKIN_PRESETS.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                </select>
                <label>Skin Colors</label>
                <div className="row" style={{ gap: 6 }}>
                  {(['col1', 'col2', 'col3', 'col4', 'col5'] as const).map((k, idx) => (
                    <div key={k} className="row" style={{ gap: 2 }}>
                      <span className="muted">{idx + 1}</span>
                      <ColorButton value={config.skin[k]} onChange={(v) => onSaveConfig({ skin: { ...config.skin, [k]: v } })} label={`Skin Color ${idx + 1}`} />
                    </div>
                  ))}
                </div>
                <label>Browser Font</label>
                <div className="row" style={{ gap: 5 }}>
                  <input type="text" className="grow" value={config.brwFontName} onChange={(e) => onSaveConfig({ brwFontName: e.target.value })} />
                  <input type="number" min={9} max={32} value={config.brwFontSize} onChange={(e) => onSaveConfig({ brwFontSize: Number(e.target.value) })} style={{ width: 48 }} />
                  <span className="muted">px</span>
                </div>
                <label>Profile ({profiles.length})</label>
                <div className="row" style={{ gap: 5 }}>
                  <select className="grow" value={config.profile} onChange={(e) => window.scriptureShow.openNewInstance(e.target.value)}>
                    {profiles.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <button className="ui-btn" onClick={() => window.scriptureShow.createProfileShortcut(config.profile)}>Shortcut</button>
                </div>
              </div>
              <div className="field-grid">
                <label>UI Scale</label>
                <select
                  value={config.uiScaleMode === 'manual' ? String(config.uiScalePct || 100) : 'auto'}
                  onChange={(e) => {
                    if (e.target.value === 'auto') {
                      onSaveConfig({ uiScaleMode: 'auto', uiScalePct: 100 })
                    } else {
                      onSaveConfig({ uiScaleMode: 'manual', uiScalePct: Number(e.target.value) })
                    }
                  }}
                >
                  {UI_SCALE_OPTIONS.map((opt) => (
                    <option key={opt.mode === 'auto' ? 'auto' : opt.pct} value={opt.mode === 'auto' ? 'auto' : String(opt.pct)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <SliderRow label="App Font" value={config.appFontSize} min={10} max={18} unit=" px" onChange={(appFontSize) => onSaveConfig({ appFontSize })} />
            </div>

            <div className="opt-card">
              <div className="chk-grid-2">
                <label className="chk-label"><input type="checkbox" checked={config.nightMode} onChange={(e) => onSaveConfig({ nightMode: e.target.checked })} /> Night mode (dark)</label>
                <label className="chk-label"><input type="checkbox" checked={config.alwaysOnTop} onChange={(e) => onSaveConfig({ alwaysOnTop: e.target.checked })} /> Always on top</label>
                <label className="chk-label"><input type="checkbox" checked={config.brwFullChapter} onChange={(e) => onSaveConfig({ brwFullChapter: e.target.checked })} /> Full chapter in Browser</label>
                <label className="chk-label"><input type="checkbox" checked={config.brwAbcBooks} onChange={(e) => onSaveConfig({ brwAbcBooks: e.target.checked })} /> A–Z book order</label>
                <label className="chk-label"><input type="checkbox" checked={Boolean(config.brwColorBooks)} onChange={(e) => onSaveConfig({ brwColorBooks: e.target.checked })} /> Color-code book list</label>
                <label className="chk-label"><input type="checkbox" checked={config.tooltips} onChange={(e) => onSaveConfig({ tooltips: e.target.checked })} /> ToolTips enabled</label>
                <label className="chk-label"><input type="checkbox" checked={config.graphicsAcceleration} onChange={(e) => onSaveConfig({ graphicsAcceleration: e.target.checked })} /> GPU acceleration*</label>
                <label className="chk-label"><input type="checkbox" checked={config.autoRun} onChange={(e) => onSaveConfig({ autoRun: e.target.checked })} /> Start with Windows</label>
                <label className="chk-label"><input type="checkbox" checked={Boolean(config.obsAllowLan)} onChange={(e) => onSaveConfig({ obsAllowLan: e.target.checked })} /> LAN OBS access*</label>
                <label className="chk-label"><input type="checkbox" checked={config.offlineMode} onChange={(e) => onSaveConfig({ offlineMode: e.target.checked })} /> Offline mode</label>
              </div>
              <span className="muted" style={{ fontSize: 10 }}>* Requires app restart to apply.</span>
            </div>

            {/* Software Updates Card (electron-updater via GitHub Releases) */}
            <div className="opt-card">
              <div className="opt-card-hdr">
                <b>Software Updates</b>
                <div className="status-chips">
                  <span className="chip info">v{state.updateStatus?.currentVersion || '1.0.0'}</span>
                  <span
                    className={`chip ${
                      state.updateStatus?.state === 'downloaded' || state.updateStatus?.state === 'not-available'
                        ? 'ok'
                        : state.updateStatus?.state === 'error'
                          ? 'live'
                          : state.updateStatus?.state === 'available' || state.updateStatus?.state === 'downloading'
                            ? 'warn'
                            : ''
                    }`}
                  >
                    {state.updateStatus?.state === 'checking'
                      ? 'Checking…'
                      : state.updateStatus?.state === 'available'
                        ? `v${state.updateStatus.latestVersion} available`
                        : state.updateStatus?.state === 'downloading'
                          ? `Downloading ${state.updateStatus.percent ?? 0}%`
                          : state.updateStatus?.state === 'downloaded'
                            ? `v${state.updateStatus.latestVersion} ready`
                            : state.updateStatus?.state === 'not-available'
                              ? 'Up to date'
                              : state.updateStatus?.state === 'error'
                                ? 'Check failed'
                                : state.updateStatus?.state === 'dev'
                                  ? 'Dev mode'
                                  : 'Idle'}
                  </span>
                </div>
              </div>
              {state.updateStatus?.message && (
                <div className="muted" style={{ fontSize: 10.5 }}>{state.updateStatus.message}</div>
              )}
              {state.updateStatus?.error && (
                <div style={{ color: '#b91c1c', fontSize: 10.5 }}>{state.updateStatus.error}</div>
              )}
              {state.updateStatus?.state === 'downloading' && (
                <div style={{ height: 6, background: '#cbd5e1', borderRadius: 3, overflow: 'hidden', border: '1px solid var(--border-col)' }}>
                  <div style={{ height: '100%', width: `${state.updateStatus.percent ?? 0}%`, background: '#2563eb', transition: 'width 120ms linear' }} />
                </div>
              )}
              <div className="chk-grid-2">
                <label className="chk-label"><input type="checkbox" checked={config.updateCheck} onChange={(e) => onSaveConfig({ updateCheck: e.target.checked })} /> Check on startup</label>
                <label className="chk-label"><input type="checkbox" checked={Boolean(config.autoDownloadUpdates)} onChange={(e) => onSaveConfig({ autoDownloadUpdates: e.target.checked })} /> Auto-download</label>
              </div>
              <div className="row wrap" style={{ gap: 4 }}>
                <button
                  className="ui-btn"
                  disabled={state.updateStatus?.state === 'checking' || state.updateStatus?.state === 'downloading'}
                  onClick={() => void window.scriptureShow.checkForUpdates()}
                >
                  <RefreshCw size={11} /> Check Now
                </button>
                {state.updateStatus?.state === 'available' && (
                  <button className="ui-btn primary" onClick={() => void window.scriptureShow.downloadUpdate()}>
                    Download v{state.updateStatus.latestVersion}
                  </button>
                )}
                {state.updateStatus?.state === 'downloaded' && (
                  <button className="ui-btn ok" onClick={() => void window.scriptureShow.installUpdate()}>
                    Restart &amp; Install v{state.updateStatus.latestVersion}
                  </button>
                )}
              </div>
            </div>

            <div className="row wrap" style={{ gap: 4 }}>
              <button className="ui-btn" onClick={() => setCssModalOpen(true)}>Edit Browser CSS</button>
              <button className="ui-btn" onClick={onResetLayout}>Reset Panel Layout</button>
              <button className="ui-btn" onClick={() => window.scriptureShow.openNewInstance()}>Open New Instance</button>
            </div>
          </div>
        )}

        {/* 4. BIBLES (clean 2-row header) */}
        {tab === 'bibles' && (
          <div className="col" style={{ gap: 5, height: '100%' }}>
            <div className="row" style={{ gap: 5 }}>
              <button className="ui-btn primary" onClick={async () => {
                try {
                  const res = await window.scriptureShow.importBibleDialog() as { bibles: BibleMeta[] } | null
                  if (res) onBiblesChanged(res.bibles)
                } catch (err) {
                  onNotify(`Bible import failed: ${err instanceof Error ? err.message : String(err)}`)
                }
              }}><Plus size={11} /> Import (.json/.xml/.bib)</button>
              <select className="grow" value={bibleLang} onChange={(e) => setBibleLang(e.target.value)}>
                <option value="All">All Languages</option>
                {[...new Set(bibles.map((b) => b.language))].map((l) => <option key={l}>{l}</option>)}
              </select>
            </div>
            <div className="seg-group">
              {([['all', 'All'], ['bundled', 'Bundled'], ['imported', 'Imported']] as const).map(([val, lbl]) => (
                <button key={val} className={`seg-btn ${bibleFilterMode === val ? 'active' : ''}`} onClick={() => setBibleFilterMode(val)}>
                  {lbl}
                </button>
              ))}
            </div>
            <div className="white-box grow" style={{ padding: 2 }}>
              {bibles
                .filter((b) => bibleLang === 'All' || b.language === bibleLang)
                .filter((b) => bibleFilterMode === 'all' || (bibleFilterMode === 'bundled' ? Boolean(b.isDefault) : !b.isDefault))
                .map((b) => (
                  <div key={b.id} className="list-item" style={{ padding: '4px 6px', borderBottom: '1px solid rgba(125,158,197,0.28)' }}>
                    <div style={{ minWidth: 0 }}>
                      <b>{b.shortName}</b> — {b.fullName}
                      <div className="muted">{b.language} · {b.copyright}</div>
                    </div>
                    <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                      <button className="ui-btn" style={{ padding: '2px 7px' }} onClick={() => setPromptState({
                        title: `Rename Bible (${b.id})`,
                        fields: [
                          { key: 'fullName', label: 'Full Name', defaultValue: b.fullName },
                          { key: 'shortName', label: 'Acronym', defaultValue: b.shortName }
                        ],
                        onSubmit: async (vals) => {
                          if (vals.fullName?.trim() && vals.shortName?.trim()) {
                            onBiblesChanged(await window.scriptureShow.renameBible(b.id, vals.fullName.trim(), vals.shortName.trim()))
                          }
                          setPromptState(null)
                        }
                      })}>Rename</button>
                      <button className="ui-btn danger" style={{ padding: '3px 6px' }} disabled={bibles.length <= 1} title="Remove Bible" onClick={() => setConfirmState({
                        title: 'Remove Bible Module',
                        message: `Remove "${b.fullName}" from library?`,
                        onConfirm: async () => {
                          try {
                            onBiblesChanged(await window.scriptureShow.removeBible(b.id))
                          } catch (err) {
                            onNotify(String(err))
                          }
                          setConfirmState(null)
                        }
                      })}><Trash2 size={11} /></button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* 5. AUTOPLAY */}
        {tab === 'autoplay' && (
          <AutoPlayPanel
            config={config}
            themes={themes}
            state={state}
            onSaveConfig={onSaveConfig}
            onSetVerseList={onSetVerseList}
            onShow={onShow}
            onNotify={onNotify}
          />
        )}
      </div>

      {/* Edit Browser CSS Modal */}
      {cssModalOpen && (
        <div className="modal-backdrop" data-modal-open="1" onClick={() => setCssModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 520 }}>
            <h3 style={{ margin: '0 0 8px' }}>Custom Browser CSS</h3>
            <textarea
              rows={12}
              style={{ width: '100%', fontFamily: 'monospace' }}
              value={config.brwCustomCss}
              onChange={(e) => onSaveConfig({ brwCustomCss: e.target.value })}
              placeholder=".bs-browser span.txtver { letter-spacing: 0.2px; }"
            />
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button className="ui-btn primary" onClick={() => setCssModalOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {promptState && (
        <PromptModal
          title={promptState.title}
          fields={promptState.fields}
          onCancel={() => setPromptState(null)}
          onSubmit={promptState.onSubmit}
        />
      )}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          onCancel={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
        />
      )}
    </div>
  )
}
