import type {
  AppConfig,
  AspectConfig,
  AutoPlayConfig,
  CopyrightConfig,
  DisplayConfig,
  NdiMonConfig,
  PanelId,
  PanelRect,
  SkinColors,
  TextStyle,
  ThemeConfig,
  TransitionsConfig,
  VoiceConfig
} from './types'

export const SKIN_PRESETS: SkinColors[] = [
  { name: 'Blue', col1: '#FF6495ED', col2: '#FF87CEFA', col3: '#FFE0FFFF', col4: '#FFB0C4DE', col5: '#FF0000FF' },
  { name: 'Midnight', col1: '#FF1B263B', col2: '#FF2A3B55', col3: '#FF1E293B', col4: '#FF0F172A', col5: '#FF38BDF8' },
  { name: 'Warm Gold', col1: '#FF78350F', col2: '#FFD97706', col3: '#FFFEF3C7', col4: '#FFB45309', col5: '#FFF59E0B' },
  { name: 'Emerald', col1: '#FF064E3B', col2: '#FF059669', col3: '#FFD1FAE5', col4: '#FF047857', col5: '#FF10B981' },
  { name: 'Slate', col1: '#FF334155', col2: '#FF64748B', col3: '#FFF1F5F9', col4: '#FF475569', col5: '#FF0F172A' }
]

export const DEFAULT_REF_STYLE: TextStyle = {
  fontFamily: 'Noto Sans Tamil, Noto Sans Devanagari, Century Gothic, Segoe UI, sans-serif',
  fontWeight: 'Bold',
  fontStyle: 'Normal',
  fontStretch: 'Normal',
  maxSize: 84,
  color: '#FFFDE047',
  alignH: 'Center',
  alignV: 'Middle',
  decoration: 'None',
  outlineThick: 1.6,
  outlineColor: '#FF000000',
  shadowDepth: 4,
  shadowAngle: 135,
  shadowColor: '#E6000000',
  glowRadius: 0,
  glowColor: '#FF000000'
}

export const DEFAULT_VERSE_STYLE: TextStyle = {
  fontFamily: 'Noto Sans Tamil, Noto Sans Devanagari, Century Gothic, Segoe UI, sans-serif',
  fontWeight: 'Bold',
  fontStyle: 'Normal',
  fontStretch: 'Normal',
  maxSize: 180,
  color: '#FFFFFFFF',
  alignH: 'Center',
  alignV: 'Middle',
  decoration: 'None',
  outlineThick: 1.8,
  outlineColor: '#CC000000',
  shadowDepth: 4,
  shadowAngle: 135,
  shadowColor: '#DD000000',
  glowRadius: 3,
  glowColor: '#88000000'
}

export const DEFAULT_ENHANCE = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  gamma: 0,
  red: 0,
  green: 0,
  blue: 0
}

export const DEFAULT_EFFECTS = {
  blur: 0,
  sketch: 0,
  vignette: 0,
  transparency: 0
}

