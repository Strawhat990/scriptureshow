import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, globalShortcut, screen, session } from 'electron'
import type { AppConfig, ThemeConfig } from '@shared/types'
import { clampWindowBoundsToDisplays, computeAutoUiScale } from '@shared/displayUtils'
import { ConfigStore } from './configStore'
import { BibleDatabase } from './bibleDb'
import { MediaManager } from './mediaManager'
import { NdiManager } from './ndiManager'
import { ObsOverlayServer } from './obsServer'
import { VoiceManager } from './voiceManager'
import { DisplayManager } from './displayManager'
import { AppUpdater } from './updater'
import { registerIpc } from './ipc'
import { applyCspHeader, hardenWebContents } from './security'
import { cancelActiveSetup } from './systemCheck'

const profileArg = process.argv.find((a) => a.startsWith('--profile='))
const rawProfile = profileArg ? profileArg.slice('--profile='.length).replace(/^"|"$/g, '') : 'Default'
const profileName = rawProfile.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'Default'
const instArg = process.argv.find((a) => a.startsWith('--instance='))
const isMultiInstance = process.argv.includes('--multi-instance')
const instanceNumber = instArg ? Math.max(1, Number(instArg.slice('--instance='.length)) || 2) : (isMultiInstance ? 2 : 1)

// MUST run BEFORE app.whenReady() so Electron actually disables GPU acceleration when requested!
try {
  const preCfgPath = path.join(app.getPath('userData'), 'ScriptureShow', 'profiles', profileName, 'config.json')
  if (fs.existsSync(preCfgPath)) {
    const pre = JSON.parse(fs.readFileSync(preCfgPath, 'utf8'))
    if (pre && pre.graphicsAcceleration === false) {
      app.disableHardwareAcceleration()
    }
  }
} catch {
  // ignore pre-read errors
}

let mainWindow: BrowserWindow | null = null
let ndiMonWindow: BrowserWindow | null = null
let lastMainDisplayId: number | null = null
let screenBoundsTimer: NodeJS.Timeout | null = null

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icons', 'icon.ico'),
    path.join(app.getAppPath(), 'resources', 'icons', 'icon.ico'),
    path.join(process.cwd(), 'resources', 'icons', 'icon.ico'),
    path.join(process.resourcesPath || '', 'icons', 'icon-256.png'),
    path.join(app.getAppPath(), 'resources', 'icons', 'icon-256.png'),
    path.join(process.cwd(), 'resources', 'icons', 'icon-256.png')
  ]
  return candidates.find((p) => p && fs.existsSync(p))
}
let store: ConfigStore
let bibleDb: BibleDatabase
let media: MediaManager
let ndi: NdiManager
let obs: ObsOverlayServer
let voice: VoiceManager
let display: DisplayManager
let updater: AppUpdater
let cleanedUp = false
let updateCheckTimer: NodeJS.Timeout | null = null
let currentPttHotkey = ''
let globalHotkeyActive = false
let hotkeyError: string | undefined
let lastBgNdiSource = ''
let lastVoiceNdiSource = ''

function normalizeElectronAccelerator(raw: string): string {
  return (raw || 'F11')
    .trim()
    .replace(/\bCtrl\b/gi, 'CommandOrControl')
    .replace(/\bControl\b/gi, 'CommandOrControl')
}

function registerVoiceHotkey(hotkey: string, enabled = false): { ok: boolean; error?: string } {
  try {
    if (currentPttHotkey) globalShortcut.unregister(currentPttHotkey)
  } catch {}
  currentPttHotkey = ''
  globalHotkeyActive = false
  hotkeyError = undefined

  if (!enabled) {
    return { ok: true }
  }
  const accel = normalizeElectronAccelerator(hotkey)
  if (!accel) {
    hotkeyError = 'Empty hotkey accelerator'
    return { ok: false, error: hotkeyError }
  }
  try {
    const ok = globalShortcut.register(accel, () => {
      mainWindow?.webContents.send('shortcut', 'voicePtt')
    })
    if (!ok) {
      hotkeyError = `Could not register global hotkey "${accel}" (already in use or invalid)`
      return { ok: false, error: hotkeyError }
    }
    currentPttHotkey = accel
    globalHotkeyActive = true
    return { ok: true }
  } catch (err) {
    hotkeyError = err instanceof Error ? err.message : `Invalid hotkey "${accel}"`
    return { ok: false, error: hotkeyError }
  }
}

