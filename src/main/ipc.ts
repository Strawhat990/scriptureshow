import fs from 'node:fs'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { AppConfig, ProgramItem, SearchOptions, ThemeConfig, VerseRef } from '@shared/types'
import { patchAffectsSlideOutput } from '@shared/defaults'
import { readIniFile, parsePls, parsePrg, parseThm, parseVls, serializePls, serializePrg, serializeThm, serializeVls, writeUtf16File } from './importers/bibleShowIni'
import type { ConfigStore } from './configStore'
import type { BibleDatabase } from './bibleDb'
import type { MediaManager } from './mediaManager'
import type { DisplayManager } from './displayManager'
import type { NdiManager } from './ndiManager'
import type { VoiceManager } from './voiceManager'
import type { AppUpdater } from './updater'
import { isAllowedOpenPath } from './security'
import {
  cancelActiveSetup,
  checkSystemReadiness,
  installNdiRuntime,
  runVoiceSetup,
  type SetupProgressEvent
} from './systemCheck'

export interface IpcDeps {
  store: ConfigStore
  db: BibleDatabase
  media: MediaManager
  display: DisplayManager
  ndi: NdiManager
  voice: VoiceManager
  updater: AppUpdater
  getMainWindow: () => BrowserWindow | null
  getNdiMonWindow: () => BrowserWindow | null
  openNdiMonitor: () => void
  reregisterVoiceHotkey: (hotkey: string, enabled?: boolean) => { ok: boolean; error?: string }
  pushConfig: (cfg: AppConfig) => void
  pushThemes: (themes: ThemeConfig[]) => void
  syncNdiReceivers: () => void
  applyMainWindowZoom?: () => void
  nextInstanceNumber: number
}

let cachedFonts: string[] | null = null
const BUNDLED_FONTS = [
  'Noto Sans Tamil',
  'Noto Serif Tamil',
  'Noto Sans Devanagari',
  'Segoe UI',
  'Trebuchet MS',
  'Georgia',
  'Century Gothic',
  'Times New Roman',
  'Arial',
  'Verdana',
  'Bookman Old Style',
  'Palatino Linotype',
  'Impact'
]

function listSystemFonts(): Promise<string[]> {
  if (cachedFonts) return Promise.resolve(cachedFonts)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }'],
      { timeout: 5000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          // Do NOT permanently cache fallback on transient failure
          return resolve(BUNDLED_FONTS)
        }
        const sys = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        if (!sys.length) return resolve(BUNDLED_FONTS)
        cachedFonts = [...new Set([...BUNDLED_FONTS, ...sys])].sort((a, b) => a.localeCompare(b))
        resolve(cachedFonts)
      }
    )
  })
}

