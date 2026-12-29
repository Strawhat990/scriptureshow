export type BookCategory =
  | 'law'
  | 'history'
  | 'wisdom'
  | 'prophet1'
  | 'prophet2'
  | 'gospel'
  | 'paul'
  | 'epistle'
  | 'apocrypha'

export interface BookInfo {
  id: number // 1..66
  enName: string
  enShort: string
  taName: string
  taShort: string
  hiName?: string
  hiShort?: string
  testament: 'OT' | 'NT'
  category: BookCategory
  chapterCounts: number[] // verse count per chapter (0-indexed)
  aliases: string[] // EN + abbreviations + typos + TA + Tanglish
}

export interface BibleMeta {
  id: string
  shortName: string
  fullName: string
  description: string
  translator: string
  url: string
  copyright: string
  language: string
  source: string
  lastUpdate: string
  hasOT: boolean
  hasNT: boolean
  hasApocrypha: boolean
  hasWordsOfChrist: boolean
  protected: boolean
  verseMapping: string
  filePath?: string
  isDefault?: boolean
}

export interface VerseRef {
  version?: string
  book: number // 1..66
  chapter: number // 1-based
  verse: number // 1-based
  endVerse?: number // optional inclusive range
}

export interface VerseRecord {
  version: string
  book: number
  chapter: number
  verse: number
  text: string
  hasWoC?: boolean
}

export interface SearchOptions {
  query: string
  version: string
  range: SearchRange
  currentBook?: number
  currentChapter?: number
  wholeWords: boolean
  accentSensitive: boolean
  wildcards: boolean
  limit?: number
}

export type SearchRange =
  | 'ALL'
  | 'OT'
  | 'NT'
  | 'LAW'
  | 'HISTORY'
  | 'WISDOM'
  | 'PROPHET1'
  | 'PROPHET2'
  | 'GOSPELS'
  | 'PAUL'
  | 'EPISTLES'
  | 'CURRENT_BOOK'
  | 'CURRENT_CHAPTER'

export interface SearchResult {
  version: string
  book: number
  chapter: number
  verse: number
  text: string
  matchedTerms: string[]
}

export interface SearchResponse {
  results: SearchResult[]
  totalCount: number
  truncated: boolean
}

export interface ParsedReference {
  ref: VerseRef
  confidence: number // 0..1
  matchedBookText: string
  source: 'en' | 'ta' | 'tanglish' | 'numeric'
  hasExplicitCue: boolean
  raw: string
}

export type HorizontalAlign = 'Left' | 'Center' | 'Right' | 'Justify'
export type VerticalAlign = 'Top' | 'Middle' | 'Bottom'
export type TextDecoration = 'None' | 'Underline' | 'LineThrough' | 'Overline'
export type BackgroundMode = 'Color' | 'Picture' | 'Video' | 'Animation' | 'NDI'
export type DisplaySource = 'Bible' | 'None' | 'AutoPlay' | 'Mirror1' | 'Mirror2' | 'Mirror3' | 'Mirror4'
export type DisplayCoverage = 'Full Screen' | 'Lower Third' | 'Upper Third' | 'Left Half' | 'Right Half' | 'Custom'
export type DisplayAspectMode = 'auto' | '16:9' | '16:10' | '4:3' | '5:4' | '21:9' | '9:16'

export type TransitionEffect =
  | 'None'
  | 'Fade'
  | 'SlideLeft'
  | 'SlideRight'
  | 'SlideUp'
  | 'SlideDown'
  | 'Zoom'
  | 'Stretch'
  | 'FlipX'
  | 'FlipY'
  | 'Ripple'
  | 'Blur'
  | 'Wipe'
  | 'Random'

export interface BoxRect {
  left: number // % 0..100
  top: number // % 0..100
  width: number // % 0..100
  height: number // % 0..100
}

export interface TextStyle {
  fontFamily: string
  fontWeight: string // Normal | Medium | SemiBold | Bold | ExtraBold | Black
  fontStyle: string // Normal | Italic | Oblique
  fontStretch: string // Condensed | Normal | Expanded
  maxSize: number // px on 1920x1080 canvas
  color: string // #AARRGGBB
  alignH: HorizontalAlign
  alignV: VerticalAlign
  decoration: TextDecoration
  outlineThick: number
  outlineColor: string
  shadowDepth: number
  shadowAngle: number
  shadowColor: string
  glowRadius: number
  glowColor: string
}

