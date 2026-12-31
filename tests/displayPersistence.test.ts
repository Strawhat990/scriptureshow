import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultConfig, DEFAULT_THEMES } from '@shared/defaults'
import type { AppConfig, ThemeConfig } from '@shared/types'

interface MockDisplay {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  workArea: { x: number; y: number; width: number; height: number }
  scaleFactor: number
  internal: boolean
  displayFrequency: number
}

const mockState = vi.hoisted(() => {
  class MiniEmitter {
    private listeners = new Map<string, Array<(...args: unknown[]) => void>>()
    on(event: string, fn: (...args: unknown[]) => void) {
      const list = this.listeners.get(event) || []
      list.push(fn)
      this.listeners.set(event, list)
      return this
    }
    once(event: string, fn: (...args: unknown[]) => void) {
      const wrapper = (...args: unknown[]) => {
        this.off(event, wrapper)
        fn(...args)
      }
      return this.on(event, wrapper)
    }
    off(event: string, fn: (...args: unknown[]) => void) {
      const list = this.listeners.get(event)
      if (!list) return this
      this.listeners.set(event, list.filter((f) => f !== fn))
      return this
    }
    emit(event: string, ...args: unknown[]) {
      const list = [...(this.listeners.get(event) || [])]
      for (const fn of list) fn(...args)
      return list.length > 0
    }
  }

  class MockWebContents extends MiniEmitter {
    send = vi.fn()
    invalidate = vi.fn()
    setFrameRate = vi.fn()
    isDestroyed = vi.fn(() => false)
    isLoading = vi.fn(() => false)
    setWindowOpenHandler = vi.fn()
    capturePage = vi.fn(async () => ({ toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }), toBitmap: () => Buffer.alloc(0) }))
  }

  const createdWindows: MockBrowserWindow[] = []

  class MockBrowserWindow extends MiniEmitter {
    public webContents = new MockWebContents()
    private destroyed = false
    constructor(public options: Record<string, unknown>) {
      super()
      createdWindows.push(this)
    }
    loadURL = vi.fn(async () => {})
    loadFile = vi.fn(async () => {})
    setFullScreen = vi.fn()
    setBounds = vi.fn()
    getBounds = vi.fn(() => ({ x: 0, y: 0, width: 1920, height: 1080 }))
    setContentSize = vi.fn()
    setAlwaysOnTop = vi.fn()
    show = vi.fn()
    showInactive = vi.fn()
    isDestroyed = vi.fn(() => this.destroyed)
    close = vi.fn(() => {
      if (this.destroyed) return
      this.destroyed = true
      // Emit 'closed' synchronously to match Electron window teardown during quit/replace
      this.emit('closed')
    })
  }

  return {
    displays: [] as MockDisplay[],
    primaryId: 1,
    createdWindows,
    MockBrowserWindow
  }
})

vi.mock('electron', () => ({
  app: { getAppPath: () => process.cwd() },
  BrowserWindow: mockState.MockBrowserWindow,
  screen: {
    getAllDisplays: () => mockState.displays,
    getPrimaryDisplay: () => mockState.displays.find((d) => d.id === mockState.primaryId) || mockState.displays[0],
    on: vi.fn(),
    removeListener: vi.fn()
  }
}))

vi.mock('../src/main/security', () => ({
  hardenWebContents: vi.fn()
}))

vi.mock('../src/main/dataOutput', () => ({
  writeDataPng: vi.fn(),
  writeDataXml: vi.fn()
}))

import { DisplayManager } from '../src/main/displayManager'

function makeHarness(initialConfig?: Partial<AppConfig>) {
  const config: AppConfig = { ...createDefaultConfig('C:\\tmp\\out'), ...initialConfig }
  const themes: ThemeConfig[] = structuredClone(DEFAULT_THEMES)
  const saveConfigSpy = vi.fn((patch?: Partial<AppConfig>) => {
    if (patch?.displays) config.displays = patch.displays
    if (patch?.activeThemeId) config.activeThemeId = patch.activeThemeId
    return config
  })

  const store = {
    config,
    themes,
    dataOutputDir: 'C:\\tmp\\out',
    program: [],
    history: [],
    verseList: [],
    saveConfig: saveConfigSpy,
    saveSession: vi.fn()
  }

  const db = {
    listBibles: () => [{ id: 'KJV', shortName: 'KJV', fullName: 'King James Version', language: 'en' }],
    getMeta: () => ({ id: 'KJV', shortName: 'KJV', fullName: 'King James Version', language: 'en', copyright: '' }),
    getVerses: () => [{ book: 43, chapter: 3, verse: 16, text: 'For God so loved the world' }]
  }

  const media = {
    resolveThemeUrls: (t: ThemeConfig) => t
  }

  const ndi = {
    getStatus: () => ({ runtimeFound: false, bridgeRunning: false, pipeConnected: false, framesSent: 0, activeSenders: {} }),
    configureSender: vi.fn(),
    sendFrame: vi.fn()
  }

  const obs = {
    baseUrl: 'http://127.0.0.1:45880',
    broadcast: vi.fn(),
    broadcastProgress: vi.fn()
  }

  const onConfigChanged = vi.fn()
  const onStateChanged = vi.fn()

  const dm = new DisplayManager(
    store as never,
    db as never,
    media as never,
    ndi as never,
    obs as never,
    () => ({ workerState: 'stopped', listening: false, lastTranscript: '', partialTranscript: '', modelName: '' }) as never,
    1,
    onStateChanged,
    undefined,
    onConfigChanged
  )

  return { dm, store, saveConfigSpy, onConfigChanged }
}