export const DEFAULT_THEMES: ThemeConfig[] = [
  {
    id: 'royal-blue',
    name: 'Royal Blue',
    background: 'Animation',
    bgColor: '#FF08142E',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#FF1D4ED8',
    bgAniColor2: '#FF0F172A',
    bgAniColor3: '#FF0B1120',
    bgAniColor4: '#FF312E81',
    bgAniSpeed: 8,
    bgNdiSource: '',
    bgBorderThick: 0,
    bgBorderRadius: 0,
    bgBorderColor: '#FFB0C4DE',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS, vignette: 20 },
    symmetricalLayout: true,
    symRefUp: true,
    layMargin: 1.5,
    layProp: 9.5,
    refBox: { left: 1.5, top: 1.5, width: 97, height: 9.5 },
    verseBox: { left: 1.5, top: 12, width: 97, height: 86.5 },
    refStyle: { ...DEFAULT_REF_STYLE, color: '#FFFDE047' },
    verseStyle: { ...DEFAULT_VERSE_STYLE },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Italic', decoration: 'None', color: '#FFFFB4B4' }
  },
  {
    id: 'classic-black',
    name: 'Classic Black',
    background: 'Color',
    bgColor: '#FF000000',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#FF000000',
    bgAniColor2: '#FF111827',
    bgAniColor3: '#FF000000',
    bgAniColor4: '#FF1F2937',
    bgAniSpeed: 6,
    bgNdiSource: '',
    bgBorderThick: 0,
    bgBorderRadius: 0,
    bgBorderColor: '#FFFFFFFF',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS },
    symmetricalLayout: true,
    symRefUp: true,
    layMargin: 1.5,
    layProp: 9.5,
    refBox: { left: 1.5, top: 1.5, width: 97, height: 9.5 },
    verseBox: { left: 1.5, top: 12, width: 97, height: 86.5 },
    refStyle: { ...DEFAULT_REF_STYLE, color: '#FFFDE047', decoration: 'Underline' },
    verseStyle: { ...DEFAULT_VERSE_STYLE, glowRadius: 5, glowColor: '#55FFFFFF' },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Italic', decoration: 'None', color: '#FFFF8A8A' }
  },
  {
    id: 'lower-third-broadcast',
    name: 'Lower Third Broadcast',
    isLowerThird: true,
    background: 'Color',
    bgColor: '#00000000',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#FF000000',
    bgAniColor2: '#FF000000',
    bgAniColor3: '#FF000000',
    bgAniColor4: '#FF000000',
    bgAniSpeed: 0,
    bgNdiSource: '',
    bgBorderThick: 0,
    bgBorderRadius: 0,
    bgBorderColor: '#00000000',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS },
    symmetricalLayout: false,
    symRefUp: true,
    layMargin: 2,
    layProp: 12,
    refBox: { left: 4, top: 72, width: 38, height: 8 },
    verseBox: { left: 2, top: 80, width: 96, height: 18 },
    refBoxStyle: {
      background: 'linear-gradient(180deg, #ea7d7d, #531d1d)',
      borderThick: 3,
      borderColor: '#FFFFFFFF',
      borderRadius: 28,
      paddingX: 20,
      paddingY: 4
    },
    verseBoxStyle: {
      background: 'linear-gradient(180deg, rgba(194,219,240,0.95), rgba(59,131,236,0.95))',
      borderThick: 0,
      borderColor: '#00000000',
      borderRadius: 36,
      paddingX: 36,
      paddingY: 18
    },
    refStyle: { ...DEFAULT_REF_STYLE, maxSize: 48, color: '#FFFFFFFF', alignH: 'Center', alignV: 'Middle', outlineThick: 0, shadowDepth: 2 },
    verseStyle: { ...DEFAULT_VERSE_STYLE, maxSize: 48, color: '#FF0F172A', alignH: 'Left', alignV: 'Middle', outlineThick: 0, shadowDepth: 0, glowRadius: 0 },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Italic', decoration: 'None', color: '#FF991B1B' }
  },
  {
    id: 'transparent-key',
    name: 'Transparent NDI Key',
    isLowerThird: true,
    background: 'Color',
    bgColor: '#00000000',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#00000000',
    bgAniColor2: '#00000000',
    bgAniColor3: '#00000000',
    bgAniColor4: '#00000000',
    bgAniSpeed: 0,
    bgNdiSource: '',
    bgBorderThick: 0,
    bgBorderRadius: 0,
    bgBorderColor: '#00000000',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS },
    symmetricalLayout: true,
    symRefUp: true,
    layMargin: 1.5,
    layProp: 9.5,
    refBox: { left: 1.5, top: 1.5, width: 97, height: 9.5 },
    verseBox: { left: 1.5, top: 12, width: 97, height: 86.5 },
    refStyle: { ...DEFAULT_REF_STYLE, color: '#FFFDE047', outlineThick: 2.5, outlineColor: '#FF000000', shadowDepth: 4 },
    verseStyle: { ...DEFAULT_VERSE_STYLE, color: '#FFFFFFFF', outlineThick: 2.5, outlineColor: '#DD000000', shadowDepth: 5 },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Oblique', decoration: 'None', color: '#FFFF6B6B' }
  },
  {
    id: 'warm-sanctuary',
    name: 'Warm Sanctuary',
    background: 'Animation',
    bgColor: '#FF2A140B',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#FF7C2D12',
    bgAniColor2: '#FF451A03',
    bgAniColor3: '#FF1C1917',
    bgAniColor4: '#FF92400E',
    bgAniSpeed: 5,
    bgNdiSource: '',
    bgBorderThick: 6,
    bgBorderRadius: 16,
    bgBorderColor: '#66FCD34D',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS, vignette: 35 },
    symmetricalLayout: true,
    symRefUp: true,
    layMargin: 1.5,
    layProp: 9.5,
    refBox: { left: 1.5, top: 1.5, width: 97, height: 9.5 },
    verseBox: { left: 1.5, top: 12, width: 97, height: 86.5 },
    refStyle: { ...DEFAULT_REF_STYLE, fontFamily: 'Noto Serif Tamil, Georgia, serif', color: '#FFFCD34D' },
    verseStyle: { ...DEFAULT_VERSE_STYLE, fontFamily: 'Noto Serif Tamil, Georgia, serif', color: '#FFFFFBEB' },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Italic', decoration: 'None', color: '#FFFCA5A5' }
  },
  {
    id: 'green-chroma',
    name: 'Chroma Green Screen',
    isLowerThird: true,
    background: 'Color',
    bgColor: '#FF00B140',
    bgPicPath: '',
    bgVidPath: '',
    bgVidSpeed: 1,
    bgAniColor1: '#FF00B140',
    bgAniColor2: '#FF00B140',
    bgAniColor3: '#FF00B140',
    bgAniColor4: '#FF00B140',
    bgAniSpeed: 0,
    bgNdiSource: '',
    bgBorderThick: 0,
    bgBorderRadius: 0,
    bgBorderColor: '#00000000',
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS },
    symmetricalLayout: true,
    symRefUp: false,
    layMargin: 1.5,
    layProp: 9.5,
    refBox: { left: 1.5, top: 89, width: 97, height: 9.5 },
    verseBox: { left: 1.5, top: 1.5, width: 97, height: 86.5 },
    refStyle: { ...DEFAULT_REF_STYLE, color: '#FFFFFFFF', outlineThick: 2.5, outlineColor: '#FF000000' },
    verseStyle: { ...DEFAULT_VERSE_STYLE, color: '#FFFFFFFF', outlineThick: 2.5, outlineColor: '#FF000000' },
    wocStyle: { fontWeight: 'Bold', fontStyle: 'Italic', decoration: 'None', color: '#FFFFD1D1' }
  }
]