export interface WordsOfChristStyle {
  fontWeight: string
  fontStyle: string
  decoration: TextDecoration
  color?: string
}

export interface BgEnhance {
  brightness: number // -100..100
  contrast: number // -100..100
  saturation: number // -100..100
  gamma: number // -100..100
  red: number // -100..100
  green: number // -100..100
  blue: number // -100..100
}

export interface BgEffects {
  blur: number // 0..100
  sketch: number // 0..100
  vignette: number // 0..100
  transparency: number // 0..100
}

export interface BoxPlateStyle {
  background: string // CSS background (solid or linear-gradient(...))
  borderThick: number
  borderColor: string // #AARRGGBB
  borderRadius: number
  paddingX: number
  paddingY: number
}

export interface MediaAsset {
  id: string // stored filename e.g. "ab12cd34.mp4"
  name: string // original basename
  kind: 'image' | 'video'
  url: string // http://127.0.0.1:<port>/media/<id>
  thumbUrl: string // image url or poster jpg url
  storedPath: string
  mime: string
  transcoded?: boolean
}

export interface ThemeConfig {
  id: string
  name: string
  isLowerThird?: boolean
  background: BackgroundMode
  bgColor: string // #AARRGGBB
  bgPicPath: string
  bgVidPath: string
  bgPicUrl?: string
  bgVidUrl?: string
  bgVidPosterUrl?: string
  bgVidSpeed: number
  bgVidStart?: number // trim start timestamp in seconds (default 0)
  bgVidEnd?: number // trim end timestamp in seconds (undefined/0 = full duration)
  bgVidPaused?: boolean // freeze background video on current frame
  bgVidDuration?: number // cached total video duration in seconds
  bgAniColor1: string
  bgAniColor2: string
  bgAniColor3: string
  bgAniColor4: string
  bgAniSpeed: number
  bgNdiSource: string
  bgBorderThick: number
  bgBorderRadius: number
  bgBorderColor: string
  enhance: BgEnhance
  effects: BgEffects
  symmetricalLayout: boolean
  symRefUp: boolean
  layMargin: number // %
  layProp: number // % height for reference when symmetrical
  refBox: BoxRect
  verseBox: BoxRect
  refBoxStyle?: BoxPlateStyle
  verseBoxStyle?: BoxPlateStyle
  refStyle: TextStyle
  verseStyle: TextStyle
  wocStyle: WordsOfChristStyle
}

export interface AspectConfig {
  addAcronym: boolean
  refAllBooks: boolean
  mergeRefVer: boolean
  showVersionTag: boolean
  dualGapPct: number // 0..15 % vertical blank gap between Primary & Secondary
  secondaryScalePct: number // 60..100 % Secondary max cap relative to Primary
  lineHeight: number // 1.15..1.50 Indic-safe line height
  highlightWords: boolean
  highlightColor: string
  wordsOfChrist: boolean
  multiPartVer: boolean
  joinVerses: boolean
  maxPartLength: number
  endHyphen: boolean
  verseSeparator: string
  textForm: string // tokens: Ⓑ Ⓒ Ⓥ Ⓢ Ⓣ ⏎
}

export interface CopyrightConfig {
  duration: number // seconds, 0 = off
  box: BoxRect
  style: TextStyle
}

export interface TransitionsConfig {
  startEffect: TransitionEffect
  startDuration: number
  advEffect: TransitionEffect
  advDuration: number
  endEffect: TransitionEffect
  endDuration: number
}

export interface DisplayConfig {
  id: 1 | 2 | 3 | 4
  source: DisplaySource
  sameBibAsDisplay1: boolean
  version: string
  themeId: string // '' = global active theme
  winEnabled: boolean
  screenIndex: number
  screenId?: number
  aspectMode?: DisplayAspectMode
  outputResolution?: 'auto' | '1080p' | '1440p'
  coverage: DisplayCoverage
  left: number
  top: number
  width: number
  height: number
  ndiEnabled: boolean
  ndiFps: number // 10..60
  ndiAlpha: boolean
  dataEnabled: boolean
  dataFolder: string
  mergeRef: boolean
  textForm: string
  obsEnabled: boolean
}

