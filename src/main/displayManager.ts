import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, screen } from 'electron'
import type {
  AppConfig,
  AutoPlayConfig,
  AutoPlayTick,
  DisplayConfig,
  LiveState,
  ScreenInfo,
  SlidePayload,
  ThemeConfig,
  TransitionEffect,
  VerseRef
} from '@shared/types'
import { formatRefLabel } from '@shared/books'
import { argbToOpaqueHex, isThemeBackgroundOpaque } from '@shared/defaults'
import { buildScreenInfo, computeCanvasSize, resolveTargetDisplay } from '@shared/displayUtils'
import { applyTextForm, formatReferenceHeader, joinVersesText, splitScriptureParts } from '@shared/textFormatter'
import type { ConfigStore } from './configStore'
import type { BibleDatabase } from './bibleDb'
import type { MediaManager } from './mediaManager'
import type { NdiManager } from './ndiManager'
import type { ObsOverlayServer } from './obsServer'
import { writeDataPng, writeDataXml } from './dataOutput'
import { hardenWebContents } from './security'

const ALL_TRANSITIONS: TransitionEffect[] = [
  'Fade', 'SlideLeft', 'SlideRight', 'SlideUp', 'SlideDown', 'Zoom', 'Stretch', 'FlipX', 'FlipY', 'Ripple', 'Blur', 'Wipe'
]

export class DisplayManager {
  public previewRef: VerseRef
  public liveRef: VerseRef
  public visible = false
  public frozen = false
  public monitorMode: 'live' | 'preview' = 'preview'
  public partIndex = 0
  public partCount = 1
  public programIndex = 0
  public selectedHighlight = ''
  public autoPlayState: 'stopped' | 'playing' | 'paused' = 'stopped'
  public autoPlayIndex = 0
  public autoPlayProgress = 0
  private autoPlayTimer: NodeJS.Timeout | null = null
  private autoPlayTickAt = 0
  private autoPlayCurrentTheme: ThemeConfig | null = null
  private autoPlayCurrentBlank = false
  private pendingNextIdx: number | null = null
  private readonly displayWindows = new Map<number, BrowserWindow>()
  private readonly offscreenWindows = new Map<number, BrowserWindow>()
  private readonly lastNdiPaintAt = new Map<number, number>()
  private readonly lastDataPngAt = new Map<number, number>()
  private readonly displayOpacityCache = new Map<number, boolean>()
  private readonly displayWindowTargets = new Map<number, { bounds: { x: number; y: number; width: number; height: number }; onPrimary: boolean }>()
  private readonly pendingRevealTimers = new Map<number, NodeJS.Timeout>()
  private readonly revealedDisplayIds = new Set<number>()
  private readonly pendingOffscreenInvalidateTimers = new Map<number, NodeJS.Timeout>()
  private readonly pendingDataPngTimers = new Map<number, NodeJS.Timeout>()
  private slideSeq = 0
  private isShuttingDown = false
  private showCopyrightUntil = 0
  private latestSlides!: Record<1 | 2 | 3 | 4, SlidePayload>
  private latestPreviewSlide!: SlidePayload
  private screenSyncTimer: NodeJS.Timeout | null = null
  private readonly screenListener = () => {
    if (this.screenSyncTimer) clearTimeout(this.screenSyncTimer)
    this.screenSyncTimer = setTimeout(() => {
      this.screenSyncTimer = null
      this.syncDisplayOutputs()
      this.pushUpdate('none')
    }, 150)
  }

  constructor(
    private store: ConfigStore,
    private db: BibleDatabase,
    private media: MediaManager,
    private ndi: NdiManager,
    private obs: ObsOverlayServer,
    private getVoiceStatus: () => LiveState['voiceStatus'],
    private instanceNumber: number,
    private onStateChanged: (state: LiveState) => void,
    private onAutoPlayTick?: (tick: AutoPlayTick) => void,
    private onConfigChanged?: (cfg: AppConfig) => void,
    private getHotkeyMeta?: () => { active: boolean; error?: string },
    private onManualNav?: () => void,
    private getUpdateStatus?: () => LiveState['updateStatus']
  ) {
    this.previewRef = { ...store.config.lastRef }
    this.liveRef = { ...store.config.lastRef }
    this.latestSlides = this.buildAllSlides('none')
    this.latestPreviewSlide = this.buildPreviewSlide()
    screen.on('display-added', this.screenListener)
    screen.on('display-removed', this.screenListener)
    screen.on('display-metrics-changed', this.screenListener)
  }

  private getThemeById(id: string): ThemeConfig {
    const raw =
      this.store.themes.find((t) => t.id === id) ||
      this.store.themes.find((t) => t.id === this.store.config.activeThemeId) ||
      this.store.themes[0]
    return this.media.resolveThemeUrls(raw)
  }

  private pickTransition(eff: TransitionEffect): TransitionEffect {
    if (eff === 'Random') {
      return ALL_TRANSITIONS[Math.floor(Math.random() * ALL_TRANSITIONS.length)]
    }
    return eff
  }