export const DEFAULT_ASPECT: AspectConfig = {
  addAcronym: false,
  refAllBooks: true,
  mergeRefVer: false,
  showVersionTag: true,
  dualGapPct: 3.5,
  secondaryScalePct: 95,
  lineHeight: 1.14,
  highlightWords: true,
  highlightColor: '#5500FF00',
  wordsOfChrist: true,
  multiPartVer: false,
  joinVerses: false,
  maxPartLength: 250,
  endHyphen: false,
  verseSeparator: '⏎',
  textForm: 'Ⓢ⏎(Ⓑ Ⓒ:Ⓥ)'
}

export const DEFAULT_COPYRIGHT: CopyrightConfig = {
  duration: 0,
  box: { left: 3, top: 86, width: 94, height: 10 },
  style: {
    fontFamily: 'Noto Sans Tamil, Noto Sans Devanagari, Georgia, serif',
    fontWeight: 'Bold',
    fontStyle: 'Italic',
    fontStretch: 'Normal',
    maxSize: 28,
    color: '#FFFFFF00',
    alignH: 'Left',
    alignV: 'Bottom',
    decoration: 'None',
    outlineThick: 1,
    outlineColor: '#FF000000',
    shadowDepth: 2,
    shadowAngle: 315,
    shadowColor: '#FF000000',
    glowRadius: 0,
    glowColor: '#FF000000'
  }
}

export const DEFAULT_TRANSITIONS: TransitionsConfig = {
  startEffect: 'Fade',
  startDuration: 0.35,
  advEffect: 'Fade',
  advDuration: 0.3,
  endEffect: 'Fade',
  endDuration: 0.4
}