export interface AutoPlayConfig {
  database: string
  topic: string
  timeSeconds: number
  loop: boolean
  shuffle: boolean
  startUp: boolean
  transitionEffect: TransitionEffect
  transitionDuration: number
  themeId: string // '' or 'RANDOM' or theme id
  lowerThirdOnly: boolean
  blankSlideBetweenChapters: boolean
  mergeRef: boolean
  textForm: string
  lineWidth: number
  lineColor: string
  versions: string[]
}

export interface SkinColors {
  name: string
  col1: string // header
  col2: string // upper
  col3: string // lower
  col4: string // footer
  col5: string // border
}

export interface PanelRect {
  id: PanelId
  visible: boolean
  x: number
  y: number
  w: number
  h: number
  zIndex: number
}

export type PanelId =
  | 'ref'
  | 'brw'
  | 'ctl'
  | 'mon'
  | 'prg'
  | 'src'
  | 'hst'
  | 'opt'
  | 'ply'
  | 'voice'

export type VoiceEngineProfile =
  | 'auto'
  | 'rtx5080-best'
  | 'ultra-rtx5080'
  | 'fast-dual'
  | 'dev-4gb'
  | 'whisper-turbo'
  | 'tamil-qwen3'
  | 'indic-conformer'
  | 'cpu'

export type VoiceLanguageMode = 'auto' | 'ta' | 'en'
export type VoiceTriggerMode = 'instant' | 'preview' | 'ptt'

export interface CustomBookAlias {
  phrase: string
  bookId: number // 1..66
}

export interface VoiceConfig {
  enabled: boolean
  profile: VoiceEngineProfile
  languageMode: VoiceLanguageMode
  triggerMode: VoiceTriggerMode
  confidenceThreshold: number // 0..1
  cooldownMs: number
  pttHotkey: string // e.g. 'F11' or 'Ctrl+Space'
  inputKind: 'mic' | 'ndi'
  micDeviceId: string
  ndiAudioSource: string
  enableQuoteFallback: boolean
  enableConsensusVoter: boolean
  enableRescueSlm?: boolean
  rawMicAudio?: boolean
  autoStartWorker: boolean
  globalHotkey?: boolean
  pauseOnManualClick?: boolean
  customKeyterms: string[]
  customAliases?: CustomBookAlias[]
}

export interface NdiMonConfig {
  ndiSource: string
  bandwidth: 'highest' | 'lowest' | 'audioOnly'
  volume: number // 0..1
  displayScreen: string
  width: number
  height: number
  left: number
  top: number
  onTop: boolean
  stretch: 'Uniform' | 'Fill' | 'UniformToFill' | 'None'
  guidelines: 'None' | 'Thirds' | 'Safe' | 'Crosshair'
  lockSizePosition: boolean
  hideMouse: boolean
  autoRun: boolean
}

export interface AppConfig {
  profile: string
  language: 'en' | 'ta'
  offlineMode: boolean
  graphicsAcceleration: boolean
  updateCheck: boolean
  autoDownloadUpdates?: boolean
  autoRun: boolean
  alwaysOnTop: boolean
  nightMode: boolean
  appFontSize: number
  uiScaleMode?: 'auto' | 'manual'
  uiScalePct?: number
  tooltips: boolean
  brwFullChapter: boolean
  brwAbcBooks: boolean
  brwColorBooks?: boolean
  brwFontName: string
  brwFontSize: number
  brwCustomCss: string
  thumbArrange: 'grid' | 'horizontal' | 'vertical'
  thumbSize: number
  skin: SkinColors
  activeVersions: string[] // up to 5
  activeThemeId: string
  aspect: AspectConfig
  copyright: CopyrightConfig
  transitions: TransitionsConfig
  displays: [DisplayConfig, DisplayConfig, DisplayConfig, DisplayConfig]
  autoPlay: AutoPlayConfig
  voice: VoiceConfig
  ndiMon: NdiMonConfig
  panels: Record<PanelId, PanelRect>
  windowBounds: { width: number; height: number; x?: number; y?: number; isMaximized?: boolean }
  obsPort: number
  obsAllowLan?: boolean
  uiLayoutVersion?: number
  themesMigrationVersion?: number
  lastRef: VerseRef
  dataOutputDir: string
}