function syncNdiReceivers(): void {
  if (!store || !ndi) return
  // BgNdiSource: active only if any enabled display or global theme uses background === 'NDI'
  const activeThemeIds = new Set<string>([
    store.config.activeThemeId,
    ...store.config.displays.filter((d) => d.source !== 'None').map((d) => d.themeId || store.config.activeThemeId)
  ])
  const bgTheme = store.themes.find((t) => activeThemeIds.has(t.id) && t.background === 'NDI' && t.bgNdiSource)
  const wantedBg = bgTheme?.bgNdiSource || ''
  if (wantedBg !== lastBgNdiSource) {
    lastBgNdiSource = wantedBg
    if (wantedBg) ndi.connectReceiver('bg', wantedBg, 'highest', false)
    else ndi.disconnectReceiver('bg')
  }

  // voice-audio receiver: active only when inputKind === 'ndi' and source selected
  const wantedVoice = store.config.voice.inputKind === 'ndi' ? (store.config.voice.ndiAudioSource || '') : ''
  if (wantedVoice !== lastVoiceNdiSource) {
    lastVoiceNdiSource = wantedVoice
    if (wantedVoice) ndi.connectReceiver('voice-audio', wantedVoice, 'audioOnly', true)
    else ndi.disconnectReceiver('voice-audio')
  }
}

function pushConfig(cfg: AppConfig): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('config:update', cfg)
  if (ndiMonWindow && !ndiMonWindow.isDestroyed()) ndiMonWindow.webContents.send('config:update', cfg)
}

function pushThemes(themes: ThemeConfig[]): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('themes:update', themes)
}

function applyMainWindowZoom(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !store) return
  const cfg = store.config
  let factor = 1
  if (cfg.uiScaleMode === 'manual') {
    factor = Math.max(0.85, Math.min(1.5, (cfg.uiScalePct || 100) / 100))
  } else {
    const disp = screen.getDisplayMatching(mainWindow.getBounds())
    factor = computeAutoUiScale(disp.workArea.width, disp.workArea.height)
  }
  try {
    const cur = mainWindow.webContents.getZoomFactor()
    if (Math.abs(cur - factor) > 0.01) {
      mainWindow.webContents.setZoomFactor(factor)
    }
  } catch {}
}

function reclampMainWindowToDisplays(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!mainWindow.isMaximized() && !mainWindow.isFullScreen()) {
    const cur = mainWindow.getBounds()
    const safe = clampWindowBoundsToDisplays(
      { ...cur, isMaximized: false },
      screen.getAllDisplays(),
      screen.getPrimaryDisplay().workArea
    )
    if (safe.x !== cur.x || safe.y !== cur.y || safe.width !== cur.width || safe.height !== cur.height) {
      mainWindow.setBounds({ x: safe.x, y: safe.y, width: safe.width, height: safe.height })
    }
  }
  applyMainWindowZoom()
}

const onMainDisplayChange = (): void => {
  if (screenBoundsTimer) clearTimeout(screenBoundsTimer)
  screenBoundsTimer = setTimeout(() => {
    screenBoundsTimer = null
    reclampMainWindowToDisplays()
  }, 200)
}

function createMainWindow(): void {
  const safe = clampWindowBoundsToDisplays(
    store.config.windowBounds,
    screen.getAllDisplays(),
    screen.getPrimaryDisplay().workArea
  )
  mainWindow = new BrowserWindow({
    width: safe.width,
    height: safe.height,
    x: safe.x,
    y: safe.y,
    minWidth: Math.min(1024, screen.getPrimaryDisplay().workArea.width),
    minHeight: Math.min(640, screen.getPrimaryDisplay().workArea.height),
    icon: resolveAppIconPath(),
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: store.config.nightMode ? '#0f172a' : '#dbeafe',
    alwaysOnTop: store.config.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, '../preload/main.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })
  hardenWebContents(mainWindow.webContents, 'mainWindow', process.env.ELECTRON_RENDERER_URL, () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload()
  })

  const pushWinState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.send('win:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen()
    })
  }

  mainWindow.webContents.on('did-finish-load', () => {
    applyMainWindowZoom()
    pushWinState()
  })
  if (safe.isMaximized) {
    mainWindow.maximize()
  }
  lastMainDisplayId = screen.getDisplayMatching(mainWindow.getBounds()).id

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  let resizeTimer: NodeJS.Timeout | null = null
  const persistBounds = () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFullScreen()) return
      const isMax = mainWindow.isMaximized()
      const dispId = screen.getDisplayMatching(mainWindow.getBounds()).id
      if (dispId !== lastMainDisplayId) {
        lastMainDisplayId = dispId
        applyMainWindowZoom()
      }
      if (isMax) {
        store.saveConfig({ windowBounds: { ...store.config.windowBounds, isMaximized: true } })
      } else {
        const [width, height] = mainWindow.getSize()
        const [x, y] = mainWindow.getPosition()
        store.saveConfig({ windowBounds: { width, height, x, y, isMaximized: false } })
      }
    }, 300)
  }
  mainWindow.on('resized', persistBounds)
  mainWindow.on('moved', persistBounds)
  mainWindow.on('maximize', () => { pushWinState(); persistBounds() })
  mainWindow.on('unmaximize', () => { pushWinState(); persistBounds() })
  mainWindow.on('enter-full-screen', pushWinState)
  mainWindow.on('leave-full-screen', pushWinState)
  mainWindow.on('closed', () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    mainWindow = null
    display?.prepareForQuit()
    app.quit()
  })
}