export const DEFAULT_DISPLAYS: [DisplayConfig, DisplayConfig, DisplayConfig, DisplayConfig] = [
  {
    id: 1, source: 'Bible', sameBibAsDisplay1: true, version: '', themeId: '',
    winEnabled: false, screenIndex: 1, aspectMode: 'auto', outputResolution: 'auto', coverage: 'Full Screen', left: 0, top: 0, width: 1920, height: 1080,
    ndiEnabled: false, ndiFps: 30, ndiAlpha: true, dataEnabled: true, dataFolder: '',
    mergeRef: false, textForm: '', obsEnabled: true
  },
  {
    id: 2, source: 'None', sameBibAsDisplay1: true, version: '', themeId: 'lower-third-broadcast',
    winEnabled: false, screenIndex: 0, aspectMode: 'auto', outputResolution: 'auto', coverage: 'Lower Third', left: 0, top: 720, width: 1920, height: 360,
    ndiEnabled: false, ndiFps: 30, ndiAlpha: true, dataEnabled: false, dataFolder: '',
    mergeRef: false, textForm: '', obsEnabled: true
  },
  {
    id: 3, source: 'None', sameBibAsDisplay1: true, version: '', themeId: '',
    winEnabled: false, screenIndex: 0, aspectMode: 'auto', outputResolution: 'auto', coverage: 'Full Screen', left: 0, top: 0, width: 1280, height: 720,
    ndiEnabled: false, ndiFps: 30, ndiAlpha: true, dataEnabled: false, dataFolder: '',
    mergeRef: false, textForm: '', obsEnabled: false
  },
  {
    id: 4, source: 'None', sameBibAsDisplay1: true, version: '', themeId: '',
    winEnabled: false, screenIndex: 0, aspectMode: 'auto', outputResolution: 'auto', coverage: 'Full Screen', left: 0, top: 0, width: 1280, height: 720,
    ndiEnabled: false, ndiFps: 30, ndiAlpha: true, dataEnabled: false, dataFolder: '',
    mergeRef: false, textForm: '', obsEnabled: false
  }
]

export const DEFAULT_AUTOPLAY: AutoPlayConfig = {
  database: 'All Books',
  topic: '',
  timeSeconds: 10,
  loop: true,
  shuffle: false,
  startUp: false,
  transitionEffect: 'Random',
  transitionDuration: 0.5,
  themeId: 'RANDOM',
  lowerThirdOnly: false,
  blankSlideBetweenChapters: false,
  mergeRef: false,
  textForm: 'Ⓢ⏎(Ⓑ Ⓒ:Ⓥ)',
  lineWidth: 5,
  lineColor: '#8838BDF8',
  versions: []
}

export const DEFAULT_VOICE: VoiceConfig = {
  enabled: false,
  profile: 'auto',
  languageMode: 'en',
  triggerMode: 'instant',
  confidenceThreshold: 0.72,
  cooldownMs: 1500,
  pttHotkey: 'F11',
  inputKind: 'mic',
  micDeviceId: '',
  ndiAudioSource: '',
  enableQuoteFallback: true,
  enableRescueSlm: true,
  rawMicAudio: false,
  autoStartWorker: false,
  globalHotkey: false,
  pauseOnManualClick: true,
  customKeyterms: [],
  customAliases: []
}

export const DEFAULT_NDIMON: NdiMonConfig = {
  ndiSource: '',
  bandwidth: 'highest',
  volume: 1,
  displayScreen: 'Custom',
  width: 640,
  height: 360,
  left: 120,
  top: 80,
  onTop: false,
  stretch: 'Uniform',
  guidelines: 'None',
  lockSizePosition: false,
  hideMouse: false,
  autoRun: false
}