export interface SlidePayload {
  displayId: 1 | 2 | 3 | 4
  visible: boolean
  frozen: boolean
  blankOnly: boolean
  transitionStage: 'start' | 'advance' | 'end' | 'none'
  transitionEffect: TransitionEffect
  transitionDuration: number
  theme: ThemeConfig
  aspect: AspectConfig
  copyright: CopyrightConfig
  copyrightText?: string
  showCopyright: boolean
  referenceText: string
  scriptureLines: Array<{
    version: string
    label: string
    text: string
  }>
  partIndex: number
  partCount: number
  highlightText: string
  progressRatio?: number // 0..1 autoplay progress line
  progressLineWidth?: number
  progressLineColor?: string
  rawRef: VerseRef | null
  isPreview?: boolean
  canvasWidth?: number
  canvasHeight?: number
  timestamp: number
}

export interface AutoPlayTick {
  state: 'stopped' | 'playing' | 'paused'
  index: number
  progress: number
}

export interface MediaStatusEvent {
  stage: 'copying' | 'transcoding' | 'done' | 'error'
  name: string
  progress?: number
  message?: string
}

export interface ProgramItem {
  id: string
  ref: VerseRef
  label?: string
}

export interface HistoryItem {
  ref: VerseRef
  shownAt: number
  label: string
}

export interface VoiceStatus {
  workerState: 'stopped' | 'starting' | 'ready' | 'error' | 'missing-env'
  listening: boolean
  gpuName: string
  computeCap: string
  vramTotalMb: number
  vramUsedMb: number
  vramPct?: number
  gpuUtilPct?: number
  gpuThrottled?: boolean
  activeProfile: string
  loadedEngines: string[]
  lastTranscriptEn: string
  lastTranscriptTa: string
  lastMatch: (ParsedReference & { engine?: string }) | null
  quoteCandidates: SearchResult[]
  vadMs: number
  asrMs: number
  parseMs: number
  error?: string
}

export interface NdiStatus {
  runtimeFound: boolean
  runtimeVersion: string | null
  runtimeDir: string | null
  bridgeRunning: boolean
  pipeConnected?: boolean
  framesSent?: number
  lastFrameSize?: string
  sources: string[]
  activeSenders: Record<number, { name: string; fps: number; onProgram: boolean; onPreview: boolean; framesSent?: number; actualFps?: number }>
  error?: string
}

export interface ScreenInfo {
  index: number
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  primary: boolean
  physicalSize: { width: number; height: number }
  scaleFactor: number
  aspectLabel: string
  internal?: boolean
  frequency?: number
}

export interface UpdateStatus {
  state: 'idle' | 'dev' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error'
  currentVersion: string
  latestVersion?: string
  percent?: number
  bytesPerSecond?: number
  message?: string
  error?: string
}

export interface LiveState {
  previewRef: VerseRef
  liveRef: VerseRef
  visible: boolean
  frozen: boolean
  monitorMode: 'live' | 'preview'
  partIndex: number
  partCount: number
  selectedHighlight: string
  program: ProgramItem[]
  history: HistoryItem[]
  verseList: VerseRef[]
  autoPlayState: 'stopped' | 'playing' | 'paused'
  autoPlayIndex: number
  autoPlayProgress: number // 0..1
  displaySlides: Record<1 | 2 | 3 | 4, SlidePayload>
  previewSlide: SlidePayload
  ndiStatus: NdiStatus
  voiceStatus: VoiceStatus
  updateStatus?: UpdateStatus
  obsUrlBase: string
  instanceNumber: number
  linkedToPrimary: boolean
  screens?: ScreenInfo[]
  programIndex?: number
  globalHotkeyActive?: boolean
  hotkeyError?: string
}

export interface VerseDbEntry {
  id: number
  databaseName: string
  topic: string
  ref: VerseRef
  note?: string
}

export interface SetupProgressEvent {
  task: 'ndi' | 'voice'
  step: string
  pct: number
  msg: string
  done?: boolean
  error?: string
}

export interface SystemReadiness {
  ndiRuntime: { ok: boolean; version: string | null; dir: string | null }
  ndiBridge: { ok: boolean; path: string | null }
  ffmpeg: { ok: boolean; path: string | null; bundled: boolean }
  voiceVenv: { ok: boolean; pythonPath: string | null }
  voiceModels: { ok: boolean; dir: string; installed: string[]; duplicateCacheMb?: number }
  freeDiskGb: number
}