export function registerIpc(deps: IpcDeps): void {
  const {
    store,
    db,
    media,
    display,
    ndi,
    voice,
    updater,
    getMainWindow,
    getNdiMonWindow,
    reregisterVoiceHotkey,
    pushConfig,
    pushThemes,
    syncNdiReceivers,
    applyMainWindowZoom
  } = deps

  let spawnCount = deps.nextInstanceNumber
  const resolveAllThemes = () => store.themes.map((t) => media.resolveThemeUrls(t))

  ipcMain.handle('app:bootstrap', () => ({
    config: store.config,
    themes: resolveAllThemes(),
    bibles: db.listBibles(),
    state: display.getLiveState(),
    profiles: store.listProfiles(),
    screens: display.getScreens()
  }))

  ipcMain.handle('config:save', (_e, patch: Partial<AppConfig>) => {
    const prevDisplayJson = JSON.stringify(store.config.displays)
    const prevVoiceJson = JSON.stringify(store.config.voice)
    const prevHotkey = store.config.voice.pttHotkey
    const prevGlobal = Boolean(store.config.voice.globalHotkey)
    const prevNdiMon = store.config.ndiMon
    const saved = store.saveConfig(patch)

    if (patch.alwaysOnTop !== undefined) getMainWindow()?.setAlwaysOnTop(patch.alwaysOnTop)
    if (patch.autoRun !== undefined) {
      try { app.setLoginItemSettings({ openAtLogin: patch.autoRun }) } catch {}
    }
    if (patch.ndiMon) {
      const nmWin = getNdiMonWindow()
      if (nmWin && !nmWin.isDestroyed()) {
        if (saved.ndiMon.onTop !== prevNdiMon.onTop) nmWin.setAlwaysOnTop(saved.ndiMon.onTop)
        if (saved.ndiMon.lockSizePosition !== prevNdiMon.lockSizePosition) {
          nmWin.setResizable(!saved.ndiMon.lockSizePosition)
          nmWin.setMovable(!saved.ndiMon.lockSizePosition)
        }
      }
      pushConfig(saved)
    }
    if (JSON.stringify(saved.displays) !== prevDisplayJson) {
      display.syncDisplayOutputs()
      syncNdiReceivers()
      pushConfig(saved)
    }
    if (JSON.stringify(saved.voice) !== prevVoiceJson) {
      voice.updateConfig(saved.voice)
      syncNdiReceivers()
      if (saved.voice.pttHotkey !== prevHotkey || Boolean(saved.voice.globalHotkey) !== prevGlobal) {
        reregisterVoiceHotkey(saved.voice.pttHotkey, saved.voice.globalHotkey)
        display.pushUpdate('none')
      }
    }
    if (patch.autoDownloadUpdates !== undefined) {
      updater.syncAutoDownloadPreference()
    }
    if (patch.activeThemeId !== undefined) syncNdiReceivers()
    if (patchAffectsSlideOutput(patch)) {
      display.pushUpdate('none')
    }
    if (patch.activeVersions !== undefined || patch.aspect !== undefined || patch.tooltips !== undefined) {
      pushConfig(saved)
    }
    if (patch.uiScaleMode !== undefined || patch.uiScalePct !== undefined) {
      applyMainWindowZoom?.()
      pushConfig(saved)
    }
    return saved
  })

  ipcMain.handle('fonts:list', () => listSystemFonts())

  ipcMain.handle('media:register', async (_e, filePath: string) => {
    return media.registerFile(filePath)
  })
  ipcMain.handle('media:cleanup', () => {
    return media.cleanupUnused(store.themes)
  })

  ipcMain.handle('profiles:list', () => store.listProfiles())
  ipcMain.handle('profiles:shortcut', (_e, name: string) => {
    const desktop = app.getPath('desktop')
    const safeName = name.replace(/[<>:"/\\|?*]/g, '_').trim() || 'Default'
    const target = path.join(desktop, `ScriptureShow (${safeName}).lnk`)
    const ok = shell.writeShortcutLink(target, {
      target: process.execPath,
      args: `--profile="${safeName}"`,
      description: `ScriptureShow Profile: ${safeName}`
    })
    return { ok, path: target }
  })

  ipcMain.handle('app:newInstance', (_e, profile?: string) => {
    const args = process.argv.slice(1).filter((a) => !a.startsWith('--profile=') && !a.startsWith('--instance='))
    if (profile) args.push(`--profile=${profile}`)
    args.push('--multi-instance')
    args.push(`--instance=${spawnCount++}`)
    const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore' })
    child.unref()
    return true
  })

  ipcMain.handle('ndi:openMonitor', () => {
    deps.openNdiMonitor()
    return true
  })

  ipcMain.handle('shell:openPath', async (_e, p: string) => {
    if (!p) return false
    const allowedRoots = [
      store.dataOutputDir,
      store.baseDir,
      ...store.config.displays.map((d) => d.dataFolder).filter(Boolean)
    ]
    if (!isAllowedOpenPath(p, allowedRoots)) {
      console.warn('[security] Blocked shell:openPath outside allowed roots:', p)
      return false
    }
    await shell.openPath(p)
    return true
  })

  ipcMain.handle('shell:displaySettings', async () => {
    await shell.openExternal('ms-settings:display')
    return true
  })

  ipcMain.handle('win:alwaysOnTop', (_e, on: boolean) => {
    getMainWindow()?.setAlwaysOnTop(on)
    return on
  })
  ipcMain.handle('win:getState', () => {
    const w = getMainWindow()
    if (!w || w.isDestroyed()) return { maximized: false, fullscreen: false }
    return { maximized: w.isMaximized(), fullscreen: w.isFullScreen() }
  })
  ipcMain.handle('win:toggleMaximize', () => {
    const w = getMainWindow()
    if (!w || w.isDestroyed()) return { maximized: false, fullscreen: false }
    if (w.isFullScreen()) {
      w.setFullScreen(false)
    } else if (w.isMaximized()) {
      w.unmaximize()
    } else {
      w.maximize()
    }
    return { maximized: w.isMaximized(), fullscreen: w.isFullScreen() }
  })
  ipcMain.handle('win:toggleFullscreen', () => {
    const w = getMainWindow()
    if (!w || w.isDestroyed()) return false
    const next = !w.isFullScreen()
    w.setFullScreen(next)
    return next
  })
  ipcMain.handle('display:toggleFullscreen', (_e, displayId: 1 | 2 | 3 | 4) => {
    return display.toggleDisplayFullscreen(displayId)
  })
  ipcMain.handle('display:closeOutput', (_e, displayId: number) => {
    display.closeDisplayWindow(displayId)
    return true
  })
  ipcMain.handle('display:getSlide', (_e, displayId: number, offscreen?: boolean) => {
    return display.getSlideForDisplay(Number(displayId), Boolean(offscreen))
  })
  ipcMain.on('display:outputReady', (_e, displayId: number, seq?: number) => {
    display.handleOutputReady(Number(displayId), seq)
  })
  ipcMain.on('display:slidePainted', (_e, displayId: number, seq?: number) => {
    display.handleSlidePainted(Number(displayId), seq)
  })
  ipcMain.handle('win:minimize', () => {
    getMainWindow()?.minimize()
    return true
  })
  ipcMain.handle('app:exit', () => {
    app.quit()
  })

  ipcMain.handle('screens:list', () => {
    display.syncDisplayOutputs()
    display.pushUpdate('none')
    return display.getScreens()
  })

  // Bibles & Search
  ipcMain.handle('bible:list', () => db.listBibles())
  ipcMain.handle('bible:chapter', (_e, version: string, book: number, chapter: number) =>
    db.getChapter(version, book, chapter)
  )
  ipcMain.handle('bible:search', (_e, opts: SearchOptions) => db.search(opts))
  ipcMain.handle('bible:importDialog', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import Bible Module',
      filters: [{ name: 'Bible Modules', extensions: ['json', 'xml', 'osis', 'usfx', 'bib'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    try {
      const meta = db.importFile(res.filePaths[0])
      return { meta, bibles: db.listBibles() }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Bible import failed')
    }
  })
  ipcMain.handle('bible:remove', (_e, id: string) => {
    db.removeBible(id)
    let nextActive = store.config.activeVersions.filter((v) => v !== id)
    if (!nextActive.length) {
      const first = db.listBibles()[0]
      if (first) nextActive = [first.id]
    }
    const saved = store.saveConfig({ activeVersions: nextActive })
    pushConfig(saved)
    display.pushUpdate('none')
    return db.listBibles()
  })
  ipcMain.handle('bible:rename', (_e, id: string, fullName: string, shortName: string) => {
    db.renameBible(id, fullName, shortName)
    display.pushUpdate('none')
    return db.listBibles()
  })

  // VerseDB
  ipcMain.handle('versedb:list', () => db.listVerseDbs())
  ipcMain.handle('versedb:topics', (_e, dbName: string) => db.listTopics(dbName))
  ipcMain.handle('versedb:query', (_e, dbName: string, topic: string) => db.queryVerseDb(dbName, topic))
  ipcMain.handle('versedb:importDialog', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import Verse Database (.vdb)',
      filters: [{ name: 'Verse DB', extensions: ['vdb'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return 0
    try {
      return db.importVdbFile(res.filePaths[0])
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Verse DB import failed')
    }
  })

  // Live / Preview / AutoPlay
  ipcMain.handle('live:setMonitorMode', (_e, mode: 'live' | 'preview') => display.setMonitorMode(mode))
  ipcMain.handle('live:simulateTransition', (_e, stage: 'start' | 'advance' | 'end') => display.simulateTransition(stage))
  ipcMain.handle('live:preview', (_e, ref: VerseRef) => display.setPreview(ref))
  ipcMain.handle('live:show', (_e, ref?: VerseRef, part?: number) => display.showLive(ref, part))
  ipcMain.handle('live:toggleShowFreeze', () => display.toggleShowFreeze())
  ipcMain.handle('live:freezeVerse', (_e, ref: VerseRef) => display.freezeVerse(ref))
  ipcMain.handle('live:hide', () => display.hideLive())
  ipcMain.handle('live:setPart', (_e, delta: number) => display.setPart(delta))
  ipcMain.handle('live:highlight', (_e, text: string) => {
    const clean = text || ''
    if (display.selectedHighlight === clean) return
    display.selectedHighlight = clean
    display.pushUpdate('none')
  })
  ipcMain.handle('monitor:screenshot', async (_e, displayId: 1 | 2 | 3 | 4) => {
    const res = await dialog.showSaveDialog({
      title: 'Save Scripture Screenshot',
      defaultPath: `scripture-display-${displayId}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    })
    if (res.canceled || !res.filePath) return null
    const png = await display.captureSlidePng(displayId)
    fs.writeFileSync(res.filePath, png)
    return res.filePath
  })
  ipcMain.handle('autoplay:start', () => display.startAutoPlay())
  ipcMain.handle('autoplay:pause', () => display.pauseAutoPlay())
  ipcMain.handle('autoplay:stop', () => display.stopAutoPlay())
  ipcMain.handle('autoplay:step', (_e, delta: number) => display.stepAutoPlay(delta))

  // Themes (cleans dangling display/autoplay refs on delete!)
  ipcMain.handle('themes:save', (_e, themes: ThemeConfig[]) => {
    const validIds = new Set(themes.map((t) => t.id))
    let cfgDirty = false
    const nextDisplays = store.config.displays.map((d) => {
      if (d.themeId && !validIds.has(d.themeId)) {
        cfgDirty = true
        return { ...d, themeId: '' }
      }
      return d
    }) as AppConfig['displays']
    const patch: Partial<AppConfig> = {}
    if (cfgDirty) patch.displays = nextDisplays
    if (store.config.activeThemeId && !validIds.has(store.config.activeThemeId) && themes[0]) {
      patch.activeThemeId = themes[0].id
      cfgDirty = true
    }
    if (store.config.autoPlay.themeId && store.config.autoPlay.themeId !== 'RANDOM' && !validIds.has(store.config.autoPlay.themeId)) {
      patch.autoPlay = { ...store.config.autoPlay, themeId: 'RANDOM' }
      cfgDirty = true
    }
    store.saveThemes(themes)
    if (cfgDirty) {
      const saved = store.saveConfig(patch)
      pushConfig(saved)
    }
    display.syncDisplayOutputs()
    syncNdiReceivers()
    display.pushUpdate('none')
    const resolved = resolveAllThemes()
    pushThemes(resolved)
    return resolved
  })
  ipcMain.handle('themes:importThm', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import BibleShow Theme (.thm)',
      filters: [{ name: 'BibleShow Theme', extensions: ['thm'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    try {
      const fp = res.filePaths[0]
      const name = path.basename(fp, '.thm')
      const id = `thm_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now()}`
      const rawThm = parseThm(readIniFile(fp), id, name)
      const ingested = await media.ensureThemeMediaAsync(rawThm)
      store.saveThemes([...store.themes, ingested])
      display.pushUpdate('none')
      const resolved = resolveAllThemes()
      pushThemes(resolved)
      return { theme: media.resolveThemeUrls(ingested), themes: resolved }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Theme import failed')
    }
  })
  ipcMain.handle('themes:exportThm', async (_e, theme: ThemeConfig) => {
    const res = await dialog.showSaveDialog({
      title: 'Export Theme (.thm)',
      defaultPath: `${theme.name.replace(/[<>:"/\\|?*]/g, '_')}.thm`,
      filters: [{ name: 'BibleShow Theme', extensions: ['thm'] }]
    })
    if (res.canceled || !res.filePath) return false
    writeUtf16File(res.filePath, serializeThm(theme))
    return true
  })
  ipcMain.handle('dialog:browse', async (_e, kind: 'image' | 'video' | 'folder') => {
    if (kind === 'folder') {
      const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
      return res.canceled ? null : res.filePaths[0]
    }
    const filters =
      kind === 'image'
        ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }]
        : [{ name: 'Videos', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi', 'wmv'] }]
    const res = await dialog.showOpenDialog({ filters, properties: ['openFile'] })
    return res.canceled ? null : res.filePaths[0]
  })

  // Program / VLS / PLS
  ipcMain.handle('program:set', (_e, items: ProgramItem[]) => {
    store.program = items
    if (display.programIndex >= items.length) display.programIndex = Math.max(0, items.length - 1)
    store.saveSession()
    display.pushUpdate('none')
    return items
  })
  ipcMain.handle('program:setIndex', (_e, idx: number) => {
    display.programIndex = Math.max(0, Math.min(Math.max(0, store.program.length - 1), idx))
    display.pushUpdate('none')
    return display.programIndex
  })
  ipcMain.handle('program:load', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Load Program File (.prg)',
      filters: [{ name: 'Program File', extensions: ['prg'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    try {
      const items = parsePrg(readIniFile(res.filePaths[0]))
      store.program = items
      display.programIndex = 0
      store.saveSession()
      display.pushUpdate('none')
      return items
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to load .prg file')
    }
  })
  ipcMain.handle('program:save', async (_e, items: ProgramItem[]) => {
    const res = await dialog.showSaveDialog({
      title: 'Save Program File (.prg)',
      defaultPath: 'service.prg',
      filters: [{ name: 'Program File', extensions: ['prg'] }]
    })
    if (res.canceled || !res.filePath) return false
    writeUtf16File(res.filePath, serializePrg(items, store.config.activeVersions[0] || 'KJV'))
    return true
  })
  ipcMain.handle('vls:set', (_e, refs: VerseRef[]) => {
    store.verseList = refs
    display.clampAutoPlayIndex()
    store.saveSession()
    display.pushUpdate('none')
    return refs
  })
  ipcMain.handle('vls:load', async (_e, append?: boolean) => {
    const res = await dialog.showOpenDialog({
      title: 'Load VerseList (.vls)',
      filters: [{ name: 'Verse List', extensions: ['vls'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    try {
      const refs = parseVls(readIniFile(res.filePaths[0]))
      store.verseList = append ? [...store.verseList, ...refs] : refs
      display.clampAutoPlayIndex()
      store.saveSession()
      display.pushUpdate('none')
      return store.verseList
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to load .vls file')
    }
  })
  ipcMain.handle('vls:save', async (_e, refs: VerseRef[]) => {
    const res = await dialog.showSaveDialog({
      title: 'Save VerseList (.vls)',
      defaultPath: 'verselist.vls',
      filters: [{ name: 'Verse List', extensions: ['vls'] }]
    })
    if (res.canceled || !res.filePath) return false
    writeUtf16File(res.filePath, serializeVls(refs))
    return true
  })
  ipcMain.handle('pls:load', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Open PlayList (.pls)',
      filters: [{ name: 'PlayList', extensions: ['pls'] }],
      properties: ['openFile']
    })
    if (res.canceled || !res.filePaths[0]) return null
    try {
      const { refs, settings } = parsePls(readIniFile(res.filePaths[0]))
      store.verseList = refs
      const saved = store.saveConfig({ autoPlay: { ...store.config.autoPlay, ...settings } })
      display.clampAutoPlayIndex()
      store.saveSession()
      pushConfig(saved)
      display.pushUpdate('none')
      return { refs, autoPlay: saved.autoPlay }
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : 'Failed to load .pls file')
    }
  })
  ipcMain.handle('pls:save', async () => {
    const res = await dialog.showSaveDialog({
      title: 'Save PlayList (.pls)',
      defaultPath: 'playlist.pls',
      filters: [{ name: 'PlayList', extensions: ['pls'] }]
    })
    if (res.canceled || !res.filePath) return false
    writeUtf16File(res.filePath, serializePls(store.verseList, store.config.autoPlay))
    return true
  })

  // NDI
  ipcMain.handle('ndi:refreshSources', () => ndi.refreshSources())
  ipcMain.handle('ndi:connectReceiver', (_e, id: string, sourceName: string, bandwidth: 'highest' | 'lowest' | 'audioOnly', wantAudio: boolean) =>
    ndi.connectReceiver(id, sourceName, bandwidth, wantAudio)
  )
  ipcMain.handle('ndi:disconnectReceiver', (_e, id: string) => ndi.disconnectReceiver(id))
  ipcMain.handle('ndi:status', () => ndi.getStatus())

  // Voice
  ipcMain.handle('voice:start', () => voice.startWorker())
  ipcMain.handle('voice:stop', () => voice.stop())
  ipcMain.handle('voice:listen', (_e, on: boolean) => voice.setListening(on))
  ipcMain.on('voice:pcm', (_e, ab: ArrayBuffer) => {
    if (ab && ab.byteLength > 0) voice.pushPcm16(Buffer.from(ab))
  })
  ipcMain.handle('voice:testTranscript', (_e, text: string) => voice.testTranscript(text))

  // Auto-Updater
  ipcMain.handle('updater:status', () => updater.getStatus())
  ipcMain.handle('updater:check', () => updater.checkForUpdates(true))
  ipcMain.handle('updater:download', () => updater.downloadUpdate())
  ipcMain.handle('updater:install', () => updater.installAndRestart())

  // System Readiness & 1-Click Installer
  const emitSetup = (ev: SetupProgressEvent) => {
    const mw = getMainWindow()
    if (mw && !mw.isDestroyed()) mw.webContents.send('system:setupProgress', ev)
  }
  ipcMain.handle('system:check', () => checkSystemReadiness())
  ipcMain.handle('system:cancelSetup', () => cancelActiveSetup())
  ipcMain.handle('system:installNdi', async () => {
    const ok = await installNdiRuntime(emitSetup)
    if (ok) {
      void ndi.start()
      display.pushUpdate('none')
    }
    return { ok, readiness: checkSystemReadiness() }
  })
  ipcMain.handle('system:setupVoice', async (_e, opts?: { skipModels?: boolean }) => {
    const ok = await runVoiceSetup(
      { skipModels: Boolean(opts?.skipModels) },
      emitSetup
    )
    if (ok) {
      void voice.startWorker()
    }
    return { ok, readiness: checkSystemReadiness() }
  })
  ipcMain.handle('system:installVoiceOffline', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Select Offline Voice Bundle Folder (USB)',
      properties: ['openDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true, readiness: checkSystemReadiness() }
    const ok = await runVoiceSetup({ offlineBundle: res.filePaths[0] }, emitSetup)
    if (ok) {
      void voice.startWorker()
    }
    return { ok, canceled: false, readiness: checkSystemReadiness() }
  })
}