// Default BibleShow-faithful 9+1 panel workbench layout (scaled for 1360x760 workspace)
export const DEFAULT_PANELS: Record<PanelId, PanelRect> = {
  ref: { id: 'ref', visible: true, x: 4, y: 4, w: 180, h: 660, zIndex: 1 },
  brw: { id: 'brw', visible: true, x: 188, y: 4, w: 380, h: 510, zIndex: 2 },
  ctl: { id: 'ctl', visible: true, x: 188, y: 518, w: 380, h: 146, zIndex: 3 },
  mon: { id: 'mon', visible: true, x: 572, y: 4, w: 380, h: 250, zIndex: 4 },
  opt: { id: 'opt', visible: true, x: 572, y: 258, w: 380, h: 406, zIndex: 5 },
  prg: { id: 'prg', visible: true, x: 956, y: 4, w: 195, h: 230, zIndex: 6 },
  src: { id: 'src', visible: true, x: 956, y: 238, w: 195, h: 215, zIndex: 7 },
  hst: { id: 'hst', visible: true, x: 956, y: 457, w: 195, h: 207, zIndex: 8 },
  ply: { id: 'ply', visible: false, x: 1155, y: 4, w: 230, h: 660, zIndex: 9 },
  voice: { id: 'voice', visible: true, x: 1155, y: 4, w: 230, h: 660, zIndex: 10 }
}

export function createDefaultConfig(dataOutputDir = ''): AppConfig {
  return {
    profile: 'Default',
    language: 'en',
    offlineMode: false,
    graphicsAcceleration: true,
    updateCheck: false,
    autoDownloadUpdates: false,
    autoRun: false,
    alwaysOnTop: false,
    nightMode: false,
    appFontSize: 12,
    uiScaleMode: 'auto',
    uiScalePct: 100,
    tooltips: true,
    brwFullChapter: true,
    brwAbcBooks: false,
    brwBookLang: 'en',
    brwColorBooks: false,
    brwFontName: 'Noto Sans Tamil, Noto Sans Devanagari, Trebuchet MS, Segoe UI, sans-serif',
    brwFontSize: 15,
    brwCustomCss: '',
    thumbArrange: 'grid',
    thumbSize: 96,
    skin: { ...SKIN_PRESETS[0] },
    activeVersions: ['KJV'],
    activeThemeId: 'royal-blue',
    aspect: { ...DEFAULT_ASPECT },
    copyright: { ...DEFAULT_COPYRIGHT, box: { ...DEFAULT_COPYRIGHT.box }, style: { ...DEFAULT_COPYRIGHT.style } },
    transitions: { ...DEFAULT_TRANSITIONS },
    displays: DEFAULT_DISPLAYS.map((d) => ({ ...d, dataFolder: dataOutputDir })) as AppConfig['displays'],
    autoPlay: { ...DEFAULT_AUTOPLAY },
    voice: { ...DEFAULT_VOICE },
    ndiMon: { ...DEFAULT_NDIMON },
    panels: JSON.parse(JSON.stringify(DEFAULT_PANELS)),
    windowBounds: { width: 1400, height: 780, isMaximized: true },
    obsPort: 45880,
    obsAllowLan: false,
    uiLayoutVersion: 4,
    themesMigrationVersion: 1,
    lastRef: { book: 43, chapter: 3, verse: 16 },
    dataOutputDir
  }
}

/**
 * Computes effective Reference & Verse boxes for both Symmetrical and Freeform layouts.
 * Shared identically by SlideCanvas, MonitorPanel, Layout Editor, and OBS overlay.
 */
export function computeThemeBoxes(theme: ThemeConfig): { refBox: { left: number; top: number; width: number; height: number }; verseBox: { left: number; top: number; width: number; height: number } } {
  if (!theme.symmetricalLayout) return { refBox: theme.refBox, verseBox: theme.verseBox }
  const m = theme.layMargin
  const marginY = Math.max(2.2, m)
  const innerH = Math.max(10, 100 - marginY * 2)
  const refH = Math.max(5, Math.min(40, (innerH * theme.layProp) / 100))
  const gap = 1.8
  const verseH = Math.max(10, innerH - refH - gap)
  if (theme.symRefUp) {
    return {
      refBox: { left: m, top: marginY, width: 100 - m * 2, height: refH },
      verseBox: { left: m, top: marginY + refH + gap, width: 100 - m * 2, height: verseH }
    }
  }
  return {
    verseBox: { left: m, top: marginY, width: 100 - m * 2, height: verseH },
    refBox: { left: m, top: marginY + verseH + gap, width: 100 - m * 2, height: refH }
  }
}

/**
 * Safe recursive config merge so partial saves never wipe nested fields.
 */