  public getScreens(): ScreenInfo[] {
    const primaryId = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d, i) => buildScreenInfo(d, i, primaryId))
  }

  public getCanvasSizeForDisplay(
    disp: DisplayConfig,
    opts?: { forBroadcast?: boolean }
  ): { width: number; height: number } {
    const displays = screen.getAllDisplays()
    const primaryId = screen.getPrimaryDisplay().id
    const { display: target } = resolveTargetDisplay(disp, displays, primaryId)
    const theme = this.getThemeById(disp.themeId || this.store.config.activeThemeId)
    const sf = target?.scaleFactor && target.scaleFactor > 0 ? target.scaleFactor : 1
    const targetPhysicalSize = target
      ? { width: Math.round(target.bounds.width * sf), height: Math.round(target.bounds.height * sf) }
      : undefined
    return computeCanvasSize(disp.aspectMode, target?.bounds, disp.coverage, {
      forBroadcast: opts?.forBroadcast,
      isLowerThirdTheme: Boolean(theme.isLowerThird),
      customSize: { width: disp.width, height: disp.height },
      targetPhysicalSize,
      outputResolution: disp.outputResolution
    })
  }

  private withBroadcastCanvas(disp: DisplayConfig, slide: SlidePayload): SlidePayload {
    const bSize = this.getCanvasSizeForDisplay(disp, { forBroadcast: true })
    if (slide.canvasWidth === bSize.width && slide.canvasHeight === bSize.height) return slide
    return { ...slide, canvasWidth: bSize.width, canvasHeight: bSize.height }
  }

  public getLiveState(): LiveState {
    const hk = this.getHotkeyMeta?.()
    return {
      previewRef: this.previewRef,
      liveRef: this.liveRef,
      visible: this.visible,
      frozen: this.frozen,
      monitorMode: this.monitorMode,
      partIndex: this.partIndex,
      partCount: this.partCount,
      selectedHighlight: this.selectedHighlight,
      program: this.store.program,
      programIndex: this.programIndex,
      history: this.store.history,
      verseList: this.store.verseList,
      autoPlayState: this.autoPlayState,
      autoPlayIndex: this.autoPlayIndex,
      autoPlayProgress: this.autoPlayProgress,
      displaySlides: this.latestSlides,
      previewSlide: this.latestPreviewSlide,
      ndiStatus: this.ndi.getStatus(),
      voiceStatus: this.getVoiceStatus(),
      updateStatus: this.getUpdateStatus?.(),
      obsUrlBase: this.obs.baseUrl,
      instanceNumber: this.instanceNumber,
      linkedToPrimary: false,
      screens: this.getScreens(),
      globalHotkeyActive: hk?.active ?? false,
      hotkeyError: hk?.error
    }
  }

  private buildSlideForDisplay(
    disp: DisplayConfig,
    stage: 'start' | 'advance' | 'end' | 'none',
    opts?: { forceRef?: VerseRef; forceVisible?: boolean; isPreview?: boolean; overrideThemeId?: string }
  ): SlidePayload {
    const cfg = this.store.config
    const srcRef = opts?.forceRef ?? this.liveRef
    const theme =
      !opts?.isPreview && disp.source === 'AutoPlay' && this.autoPlayCurrentTheme
        ? this.media.resolveThemeUrls(this.autoPlayCurrentTheme)
        : this.getThemeById(opts?.overrideThemeId ?? (disp.themeId || cfg.activeThemeId))

    const trCfg = cfg.transitions
    const trEff = opts?.isPreview
      ? 'None'
      : disp.source === 'AutoPlay'
        ? this.pickTransition(cfg.autoPlay.transitionEffect)
        : stage === 'start'
          ? this.pickTransition(trCfg.startEffect)
          : stage === 'end'
            ? this.pickTransition(trCfg.endEffect)
            : stage === 'advance'
              ? this.pickTransition(trCfg.advEffect)
              : 'None'
    const trDur = opts?.isPreview
      ? 0
      : disp.source === 'AutoPlay'
        ? cfg.autoPlay.transitionDuration
        : stage === 'start'
          ? trCfg.startDuration
          : stage === 'end'
            ? trCfg.endDuration
            : trCfg.advDuration

    const activeVers = cfg.activeVersions.length ? cfg.activeVersions : [this.db.listBibles()[0]?.id || 'KJV']
    // Strictly preserve user's checked selection order (Primary = index 0, Secondary = index 1)
    const displayVers =
      disp.sameBibAsDisplay1 || !disp.version
        ? [...activeVers]
        : [disp.version]
    const metas = displayVers.map((id) => this.db.getMeta(id)).filter((m): m is NonNullable<typeof m> => Boolean(m))
    const referenceText = formatReferenceHeader(srcRef, metas, cfg.aspect)

    const scriptureLines: SlidePayload['scriptureLines'] = []
    let maxParts = 1
    for (const m of metas) {
      const verses = this.db.getVerses(m.id, srcRef.book, srcRef.chapter, srcRef.verse, srcRef.endVerse)
      const joined = cfg.aspect.joinVerses
        ? joinVersesText(verses, cfg.aspect.verseSeparator, verses.length > 1)
        : verses.map((v) => v.text).join(cfg.aspect.verseSeparator === '⏎' ? '\n' : ` ${cfg.aspect.verseSeparator} `)
      let displayTxt = joined
      const effectiveMerge = disp.mergeRef || cfg.aspect.mergeRefVer
      const effectiveForm = disp.textForm || (effectiveMerge ? cfg.aspect.textForm : '')
      if (effectiveForm) {
        displayTxt = applyTextForm(effectiveForm, srcRef, joined, m.shortName, m.language)
      }
      const parts = cfg.aspect.multiPartVer
        ? splitScriptureParts(displayTxt, cfg.aspect.maxPartLength, cfg.aspect.endHyphen)
        : [displayTxt]
      maxParts = Math.max(maxParts, parts.length)
      const safeIdx = opts?.isPreview ? 0 : Math.max(0, Math.min(this.partIndex, parts.length - 1))
      scriptureLines.push({ version: m.id, label: m.shortName, text: parts[safeIdx] || '' })
    }
    if (!opts?.isPreview && disp.id === 1) {
      this.partCount = maxParts
      if (this.partIndex >= maxParts) this.partIndex = Math.max(0, maxParts - 1)
    }

    const activeVisible =
      opts?.forceVisible !== undefined
        ? opts.forceVisible
        : disp.source === 'None'
          ? false
          : disp.source === 'AutoPlay'
            ? this.autoPlayState !== 'stopped'
            : this.visible

    const copyrightText = metas.map((m) => m.copyright || m.shortName).filter(Boolean).join(' · ')

    const canvasSize = this.getCanvasSizeForDisplay(disp)

    return {
      displayId: disp.id,
      visible: activeVisible,
      frozen: opts?.isPreview ? false : this.frozen,
      blankOnly: !opts?.isPreview && disp.source === 'AutoPlay' && this.autoPlayCurrentBlank,
      transitionStage: stage,
      transitionEffect: trEff,
      transitionDuration: trDur,
      theme,
      aspect: cfg.aspect,
      copyright: cfg.copyright,
      copyrightText,
      showCopyright: !opts?.isPreview && cfg.copyright.duration > 0 && Date.now() < this.showCopyrightUntil,
      referenceText: disp.mergeRef || cfg.aspect.mergeRefVer ? '' : referenceText,
      scriptureLines,
      partIndex: opts?.isPreview ? 0 : this.partIndex,
      partCount: maxParts,
      highlightText: cfg.aspect.highlightWords ? this.selectedHighlight : '',
      progressRatio: !opts?.isPreview && disp.source === 'AutoPlay' ? this.autoPlayProgress : undefined,
      progressLineWidth: !opts?.isPreview && disp.source === 'AutoPlay' ? cfg.autoPlay.lineWidth : undefined,
      progressLineColor: !opts?.isPreview && disp.source === 'AutoPlay' ? cfg.autoPlay.lineColor : undefined,
      rawRef: srcRef,
      isPreview: Boolean(opts?.isPreview),
      canvasWidth: canvasSize.width,
      canvasHeight: canvasSize.height,
      seq: this.slideSeq,
      timestamp: Date.now()
    }
  }

  public buildPreviewSlide(displayId: 1 | 2 | 3 | 4 = 1): SlidePayload {
    const disp = this.store.config.displays[displayId - 1]
    return this.buildSlideForDisplay(disp, 'none', {
      forceRef: this.previewRef,
      forceVisible: true,
      isPreview: true
    })
  }

  /**
   * Resolves Mirror1..4 safely with cycle detection so circular mirrors never stall/corrupt.
   */
  private buildAllSlides(stage: 'start' | 'advance' | 'end' | 'none'): Record<1 | 2 | 3 | 4, SlidePayload> {
    this.slideSeq++
    const ds = this.store.config.displays
    const out = {} as Record<1 | 2 | 3 | 4, SlidePayload>
    // Pass 1: primary sources
    for (const disp of ds) {
      if (!disp.source.startsWith('Mirror')) {
        out[disp.id] = this.buildSlideForDisplay(disp, stage)
      }
    }
    // Pass 2: resolve mirrors iteratively up to 4 hops (handles chains & breaks cycles cleanly)
    const resolveMirror = (disp: DisplayConfig, visited: Set<number>): SlidePayload => {
      if (out[disp.id]) return out[disp.id]
      if (visited.has(disp.id)) {
        return this.buildSlideForDisplay({ ...disp, source: 'None' }, stage)
      }
      visited.add(disp.id)
      const mirrorId = Number(disp.source.replace('Mirror', '')) as 1 | 2 | 3 | 4
      const targetCfg = ds.find((d) => d.id === mirrorId)
      const srcSlide = targetCfg ? resolveMirror(targetCfg, visited) : undefined
      const theme = this.getThemeById(disp.themeId || this.store.config.activeThemeId)
      const cSize = this.getCanvasSizeForDisplay(disp)
      const res = srcSlide
        ? { ...srcSlide, displayId: disp.id, theme, canvasWidth: cSize.width, canvasHeight: cSize.height }
        : this.buildSlideForDisplay({ ...disp, source: 'None' }, stage)
      out[disp.id] = res
      return res
    }
    for (const disp of ds) {
      if (!out[disp.id]) resolveMirror(disp, new Set())
    }
    return out
  }

  public getSlideForDisplay(displayId: number, offscreen = false): SlidePayload | null {
    if (!Number.isInteger(displayId) || displayId < 1 || displayId > 4) return null
    const cfg = this.store.config.displays[displayId - 1]
    const slide = this.latestSlides[displayId as 1 | 2 | 3 | 4]
    if (!cfg || !slide) return null
    return offscreen ? this.withBroadcastCanvas(cfg, slide) : slide
  }

  private clearRevealTimer(displayId: number): void {
    const t = this.pendingRevealTimers.get(displayId)
    if (t) {
      clearTimeout(t)
      this.pendingRevealTimers.delete(displayId)
    }
  }

  private clearOffscreenTimers(displayId: number): void {
    const inv = this.pendingOffscreenInvalidateTimers.get(displayId)
    if (inv) {
      clearTimeout(inv)
      this.pendingOffscreenInvalidateTimers.delete(displayId)
    }
    const png = this.pendingDataPngTimers.get(displayId)
    if (png) {
      clearTimeout(png)
      this.pendingDataPngTimers.delete(displayId)
    }
  }

  private revealDisplayWindow(displayId: number): void {
    const win = this.displayWindows.get(displayId)
    const cfg = this.store.config.displays[displayId - 1]
    const target = this.displayWindowTargets.get(displayId)
    if (!win || win.isDestroyed() || !cfg || !target) return
    if (this.revealedDisplayIds.has(displayId)) return
    if (!this.isDisplaySourceVisible(cfg)) return
    this.clearRevealTimer(displayId)
    this.revealedDisplayIds.add(displayId)
    // Borderless exact-bounds topmost window avoids Windows DWM fullscreen swapchain black-outs on HDMI extenders
    win.setBounds(target.bounds)
    if (target.onPrimary) win.show()
    else win.showInactive()
    const actual = win.getBounds()
    if (
      actual.x !== target.bounds.x ||
      actual.y !== target.bounds.y ||
      actual.width !== target.bounds.width ||
      actual.height !== target.bounds.height
    ) {
      win.setBounds(target.bounds)
    }
    win.setAlwaysOnTop(true, 'screen-saver')
    win.webContents.invalidate()
  }

  public handleOutputReady(displayId: number, _seq?: number): void {
    if (!Number.isInteger(displayId) || displayId < 1 || displayId > 4) return
    this.revealDisplayWindow(displayId)
  }

  public handleSlidePainted(displayId: number, seq?: number): void {
    if (!Number.isInteger(displayId) || displayId < 1 || displayId > 4) return
    const cfg = this.store.config.displays[displayId - 1]
    const off = this.offscreenWindows.get(displayId)
    if (!cfg || !off || off.isDestroyed()) return
    const curSeq = this.latestSlides[displayId as 1 | 2 | 3 | 4]?.seq
    if (seq !== undefined && curSeq !== undefined && seq < curSeq) return
    const inv = this.pendingOffscreenInvalidateTimers.get(displayId)
    if (inv) {
      clearTimeout(inv)
      this.pendingOffscreenInvalidateTimers.delete(displayId)
    }
    off.webContents.invalidate()
    if (cfg.dataEnabled && !cfg.ndiEnabled) {
      const prevPng = this.pendingDataPngTimers.get(displayId)
      if (prevPng) clearTimeout(prevPng)
      const timer = setTimeout(() => {
        this.pendingDataPngTimers.delete(displayId)
        if (!off.isDestroyed()) {
          off.webContents.capturePage().then((img) => {
            try { writeDataPng(cfg.dataFolder || this.store.dataOutputDir, cfg.id, img.toPNG()) } catch {}
          }).catch(() => {})
        }
      }, 40)
      this.pendingDataPngTimers.set(displayId, timer)
    }
  }

  public pushUpdate(stage: 'start' | 'advance' | 'end' | 'none' = 'advance'): void {
    this.latestSlides = this.buildAllSlides(stage)
    this.latestPreviewSlide = this.buildPreviewSlide(1)
    for (const disp of this.store.config.displays) {
      const slide = this.latestSlides[disp.id]
      const broadcastSlide = this.withBroadcastCanvas(disp, slide)
      const win = this.displayWindows.get(disp.id)
      if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
        win.webContents.send('slide:update', slide)
      }
      const off = this.offscreenWindows.get(disp.id)
      if (off && !off.isDestroyed() && !off.webContents.isLoading()) {
        off.webContents.send('slide:update', broadcastSlide)
        // Primary invalidate runs from handleSlidePainted() once React renders & fits the verse;
        // keep a 150ms safety fallback so static/delayed paints still flush to NDI/Data outputs.
        this.clearOffscreenTimers(disp.id)
        const invTimer = setTimeout(() => {
          this.pendingOffscreenInvalidateTimers.delete(disp.id)
          if (!off.isDestroyed()) {
            off.webContents.invalidate()
            if (disp.dataEnabled && !disp.ndiEnabled) {
              off.webContents.capturePage().then((img) => {
                try { writeDataPng(disp.dataFolder || this.store.dataOutputDir, disp.id, img.toPNG()) } catch {}
              }).catch(() => {})
            }
          }
        }, 150)
        this.pendingOffscreenInvalidateTimers.set(disp.id, invTimer)
      }
      if (disp.obsEnabled) this.obs.broadcast(broadcastSlide)
      if (disp.dataEnabled) {
        const folder = disp.dataFolder || this.store.dataOutputDir
        try { writeDataXml(folder, slide) } catch (err) { console.warn('[dataOutput] xml error', err) }
      }
    }
    this.onStateChanged(this.getLiveState())
  }

  public simulateTransition(stage: 'start' | 'advance' | 'end'): void {
    const wasVisible = this.visible
    if (stage === 'end') {
      this.visible = false
      this.pushUpdate('end')
      setTimeout(() => {
        this.visible = wasVisible
        this.pushUpdate('none')
      }, Math.max(300, this.store.config.transitions.endDuration * 1000 + 150))
      return
    }
    this.visible = true
    this.pushUpdate(stage)
  }

  public setMonitorMode(mode: 'live' | 'preview'): void {
    this.monitorMode = mode
    this.latestPreviewSlide = this.buildPreviewSlide(1)
    this.onStateChanged(this.getLiveState())
  }

  public setPreview(ref: VerseRef, source: 'manual' | 'voice' = 'manual'): void {
    if (source === 'manual') this.onManualNav?.()
    this.previewRef = { ...ref }
    this.store.config.lastRef = { ...ref }
    this.store.saveConfig()
    this.latestPreviewSlide = this.buildPreviewSlide(1)
    this.onStateChanged(this.getLiveState())
  }

  public showLive(ref?: VerseRef, part = 0, source: 'manual' | 'voice' = 'manual'): void {
    if (source === 'manual') this.onManualNav?.()
    const wasVisible = this.visible
    this.frozen = false
    if (ref) {
      this.previewRef = { ...ref }
      this.liveRef = { ...ref }
      this.store.config.lastRef = { ...ref }
      this.store.saveConfig()
      this.addHistory(ref)
    } else {
      this.liveRef = { ...this.previewRef }
      this.addHistory(this.liveRef)
    }
    this.partIndex = part
    this.visible = true
    if (this.store.config.copyright.duration > 0) {
      this.showCopyrightUntil = Date.now() + this.store.config.copyright.duration * 1000
    }
    this.pushUpdate(wasVisible ? 'advance' : 'start')
    if (!wasVisible) this.syncDisplayOutputs()
  }

  public toggleShowFreeze(): void {
    this.onManualNav?.()
    if (!this.visible) {
      this.showLive(this.previewRef, 0, 'manual')
    } else if (!this.frozen) {
      this.frozen = true
      this.pushUpdate('none')
    } else {
      this.frozen = false
      this.showLive(this.previewRef, 0, 'manual')
    }
  }

  public freezeVerse(ref: VerseRef): void {
    this.onManualNav?.()
    const isSameLive =
      this.visible &&
      this.liveRef.book === ref.book &&
      this.liveRef.chapter === ref.chapter &&
      this.liveRef.verse === ref.verse &&
      (this.liveRef.endVerse || this.liveRef.verse) === (ref.endVerse || ref.verse)

    if (isSameLive) {
      this.frozen = !this.frozen
      this.pushUpdate('none')
      return
    }

    const wasVisible = this.visible
    this.previewRef = { ...ref }
    this.liveRef = { ...ref }
    this.store.config.lastRef = { ...ref }
    this.store.saveConfig()
    this.addHistory(ref)
    this.partIndex = 0
    this.visible = true
    this.frozen = true
    if (this.store.config.copyright.duration > 0) {
      this.showCopyrightUntil = Date.now() + this.store.config.copyright.duration * 1000
    }
    this.pushUpdate(wasVisible ? 'advance' : 'start')
    if (!wasVisible) this.syncDisplayOutputs()
  }

  public hideLive(): void {
    this.onManualNav?.()
    this.visible = false
    this.frozen = false
    if (this.autoPlayState !== 'stopped') {
      this.stopAutoPlay()
      return
    }
    this.pushUpdate('end')
    this.closeHiddenDisplayWindows()
  }

  public setPart(delta: number): void {
    this.onManualNav?.()
    const next = Math.max(0, Math.min(this.partCount - 1, this.partIndex + delta))
    if (next !== this.partIndex) {
      this.partIndex = next
      this.pushUpdate('advance')
    }
  }

  public resendOffscreenFrames(): void {
    for (const cfg of this.store.config.displays) {
      if (!cfg.ndiEnabled) continue
      const off = this.offscreenWindows.get(cfg.id)
      if (!off || off.isDestroyed()) continue
      off.webContents.invalidate()
      off.webContents.capturePage().then((img) => {
        const dCfg = this.store.config.displays[cfg.id - 1]
        if (!dCfg.ndiEnabled) return
        const sz = img.getSize()
        if (sz.width >= 2 && sz.height >= 2) {
          const theme = this.getThemeById(dCfg.themeId || this.store.config.activeThemeId)
          const effectiveAlpha = dCfg.ndiAlpha && !isThemeBackgroundOpaque(theme)
          this.lastNdiPaintAt.set(cfg.id, performance.now())
          this.ndi.sendFrame(cfg.id, sz.width, sz.height, dCfg.ndiFps, img.toBitmap(), effectiveAlpha)
        }
      }).catch(() => {})
    }
  }

  public forwardNdiFrame(msg: unknown): void {
    for (const w of this.displayWindows.values()) {
      if (!w.isDestroyed()) w.webContents.send('ndi:frame', msg)
    }
    for (const w of this.offscreenWindows.values()) {
      if (!w.isDestroyed()) w.webContents.send('ndi:frame', msg)
    }
  }

  public toggleDisplayFullscreen(displayId: 1 | 2 | 3 | 4): boolean {
    const idx = displayId - 1
    const cur = this.store.config.displays[idx]
    const nextWin = !cur.winEnabled
    const screens = screen.getAllDisplays()
    const primaryId = screen.getPrimaryDisplay().id
    const { index: targetIdx, display: target } = resolveTargetDisplay(cur, screens, primaryId)
    const nextDisplays = this.store.config.displays.map((d, i) =>
      i === idx
        ? { ...d, winEnabled: nextWin, coverage: cur.coverage || ('Full Screen' as const), screenIndex: targetIdx, screenId: target?.id }
        : d
    ) as typeof this.store.config.displays
    const saved = this.store.saveConfig({ displays: nextDisplays })
    if (nextWin && !this.visible) {
      this.visible = true
      this.liveRef = { ...this.previewRef }
    }
    this.syncDisplayOutputs()
    this.pushUpdate(nextWin ? 'start' : 'none')
    this.onConfigChanged?.(saved)
    return nextWin
  }

  public closeDisplayWindow(displayId: number): void {
    const w = this.displayWindows.get(displayId)
    this.displayWindows.delete(displayId)
    this.displayOpacityCache.delete(displayId)
    this.displayWindowTargets.delete(displayId)
    this.revealedDisplayIds.delete(displayId)
    this.clearRevealTimer(displayId)
    if (w && !w.isDestroyed()) w.close()
    const nextDisplays = this.store.config.displays.map((d) =>
      d.id === displayId ? { ...d, winEnabled: false } : d
    ) as typeof this.store.config.displays
    const saved = this.store.saveConfig({ displays: nextDisplays })
    this.onConfigChanged?.(saved)
    this.onStateChanged(this.getLiveState())
  }

  public async captureSlidePng(displayId: 1 | 2 | 3 | 4): Promise<Buffer> {
    const existingOff = this.offscreenWindows.get(displayId)
    if (existingOff && !existingOff.isDestroyed()) {
      const img = await existingOff.webContents.capturePage()
      return img.toPNG()
    }
    const disp = this.store.config.displays[displayId - 1]
    const slide = this.withBroadcastCanvas(disp, this.latestSlides[displayId] || this.buildPreviewSlide(displayId))
    const cw = slide.canvasWidth || 1920
    const ch = slide.canvasHeight || 1080
    const displays = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay()
    const { display: target } = resolveTargetDisplay(disp, displays, primary.id)
    const sf = (target?.scaleFactor && target.scaleFactor > 0 ? target.scaleFactor : primary.scaleFactor) || 1
    const offW = Math.max(320, Math.round(cw / sf))
    const offH = Math.max(240, Math.round(ch / sf))
    const win = new BrowserWindow({
      width: offW,
      height: offH,
      show: false,
      frame: false,
      transparent: true,
      useContentSize: true,
      enableLargerThanScreen: true,
      webPreferences: {
        preload: path.join(__dirname, '../preload/output.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        offscreen: true,
        backgroundThrottling: false
      }
    })
    hardenWebContents(win.webContents, `captureSlidePng-${displayId}`, process.env.ELECTRON_RENDERER_URL)
    try {
      win.setContentSize(offW, offH)
      const loaded = new Promise<void>((resolve) => {
        win.webContents.once('did-finish-load', () => resolve())
      })
      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/output.html?display=${displayId}&offscreen=1&capture=1`)
      } else {
        void win.loadFile(path.join(__dirname, '../renderer/output.html'), { query: { display: String(displayId), offscreen: '1', capture: '1' } })
      }
      await loaded
      win.webContents.send('slide:update', {
        ...slide,
        visible: true,
        transitionEffect: 'None',
        transitionDuration: 0,
        seq: Number.MAX_SAFE_INTEGER
      })
      // Wait for fonts + decoded images + two animation frames
      await win.webContents.executeJavaScript(`(async () => {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const imgs = [...document.images];
        await Promise.all(imgs.map(i => i.complete ? null : new Promise(r => { i.onload = r; i.onerror = r; })));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`).catch(() => {})
      await new Promise((r) => setTimeout(r, 80))
      const img = await win.webContents.capturePage()
      return img.toPNG()
    } finally {
      if (!win.isDestroyed()) win.close()
    }
  }

  private addHistory(ref: VerseRef): void {
    const ver = ref.version || this.store.config.activeVersions[0] || 'KJV'
    const label = formatRefLabel(ref.book, ref.chapter, ref.verse, ref.endVerse, this.store.config.language, ver)
    const filtered = this.store.history.filter(
      (h) => !(h.ref.book === ref.book && h.ref.chapter === ref.chapter && h.ref.verse === ref.verse && h.ref.endVerse === ref.endVerse)
    )
    this.store.history = [{ ref: { ...ref }, shownAt: Date.now(), label }, ...filtered].slice(0, 150)
    this.store.saveSession()
  }

  private isDisplaySourceVisible(disp: DisplayConfig, visited = new Set<number>()): boolean {
    if (visited.has(disp.id)) return false
    visited.add(disp.id)
    if (disp.source === 'None') return false
    if (disp.source === 'AutoPlay') return this.autoPlayState !== 'stopped'
    if (disp.source.startsWith('Mirror')) {
      const mirrorId = Number(disp.source.replace('Mirror', '')) as 1 | 2 | 3 | 4
      const targetCfg = this.store.config.displays.find((d) => d.id === mirrorId)
      return targetCfg ? this.isDisplaySourceVisible(targetCfg, visited) : false
    }
    return this.visible
  }

  private closeDisplayWindowSilently(displayId: number): void {
    const w = this.displayWindows.get(displayId)
    this.displayWindows.delete(displayId)
    this.displayOpacityCache.delete(displayId)
    this.displayWindowTargets.delete(displayId)
    this.revealedDisplayIds.delete(displayId)
    this.clearRevealTimer(displayId)
    if (w && !w.isDestroyed()) w.close()
  }

  private closeHiddenDisplayWindows(): void {
    for (const cfg of this.store.config.displays) {
      if (this.displayWindows.has(cfg.id) && !this.isDisplaySourceVisible(cfg)) {
        this.closeDisplayWindowSilently(cfg.id)
      }
    }
  }

  // ── Display & Offscreen NDI Window Management ──────────────────────────────
  public syncDisplayOutputs(): void {
    const displays = screen.getAllDisplays()
    const primaryId = screen.getPrimaryDisplay().id

    for (const cfg of this.store.config.displays) {
      const theme = this.getThemeById(cfg.themeId || this.store.config.activeThemeId)
      const isFullscreen = cfg.coverage === 'Full Screen'
      const useTransparent = !isFullscreen || !isThemeBackgroundOpaque(theme)

      // Physical Display Window
      const existing = this.displayWindows.get(cfg.id)
      if (cfg.winEnabled && this.isDisplaySourceVisible(cfg)) {
        const { display: target } = resolveTargetDisplay(cfg, displays, primaryId)
        if (!target) continue
        const wantsSecondary =
          (typeof cfg.screenId === 'number' && cfg.screenId !== primaryId) ||
          (cfg.screenId === undefined && cfg.screenIndex > 0)
        if (wantsSecondary && target.id === primaryId) {
          // Keep winEnabled: true persisted, but avoid covering the primary screen while the secondary monitor is disconnected
          if (existing) {
            this.displayWindows.delete(cfg.id)
            this.displayOpacityCache.delete(cfg.id)
            if (!existing.isDestroyed()) existing.close()
          }
          continue
        }
        const onPrimary = target.id === primaryId
        const bounds = this.computeDisplayBounds(cfg, target.bounds, Boolean(theme.isLowerThird))
        const prevTrans = this.displayOpacityCache.get(cfg.id)
        this.displayWindowTargets.set(cfg.id, { bounds, onPrimary })
        if (!existing || existing.isDestroyed() || prevTrans !== useTransparent) {
          if (existing) {
            this.closeDisplayWindowSilently(cfg.id)
            this.displayWindowTargets.set(cfg.id, { bounds, onPrimary })
          }
          const w = this.createOutputWindow(cfg, bounds, false, useTransparent, isFullscreen, onPrimary, theme)
          this.displayWindows.set(cfg.id, w)
          this.displayOpacityCache.set(cfg.id, useTransparent)
        } else if (this.revealedDisplayIds.has(cfg.id)) {
          existing.setBounds(bounds)
          const actual = existing.getBounds()
          if (actual.width !== bounds.width || actual.height !== bounds.height || actual.x !== bounds.x || actual.y !== bounds.y) {
            existing.setBounds(bounds)
          }
          existing.setAlwaysOnTop(true, 'screen-saver')
        }
      } else if (existing) {
        this.closeDisplayWindowSilently(cfg.id)
      }

      // Offscreen NDI / PNG capture window (DPI-compensated to exact target canvas size)
      const needOffscreen = cfg.ndiEnabled || cfg.dataEnabled
      const offFps = cfg.ndiEnabled ? Math.max(10, Math.min(60, cfg.ndiFps)) : 2
      const { display: offTarget } = resolveTargetDisplay(cfg, displays, primaryId)
      const sf = (offTarget?.scaleFactor && offTarget.scaleFactor > 0 ? offTarget.scaleFactor : screen.getPrimaryDisplay().scaleFactor) || 1
      const bCanvas = this.getCanvasSizeForDisplay(cfg, { forBroadcast: true })
      const offW = Math.max(320, Math.round(bCanvas.width / sf))
      const offH = Math.max(240, Math.round(bCanvas.height / sf))
      const off = this.offscreenWindows.get(cfg.id)
      if (needOffscreen) {
        if (!off || off.isDestroyed()) {
          // Keep offscreen windows permanently transparent (matches v1.1.6 stability: no destroy/recreate churn on theme switch,
          // no black startup/hidden frames; opaque Video/Picture/Animation themes still send BGRX via effectiveAlpha=false!)
          const w = this.createOutputWindow(cfg, { x: 0, y: 0, width: offW, height: offH }, true, true, false, false, theme)
          w.webContents.setFrameRate(offFps)
          this.offscreenWindows.set(cfg.id, w)
        } else {
          off.setContentSize(offW, offH)
          off.webContents.setFrameRate(offFps)
        }
      } else if (off) {
        this.clearOffscreenTimers(cfg.id)
        if (!off.isDestroyed()) off.close()
        this.offscreenWindows.delete(cfg.id)
        this.lastNdiPaintAt.delete(cfg.id)
        this.lastDataPngAt.delete(cfg.id)
      }

      this.ndi.configureSender(cfg.id, cfg.ndiEnabled, `ScriptureShow - Display ${cfg.id}`, cfg.ndiFps)
    }
  }

  private computeDisplayBounds(
    cfg: DisplayConfig,
    scr: { x: number; y: number; width: number; height: number },
    isLowerThirdTheme = false
  ): { x: number; y: number; width: number; height: number } {
    // Keep Lower/Upper Third themes on a full-screen transparent window so % layout matches Preview 1:1
    if ((cfg.coverage === 'Lower Third' || cfg.coverage === 'Upper Third') && isLowerThirdTheme) {
      return { ...scr }
    }
    switch (cfg.coverage) {
      case 'Full Screen': return { ...scr }
      case 'Lower Third': return { x: scr.x, y: scr.y + Math.round(scr.height * 0.66), width: scr.width, height: Math.round(scr.height * 0.34) }
      case 'Upper Third': return { x: scr.x, y: scr.y, width: scr.width, height: Math.round(scr.height * 0.34) }
      case 'Left Half': return { x: scr.x, y: scr.y, width: Math.round(scr.width * 0.5), height: scr.height }
      case 'Right Half': return { x: scr.x + Math.round(scr.width * 0.5), y: scr.y, width: Math.round(scr.width * 0.5), height: scr.height }
      case 'Custom': return { x: cfg.left, y: cfg.top, width: cfg.width, height: cfg.height }
      default: return { ...scr }
    }
  }

  private createOutputWindow(
    cfg: DisplayConfig,
    bounds: { x: number; y: number; width: number; height: number },
    offscreen: boolean,
    transparent: boolean,
    _fullscreen: boolean,
    onPrimary: boolean,
    theme?: ThemeConfig
  ): BrowserWindow {
    const winIcon = !offscreen
      ? [
          path.join(process.resourcesPath || '', 'icons', 'icon.ico'),
          path.join(app.getAppPath(), 'resources', 'icons', 'icon.ico'),
          path.join(process.cwd(), 'resources', 'icons', 'icon.ico')
        ].find((p) => p && fs.existsSync(p))
      : undefined
    const bgHex = transparent
      ? '#00000000'
      : theme?.background === 'Color'
        ? argbToOpaqueHex(theme.bgColor, '#000000')
        : '#000000'
    const win = new BrowserWindow({
      ...bounds,
      icon: winIcon,
      show: false,
      frame: false,
      transparent,
      backgroundColor: bgHex,
      alwaysOnTop: !offscreen,
      skipTaskbar: !onPrimary,
      hasShadow: false,
      useContentSize: true,
      enableLargerThanScreen: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      fullscreen: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/output.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        offscreen,
        backgroundThrottling: false
      }
    })
    hardenWebContents(
      win.webContents,
      `${offscreen ? 'offscreen' : 'output'}-${cfg.id}`,
      process.env.ELECTRON_RENDERER_URL,
      () => {
        setTimeout(() => {
          this.syncDisplayOutputs()
          this.pushUpdate('none')
        }, 300)
      }
    )
    if (offscreen) {
      win.setContentSize(bounds.width, bounds.height)
    }
    if (!offscreen) {
      win.setAlwaysOnTop(true, 'screen-saver')
      win.on('closed', () => {
        if (this.displayWindows.get(cfg.id) === win) {
          this.displayWindows.delete(cfg.id)
          this.displayOpacityCache.delete(cfg.id)
          this.displayWindowTargets.delete(cfg.id)
          this.revealedDisplayIds.delete(cfg.id)
          this.clearRevealTimer(cfg.id)
          if (this.isShuttingDown) return
          const cur = this.store.config.displays[cfg.id - 1]
          if (cur.winEnabled) {
            const nextDisplays = this.store.config.displays.map((d) =>
              d.id === cfg.id ? { ...d, winEnabled: false } : d
            ) as typeof this.store.config.displays
            const saved = this.store.saveConfig({ displays: nextDisplays })
            this.onConfigChanged?.(saved)
            this.onStateChanged(this.getLiveState())
          }
        }
      })
    }
    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(
        `${process.env.ELECTRON_RENDERER_URL}/output.html?display=${cfg.id}&onPrimary=${onPrimary ? 1 : 0}&offscreen=${offscreen ? 1 : 0}`
      )
    } else {
      void win.loadFile(path.join(__dirname, '../renderer/output.html'), {
        query: { display: String(cfg.id), onPrimary: onPrimary ? '1' : '0', offscreen: offscreen ? '1' : '0' }
      })
    }
    win.webContents.once('did-finish-load', () => {
      const payload = offscreen
        ? this.withBroadcastCanvas(cfg, this.latestSlides[cfg.id])
        : this.latestSlides[cfg.id]
      win.webContents.send('slide:update', payload)
      if (offscreen) {
        win.setContentSize(bounds.width, bounds.height)
        win.webContents.invalidate()
      } else {
        // Wait for OutputApp's display:outputReady ACK (fonts + 2× rAF) so no blank/black window flashes;
        // arm a 400ms safety fallback so a slow renderer can never stay permanently hidden.
        this.clearRevealTimer(cfg.id)
        const timer = setTimeout(() => {
          this.pendingRevealTimers.delete(cfg.id)
          if (this.displayWindows.get(cfg.id) === win) {
            this.revealDisplayWindow(cfg.id)
          }
        }, 400)
        this.pendingRevealTimers.set(cfg.id, timer)
      }
    })
    if (offscreen) {
      const initialFps = cfg.ndiEnabled ? Math.max(10, Math.min(60, cfg.ndiFps)) : 2
      win.webContents.setFrameRate(initialFps)
      win.webContents.on('paint', (_ev, _dirty, image) => {
        const dCfg = this.store.config.displays[cfg.id - 1]
        const theme = this.getThemeById(dCfg.themeId || this.store.config.activeThemeId)
        const now = performance.now()
        const sz = image.getSize()
        if (dCfg.ndiEnabled && sz.width > 0 && sz.height > 0) {
          const minInterval = 1000 / Math.max(10, Math.min(60, dCfg.ndiFps))
          if (now - (this.lastNdiPaintAt.get(cfg.id) || 0) >= minInterval * 0.80) {
            this.lastNdiPaintAt.set(cfg.id, now)
            const effectiveAlpha = dCfg.ndiAlpha && !isThemeBackgroundOpaque(theme)
            this.ndi.sendFrame(cfg.id, sz.width, sz.height, dCfg.ndiFps, image.toBitmap(), effectiveAlpha)
          }
        }
        // Skip periodic 1 Hz sync image.toPNG() stalls while NDI is actively streaming Video/Animation
        const isAnimatedNdi = dCfg.ndiEnabled && (theme.background === 'Video' || theme.background === 'Animation')
        if (!isAnimatedNdi && dCfg.dataEnabled && sz.width > 0 && sz.height > 0 && now - (this.lastDataPngAt.get(cfg.id) || 0) >= 1000) {
          this.lastDataPngAt.set(cfg.id, now)
          try {
            writeDataPng(dCfg.dataFolder || this.store.dataOutputDir, cfg.id, image.toPNG())
          } catch {
            // ignore busy file error
          }
        }
      })
    }
    return win
  }

  // ── AutoPlay / Playlist Engine ─────────────────────────────────────────────
  public clampAutoPlayIndex(): void {
    const len = this.store.verseList.length
    if (!len) {
      this.autoPlayIndex = 0
      this.pendingNextIdx = null
      if (this.autoPlayState !== 'stopped') this.stopAutoPlay()
      return
    }
    if (this.autoPlayIndex >= len) this.autoPlayIndex = 0
    if (this.pendingNextIdx !== null && this.pendingNextIdx >= len) this.pendingNextIdx = null
  }

  public startAutoPlay(cfgOverride?: Partial<AutoPlayConfig>): void {
    if (cfgOverride) this.store.config.autoPlay = { ...this.store.config.autoPlay, ...cfgOverride }
    const list = this.store.verseList
    if (!list.length) return
    this.clampAutoPlayIndex()
    const wasStopped = this.autoPlayState === 'stopped'
    this.autoPlayState = 'playing'
    this.autoPlayTickAt = Date.now()
    this.autoPlayProgress = 0
    this.pendingNextIdx = null
    this.showAutoPlayItem(this.autoPlayIndex)
    if (wasStopped) this.syncDisplayOutputs()
    this.clearAutoPlayTimer()
    this.autoPlayTimer = setInterval(() => this.tickAutoPlay(), 100)
    this.onStateChanged(this.getLiveState())
  }

  public pauseAutoPlay(): void {
    if (this.autoPlayState === 'playing') {
      this.autoPlayState = 'paused'
      this.clearAutoPlayTimer()
      this.onStateChanged(this.getLiveState())
    } else if (this.autoPlayState === 'paused') {
      this.autoPlayState = 'playing'
      this.autoPlayTickAt = Date.now() - this.autoPlayProgress * Math.max(2000, this.store.config.autoPlay.timeSeconds * 1000)
      this.clearAutoPlayTimer()
      this.autoPlayTimer = setInterval(() => this.tickAutoPlay(), 100)
      this.onStateChanged(this.getLiveState())
    }
  }

  public stopAutoPlay(): void {
    this.autoPlayState = 'stopped'
    this.autoPlayProgress = 0
    this.autoPlayCurrentBlank = false
    this.pendingNextIdx = null
    this.clearAutoPlayTimer()
    this.broadcastAutoPlayProgress(0)
    this.pushUpdate('end')
    this.closeHiddenDisplayWindows()
  }

  public stepAutoPlay(delta: number): void {
    const len = this.store.verseList.length
    if (!len) return
    this.autoPlayIndex = (this.autoPlayIndex + delta + len) % len
    this.autoPlayTickAt = Date.now()
    this.autoPlayProgress = 0
    this.autoPlayCurrentBlank = false
    this.pendingNextIdx = null
    this.showAutoPlayItem(this.autoPlayIndex)
  }

  private pickNextIndex(len: number): number | null {
    if (this.store.config.autoPlay.shuffle && len > 1) {
      let pick = Math.floor(Math.random() * (len - 1))
      if (pick >= this.autoPlayIndex) pick++
      return pick
    }
    const nextIdx = this.autoPlayIndex + 1
    if (nextIdx >= len) return this.store.config.autoPlay.loop ? 0 : null
    return nextIdx
  }

  private broadcastAutoPlayProgress(ratio: number): void {
    const ap = this.store.config.autoPlay
    for (const disp of this.store.config.displays) {
      if (disp.source !== 'AutoPlay') continue
      const cached = this.latestSlides[disp.id]
      if (cached) cached.progressRatio = ratio
      const msg = { displayId: disp.id, ratio, lineWidth: ap.lineWidth, lineColor: ap.lineColor }
      const win = this.displayWindows.get(disp.id)
      if (win && !win.isDestroyed()) win.webContents.send('autoplay:progress', msg)
      const off = this.offscreenWindows.get(disp.id)
      if (off && !off.isDestroyed()) off.webContents.send('autoplay:progress', msg)
      if (disp.obsEnabled) this.obs.broadcastProgress(disp.id, ratio, ap.lineWidth, ap.lineColor)
    }
  }

  private tickAutoPlay(): void {
    if (this.autoPlayState !== 'playing') return
    const durMs = Math.max(2000, this.store.config.autoPlay.timeSeconds * 1000)
    const elapsed = Date.now() - this.autoPlayTickAt
    this.autoPlayProgress = Math.min(1, elapsed / durMs)
    if (elapsed >= durMs) {
      const len = this.store.verseList.length
      if (!len) return this.stopAutoPlay()
      const nextIdx = this.pendingNextIdx !== null ? this.pendingNextIdx : this.pickNextIndex(len)
      if (nextIdx === null) return this.stopAutoPlay()
      const prevRef = this.store.verseList[this.autoPlayIndex]
      const nextRef = this.store.verseList[nextIdx]
      if (
        this.store.config.autoPlay.blankSlideBetweenChapters &&
        !this.autoPlayCurrentBlank &&
        prevRef &&
        nextRef &&
        (prevRef.book !== nextRef.book || prevRef.chapter !== nextRef.chapter)
      ) {
        this.pendingNextIdx = nextIdx
        this.autoPlayCurrentBlank = true
        this.autoPlayTickAt = Date.now()
        this.autoPlayProgress = 0
        this.pushUpdate('advance')
        return
      }
      this.pendingNextIdx = null
      this.autoPlayCurrentBlank = false
      this.autoPlayIndex = nextIdx
      this.autoPlayTickAt = Date.now()
      this.autoPlayProgress = 0
      this.showAutoPlayItem(nextIdx)
    } else {
      this.broadcastAutoPlayProgress(this.autoPlayProgress)
      if (this.onAutoPlayTick) {
        this.onAutoPlayTick({
          state: this.autoPlayState,
          index: this.autoPlayIndex,
          progress: this.autoPlayProgress
        })
      }
    }
  }

  private showAutoPlayItem(idx: number): void {
    const ref = this.store.verseList[idx]
    if (!ref) return
    const ap = this.store.config.autoPlay
    const themes = ap.lowerThirdOnly ? this.store.themes.filter((t) => t.isLowerThird) : this.store.themes
    if (ap.themeId === 'RANDOM' && themes.length) {
      this.autoPlayCurrentTheme = themes[Math.floor(Math.random() * themes.length)]
    } else if (ap.themeId) {
      this.autoPlayCurrentTheme = this.getThemeById(ap.themeId)
    } else {
      this.autoPlayCurrentTheme = this.getThemeById(this.store.config.activeThemeId)
    }
    this.liveRef = { ...ref }
    this.previewRef = { ...ref }
    this.visible = true
    this.pushUpdate('advance')
  }

  private clearAutoPlayTimer(): void {
    if (this.autoPlayTimer) {
      clearInterval(this.autoPlayTimer)
      this.autoPlayTimer = null
    }
  }

  public prepareForQuit(): void {
    this.isShuttingDown = true
  }

  public closeAll(): void {
    this.isShuttingDown = true
    this.clearAutoPlayTimer()
    if (this.screenSyncTimer) {
      clearTimeout(this.screenSyncTimer)
      this.screenSyncTimer = null
    }
    screen.removeListener('display-added', this.screenListener)
    screen.removeListener('display-removed', this.screenListener)
    screen.removeListener('display-metrics-changed', this.screenListener)
    const displayWins = [...this.displayWindows.values()]
    const offscreenWins = [...this.offscreenWindows.values()]
    for (const id of [...this.pendingRevealTimers.keys()]) this.clearRevealTimer(id)
    for (const id of [...this.pendingOffscreenInvalidateTimers.keys()]) this.clearOffscreenTimers(id)
    for (const id of [...this.pendingDataPngTimers.keys()]) this.clearOffscreenTimers(id)
    this.displayWindows.clear()
    this.offscreenWindows.clear()
    this.displayOpacityCache.clear()
    this.displayWindowTargets.clear()
    this.revealedDisplayIds.clear()
    for (const w of displayWins) {
      if (!w.isDestroyed()) w.close()
    }
    for (const w of offscreenWins) {
      if (!w.isDestroyed()) w.close()
    }
  }
}