function openNdiMonitorWindow(): void {
  if (ndiMonWindow && !ndiMonWindow.isDestroyed()) {
    ndiMonWindow.focus()
    return
  }
  const nm = store.config.ndiMon
  ndiMonWindow = new BrowserWindow({
    width: nm.width || 640,
    height: nm.height || 360,
    x: nm.left,
    y: nm.top,
    alwaysOnTop: nm.onTop,
    resizable: !nm.lockSizePosition,
    movable: !nm.lockSizePosition,
    title: 'ScriptureShow — NDI Video Monitor',
    icon: resolveAppIconPath(),
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/main.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })
  hardenWebContents(ndiMonWindow.webContents, 'ndiMonWindow', process.env.ELECTRON_RENDERER_URL, () => {
    if (ndiMonWindow && !ndiMonWindow.isDestroyed()) ndiMonWindow.reload()
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    void ndiMonWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/ndimon.html`)
  } else {
    void ndiMonWindow.loadFile(path.join(__dirname, '../renderer/ndimon.html'))
  }
  let nmTimer: NodeJS.Timeout | null = null
  const saveNdiMonBounds = () => {
    if (nmTimer) clearTimeout(nmTimer)
    nmTimer = setTimeout(() => {
      if (!ndiMonWindow || ndiMonWindow.isDestroyed()) return
      const [width, height] = ndiMonWindow.getSize()
      const [left, top] = ndiMonWindow.getPosition()
      const saved = store.saveConfig({ ndiMon: { ...store.config.ndiMon, width, height, left, top } })
      pushConfig(saved)
    }, 300)
  }
  ndiMonWindow.on('resized', saveNdiMonBounds)
  ndiMonWindow.on('moved', saveNdiMonBounds)
  ndiMonWindow.on('closed', () => {
    if (nmTimer) clearTimeout(nmTimer)
    ndiMonWindow = null
    ndi.disconnectReceiver('ndimon')
  })
}

function cleanupResources(): void {
  if (cleanedUp) return
  cleanedUp = true
  if (updateCheckTimer) {
    clearTimeout(updateCheckTimer)
    updateCheckTimer = null
  }
  if (screenBoundsTimer) {
    clearTimeout(screenBoundsTimer)
    screenBoundsTimer = null
  }
  try {
    screen.removeListener('display-added', onMainDisplayChange)
    screen.removeListener('display-removed', onMainDisplayChange)
    screen.removeListener('display-metrics-changed', onMainDisplayChange)
  } catch {}
  globalShortcut.unregisterAll()
  cancelActiveSetup()
  display?.closeAll()
  voice?.stop()
  ndi?.stop()
  obs?.stop()
  bibleDb?.close()
}

function pushState(): void {
  const s = display.getLiveState()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('state:update', s)
}

app.whenReady().then(async () => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('org.scriptureshow.app')
  }
  applyCspHeader(session.defaultSession, process.env.ELECTRON_RENDERER_URL)
  store = new ConfigStore(profileName)
  if (store.isFreshConfig && screen.getAllDisplays().length > 1 && !store.config.displays[0].winEnabled) {
    const nextDisplays = store.config.displays.map((d, i) =>
      i === 0 ? { ...d, winEnabled: true } : d
    ) as AppConfig['displays']
    store.saveConfig({ displays: nextDisplays })
  }
  bibleDb = new BibleDatabase(store.biblesDir)
  await bibleDb.init()

  const bibles = bibleDb.listBibles()
  if (bibles.length && !store.config.activeVersions.some((v) => bibles.some((b) => b.id === v))) {
    store.config.activeVersions = [bibles[0].id]
    store.saveConfig()
  }

  obs = new ObsOverlayServer(store.config.obsPort, Boolean(store.config.obsAllowLan))
  media = new MediaManager(store.baseDir, () => obs.baseUrl)
  obs.setMediaResolver((id) => media.getStoredPath(id))
  await obs.start()

  // Migrate any legacy absolute external theme paths asynchronously without overwriting concurrent user edits
  const themePathSnapshot = new Map(
    store.themes.map((t) => [t.id, { bgPicPath: t.bgPicPath, bgVidPath: t.bgVidPath }])
  )
  Promise.all(store.themes.map((t) => media.ensureThemeMediaAsync(t))).then((migrated) => {
    const migById = new Map(migrated.map((m) => [m.id, m]))
    let changed = false
    const merged = store.themes.map((cur) => {
      const snap = themePathSnapshot.get(cur.id)
      const mig = migById.get(cur.id)
      if (!snap || !mig) return cur
      const nextPic = cur.bgPicPath === snap.bgPicPath && mig.bgPicPath !== snap.bgPicPath ? mig.bgPicPath : cur.bgPicPath
      const nextVid = cur.bgVidPath === snap.bgVidPath && mig.bgVidPath !== snap.bgVidPath ? mig.bgVidPath : cur.bgVidPath
      if (nextPic !== cur.bgPicPath || nextVid !== cur.bgVidPath) {
        changed = true
        return { ...cur, bgPicPath: nextPic, bgVidPath: nextVid }
      }
      return cur
    })
    if (changed) {
      store.saveThemes(merged)
      pushThemes(merged.map((t) => media.resolveThemeUrls(t)))
      display.pushUpdate('none')
    }
  }).catch(() => {})

  media.on('status', (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('media:status', ev)
  })

  ndi = new NdiManager()
  voice = new VoiceManager(
    () => store.config.voice,
    () => store.config.activeVersions[0] || 'KJV',
    bibleDb
  )
  updater = new AppUpdater(
    () => store.config,
    () => cleanupResources()
  )
  display = new DisplayManager(
    store,
    bibleDb,
    media,
    ndi,
    obs,
    () => voice.getStatus(),
    instanceNumber,
    () => pushState(),
    (tick) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('autoplay:tick', tick)
    },
    (cfg) => pushConfig(cfg),
    () => ({ active: globalHotkeyActive, error: hotkeyError }),
    () => voice.notifyManualOverride(3500),
    () => updater.getStatus()
  )
  updater.on('status', () => pushState())

  ndi.on('status', () => pushState())
  ndi.on('pipeConnected', () => display.resendOffscreenFrames())
  ndi.on('recvFrame', (msg) => {
    const m = msg as { id?: string; jpegBase64?: string }
    if (m.id === 'ndimon' && ndiMonWindow && !ndiMonWindow.isDestroyed()) {
      ndiMonWindow.webContents.send('ndi:frame', msg)
    }
    if (m.id === 'bg') {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ndi:frame', msg)
      display.forwardNdiFrame(msg)
      if (m.jpegBase64) obs.setNdiBgJpegBase64(m.jpegBase64)
    }
  })
  ndi.on('recvAudio', (ev: { id: string; sampleRate: number; pcm: Buffer }) => {
    if (ev.id === 'voice-audio' && store.config.voice.inputKind === 'ndi') {
      voice.pushPcm16(ev.pcm)
    } else if (ev.id === 'ndimon' && ndiMonWindow && !ndiMonWindow.isDestroyed()) {
      ndiMonWindow.webContents.send('ndi:audio', {
        sampleRate: ev.sampleRate,
        pcmBase64: ev.pcm.toString('base64')
      })
    }
  })

  voice.on('status', () => pushState())
  voice.on('match', ({ matched }) => {
    const cfg = store.config.voice
    if (cfg.triggerMode === 'instant' || cfg.triggerMode === 'ptt') {
      display.showLive(matched.ref, 0, 'voice')
    } else {
      display.setPreview(matched.ref, 'voice')
    }
  })

  registerIpc({
    store,
    db: bibleDb,
    media,
    display,
    ndi,
    voice,
    updater,
    getMainWindow: () => mainWindow,
    getNdiMonWindow: () => ndiMonWindow,
    openNdiMonitor: openNdiMonitorWindow,
    reregisterVoiceHotkey: registerVoiceHotkey,
    pushConfig,
    pushThemes,
    syncNdiReceivers,
    applyMainWindowZoom,
    nextInstanceNumber: instanceNumber + 1
  })

  createMainWindow()
  screen.on('display-added', onMainDisplayChange)
  screen.on('display-removed', onMainDisplayChange)
  screen.on('display-metrics-changed', onMainDisplayChange)
  display.syncDisplayOutputs()
  syncNdiReceivers()
  display.pushUpdate('none')
  registerVoiceHotkey(store.config.voice.pttHotkey || 'F11', Boolean(store.config.voice.globalHotkey))

  if (store.config.autoPlay.startUp && store.verseList.length) {
    display.startAutoPlay()
  }
  if (store.config.voice.autoStartWorker) {
    void voice.startWorker()
  }
  if (store.config.ndiMon.autoRun) {
    openNdiMonitorWindow()
  }
  if (app.isPackaged && store.config.updateCheck && !store.config.offlineMode) {
    updateCheckTimer = setTimeout(() => {
      void updater.checkForUpdates(false)
    }, 5000)
  }
})

app.on('before-quit', () => {
  display?.prepareForQuit()
})

app.on('will-quit', () => {
  cleanupResources()
})

app.on('window-all-closed', () => {
  app.quit()
})