export function deepMergeConfig(base: AppConfig, patch: Partial<AppConfig>): AppConfig {
  return {
    ...base,
    ...patch,
    aspect: patch.aspect ? { ...base.aspect, ...patch.aspect } : base.aspect,
    copyright: patch.copyright
      ? {
          ...base.copyright,
          ...patch.copyright,
          box: patch.copyright.box ? { ...base.copyright.box, ...patch.copyright.box } : base.copyright.box,
          style: patch.copyright.style ? { ...base.copyright.style, ...patch.copyright.style } : base.copyright.style
        }
      : base.copyright,
    transitions: patch.transitions ? { ...base.transitions, ...patch.transitions } : base.transitions,
    autoPlay: patch.autoPlay ? { ...base.autoPlay, ...patch.autoPlay } : base.autoPlay,
    voice: patch.voice ? { ...base.voice, ...patch.voice } : base.voice,
    ndiMon: patch.ndiMon ? { ...base.ndiMon, ...patch.ndiMon } : base.ndiMon,
    skin: patch.skin ? { ...base.skin, ...patch.skin } : base.skin,
    panels: patch.panels ? { ...base.panels, ...patch.panels } : base.panels,
    windowBounds: patch.windowBounds ? { ...base.windowBounds, ...patch.windowBounds } : base.windowBounds,
    displays: (patch.displays && patch.displays.length === 4 ? patch.displays : base.displays).map((d, i) => ({
      ...base.displays[i],
      ...d
    })) as AppConfig['displays']
  }
}

/**
 * Returns true when an AppConfig patch can affect slide visuals or physical outputs.
 */
export function patchAffectsSlideOutput(patch: Partial<AppConfig>): boolean {
  const visualKeys: Array<keyof AppConfig> = [
    'activeThemeId', 'activeVersions', 'aspect', 'copyright', 'transitions', 'displays', 'autoPlay', 'language'
  ]
  return visualKeys.some((k) => k in patch)
}

/**
 * Checks whether a theme background is fully opaque (no alpha transparency).
 */
export function isThemeBackgroundOpaque(theme: ThemeConfig): boolean {
  if (theme.isLowerThird) return false
  if (theme.effects.transparency > 0) return false
  if (theme.background === 'Color') {
    const clean = (theme.bgColor || '').trim().replace(/^#/, '')
    if (clean.length === 8) {
      return parseInt(clean.slice(0, 2), 16) === 255
    }
  }
  return theme.background === 'Picture' || theme.background === 'Video' || theme.background === 'Animation'
}

export function normalizeArgbHex(input: string): string | null {
  const s = (input || '').trim()
  if (/^#[0-9a-fA-F]{8}$/.test(s)) return s.toUpperCase()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return `#FF${s.slice(1).toUpperCase()}`
  return null
}

/**
 * Strips ephemeral runtime loopback URLs (which depend on the active OBS port)
 * before persisting themes to disk so themes.json stays durable across restarts/updates.
 */
export function sanitizeThemeForDisk(theme: ThemeConfig): ThemeConfig {
  const clean: ThemeConfig = { ...theme }
  delete clean.bgPicUrl
  delete clean.bgVidUrl
  delete clean.bgVidPosterUrl
  return clean
}

export function argbToOpaqueHex(hex: string | undefined, fallback = '#000000'): string {
  const clean = (hex || '').trim().replace(/^#/, '')
  if (clean.length === 8) return `#${clean.slice(2, 8).toUpperCase()}`
  if (clean.length === 6) return `#${clean.toUpperCase()}`
  return fallback
}

/**
 * Converts BibleShow #AARRGGBB color string to standard CSS rgba(...) string.
 */
export function argbToCss(hex: string): string {
  if (!hex) return 'rgba(0,0,0,1)'
  const clean = hex.trim().replace(/^#/, '')
  if (clean.length === 8) {
    const a = parseInt(clean.slice(0, 2), 16) / 255
    const r = parseInt(clean.slice(2, 4), 16)
    const g = parseInt(clean.slice(4, 6), 16)
    const b = parseInt(clean.slice(6, 8), 16)
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, 1)`
  }
  return hex
}