const DUAL_DISPLAYS: MockDisplay[] = [
  { id: 1, label: 'Primary', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1, internal: true, displayFrequency: 60 },
  { id: 2, label: 'Projector', bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, workArea: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, internal: false, displayFrequency: 60 }
]

describe('DisplayManager — winEnabled persistence across quit & display changes', () => {
  beforeEach(() => {
    mockState.createdWindows.length = 0
    mockState.displays = structuredClone(DUAL_DISPLAYS)
    mockState.primaryId = 1
  })

  it('keeps winEnabled true when Electron closes output window during prepareForQuit()', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(1)

    dm.prepareForQuit()
    outputWins[0].close()

    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('keeps winEnabled true when closeAll() tears down windows', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    dm.closeAll()

    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('keeps winEnabled true when recreating output window for transparency change', () => {
    const cfg = createDefaultConfig()
    cfg.activeThemeId = 'royal-blue'
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    store.config.activeThemeId = 'lower-third-broadcast'
    dm.syncDisplayOutputs()

    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(2)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('skips covering primary display when secondary monitor is unplugged while preserving winEnabled', () => {
    mockState.displays = [DUAL_DISPLAYS[0]]
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(0)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('sets winEnabled false when user closes the output window directly while app is running', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(1)

    outputWins[0].close()

    expect(store.config.displays[0].winEnabled).toBe(false)
    expect(saveConfigSpy).toHaveBeenCalledTimes(1)
  })

  it('sets winEnabled false when closeDisplayWindow() is called explicitly (e.g. Esc)', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    dm.closeDisplayWindow(1)

    expect(store.config.displays[0].winEnabled).toBe(false)
    expect(saveConfigSpy).toHaveBeenCalledTimes(1)
  })

  it('does not open a blank output window on startup when visible is false', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.syncDisplayOutputs()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(0)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('closes physical output window on hideLive() while preserving winEnabled and keeping offscreen NDI/data alive', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].dataEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.showLive({ book: 43, chapter: 3, verse: 16 })
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    const offscreenWins = mockState.createdWindows.filter((w) => Boolean((w.options.webPreferences as { offscreen?: boolean })?.offscreen))
    expect(outputWins).toHaveLength(1)
    expect(offscreenWins).toHaveLength(1)
    expect(outputWins[0].isDestroyed()).toBe(false)

    dm.hideLive()

    expect(dm.visible).toBe(false)
    expect(outputWins[0].isDestroyed()).toBe(true)
    expect(offscreenWins[0].isDestroyed()).toBe(false)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy.mock.calls.filter(([patch]) => patch?.displays)).toHaveLength(0)
  })

  it('re-opens physical output window on showLive() after hideLive() when winEnabled is true', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.showLive({ book: 43, chapter: 3, verse: 16 })
    dm.hideLive()
    dm.showLive({ book: 43, chapter: 3, verse: 17 })

    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(2)
    expect(outputWins[0].isDestroyed()).toBe(true)
    expect(outputWins[1].isDestroyed()).toBe(false)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(saveConfigSpy.mock.calls.filter(([patch]) => patch?.displays)).toHaveLength(0)
  })

  it('closes AutoPlay and mirrored physical windows on stopAutoPlay() without closing a live Bible window', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].source = 'Bible'
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    cfg.displays[1].source = 'AutoPlay'
    cfg.displays[1].winEnabled = true
    cfg.displays[1].screenIndex = 1
    cfg.displays[1].screenId = 2
    cfg.displays[2].source = 'Mirror2'
    cfg.displays[2].winEnabled = true
    cfg.displays[2].screenIndex = 1
    cfg.displays[2].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)
    store.verseList = [{ book: 43, chapter: 3, verse: 16 }] as never

    dm.startAutoPlay()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(3)

    dm.stopAutoPlay()

    expect(outputWins[0].isDestroyed()).toBe(false)
    expect(outputWins[1].isDestroyed()).toBe(true)
    expect(outputWins[2].isDestroyed()).toBe(true)
    expect(store.config.displays[0].winEnabled).toBe(true)
    expect(store.config.displays[1].winEnabled).toBe(true)
    expect(store.config.displays[2].winEnabled).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('does not flip winEnabled back via closed listener when syncDisplayOutputs closes a disabled window', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store, saveConfigSpy } = makeHarness(cfg)

    dm.visible = true
    dm.syncDisplayOutputs()
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(1)

    // Simulate config update disabling display window (without going through closeDisplayWindow)
    store.config.displays[0].winEnabled = false
    dm.syncDisplayOutputs()

    expect(outputWins[0].isDestroyed()).toBe(true)
    expect(saveConfigSpy).not.toHaveBeenCalled()
  })

  it('keeps newly created physical window hidden until handleOutputReady() and uses borderless topmost bounds without setFullScreen(true)', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm } = makeHarness(cfg)

    dm.showLive({ book: 43, chapter: 3, verse: 16 })
    const outputWins = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)
    expect(outputWins).toHaveLength(1)
    const win = outputWins[0]

    // Even after did-finish-load, wait for renderer's outputReady ACK before showing
    win.webContents.emit('did-finish-load')
    expect(win.show).not.toHaveBeenCalled()
    expect(win.showInactive).not.toHaveBeenCalled()
    expect(win.setFullScreen).not.toHaveBeenCalled()

    dm.handleOutputReady(1)
    expect(win.showInactive).toHaveBeenCalledTimes(1)
    expect(win.setFullScreen).not.toHaveBeenCalled()
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
    expect(win.webContents.invalidate).toHaveBeenCalled()
  })

  it('falls back to revealing physical window after 400ms if handleOutputReady() never arrives, unless hidden first', () => {
    vi.useFakeTimers()
    try {
      const cfg = createDefaultConfig()
      cfg.displays[0].winEnabled = true
      cfg.displays[0].screenIndex = 1
      cfg.displays[0].screenId = 2
      const { dm } = makeHarness(cfg)

      dm.showLive({ book: 43, chapter: 3, verse: 16 })
      const win1 = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)[0]
      win1.webContents.emit('did-finish-load')
      expect(win1.showInactive).not.toHaveBeenCalled()

      vi.advanceTimersByTime(410)
      expect(win1.showInactive).toHaveBeenCalledTimes(1)

      // If hidden before 400ms fallback fires, window closes and never flashes on screen
      dm.hideLive()
      dm.showLive({ book: 43, chapter: 3, verse: 17 })
      const win2 = mockState.createdWindows.filter((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)[1]
      win2.webContents.emit('did-finish-load')
      dm.hideLive()
      vi.advanceTimersByTime(500)
      expect(win2.isDestroyed()).toBe(true)
      expect(win2.showInactive).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('exposes pull-on-mount slides with monotonic seq and invalidates offscreen windows on handleSlidePainted()', () => {
    const cfg = createDefaultConfig()
    cfg.displays[0].winEnabled = true
    cfg.displays[0].ndiEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm } = makeHarness(cfg)

    dm.showLive({ book: 43, chapter: 3, verse: 16 })
    const s1 = dm.getSlideForDisplay(1, false)
    const s1Off = dm.getSlideForDisplay(1, true)
    expect(s1?.visible).toBe(true)
    expect(s1?.rawRef).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(s1Off?.seq).toBe(s1?.seq)

    dm.showLive({ book: 43, chapter: 3, verse: 17 })
    const s2 = dm.getSlideForDisplay(1, false)
    expect((s2?.seq ?? 0) > (s1?.seq ?? 0)).toBe(true)

    const offWin = mockState.createdWindows.find((w) => Boolean((w.options.webPreferences as { offscreen?: boolean })?.offscreen))!
    offWin.webContents.invalidate.mockClear()

    // Stale seq should be ignored
    dm.handleSlidePainted(1, s1!.seq)
    expect(offWin.webContents.invalidate).not.toHaveBeenCalled()

    // Current seq immediately invalidates offscreen window
    dm.handleSlidePainted(1, s2!.seq)
    expect(offWin.webContents.invalidate).toHaveBeenCalledTimes(1)
  })

  it('matches BrowserWindow backgroundColor to opaque Color themes instead of hardcoding black', () => {
    const cfg = createDefaultConfig()
    cfg.activeThemeId = 'blue-solid'
    cfg.displays[0].winEnabled = true
    cfg.displays[0].screenIndex = 1
    cfg.displays[0].screenId = 2
    const { dm, store } = makeHarness(cfg)
    store.themes.push({
      ...DEFAULT_THEMES[1],
      id: 'blue-solid',
      name: 'Blue Solid',
      background: 'Color',
      bgColor: '#FF08142E'
    })

    dm.showLive({ book: 43, chapter: 3, verse: 16 })
    const win = mockState.createdWindows.find((w) => !(w.options.webPreferences as { offscreen?: boolean })?.offscreen)!
    expect(win.options.backgroundColor).toBe('#08142E')
  })
})
