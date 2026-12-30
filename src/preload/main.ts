import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AppConfig,
  AutoPlayTick,
  LiveState,
  MediaStatusEvent,
  ProgramItem,
  SearchOptions,
  ThemeConfig,
  VerseRef
} from '@shared/types'

const api = {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  saveConfig: (patch: Partial<AppConfig>) => ipcRenderer.invoke('config:save', patch),
  listFonts: () => ipcRenderer.invoke('fonts:list') as Promise<string[]>,
  registerMedia: (filePath: string) => ipcRenderer.invoke('media:register', filePath) as Promise<import('@shared/types').MediaAsset>,
  cleanupUnusedMedia: () => ipcRenderer.invoke('media:cleanup') as Promise<{ removed: number; freedBytes: number }>,
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  createProfileShortcut: (name: string) => ipcRenderer.invoke('profiles:shortcut', name),
  openNewInstance: (profile?: string) => ipcRenderer.invoke('app:newInstance', profile),
  openNdiMonitor: () => ipcRenderer.invoke('ndi:openMonitor'),
  openPath: (p: string) => ipcRenderer.invoke('shell:openPath', p),
  openDisplaySettings: () => ipcRenderer.invoke('shell:displaySettings'),
  setAlwaysOnTop: (on: boolean) => ipcRenderer.invoke('win:alwaysOnTop', on),
  getWinState: () => ipcRenderer.invoke('win:getState') as Promise<{ maximized: boolean; fullscreen: boolean }>,
  toggleMaximize: () => ipcRenderer.invoke('win:toggleMaximize') as Promise<{ maximized: boolean; fullscreen: boolean }>,
  toggleAppFullscreen: () => ipcRenderer.invoke('win:toggleFullscreen') as Promise<boolean>,
  toggleDisplayFullscreen: (displayId: 1 | 2 | 3 | 4) => ipcRenderer.invoke('display:toggleFullscreen', displayId) as Promise<boolean>,
  minimize: () => ipcRenderer.invoke('win:minimize'),
  exit: () => ipcRenderer.invoke('app:exit'),
  listScreens: () => ipcRenderer.invoke('screens:list'),

  // Bibles & Search
  listBibles: () => ipcRenderer.invoke('bible:list'),
  getChapter: (version: string, book: number, chapter: number) => ipcRenderer.invoke('bible:chapter', version, book, chapter),
  search: (opts: SearchOptions) => ipcRenderer.invoke('bible:search', opts),
  importBibleDialog: () => ipcRenderer.invoke('bible:importDialog'),
  removeBible: (id: string) => ipcRenderer.invoke('bible:remove', id),
  renameBible: (id: string, fullName: string, shortName: string) => ipcRenderer.invoke('bible:rename', id, fullName, shortName),
  listVerseDbs: () => ipcRenderer.invoke('versedb:list'),
  listTopics: (dbName: string) => ipcRenderer.invoke('versedb:topics', dbName),
  queryVerseDb: (dbName: string, topic: string) => ipcRenderer.invoke('versedb:query', dbName, topic),
  importVdbDialog: () => ipcRenderer.invoke('versedb:importDialog'),

  // Live / Preview / AutoPlay
  setMonitorMode: (mode: 'live' | 'preview') => ipcRenderer.invoke('live:setMonitorMode', mode),
  simulateTransition: (stage: 'start' | 'advance' | 'end') => ipcRenderer.invoke('live:simulateTransition', stage),
  setPreview: (ref: VerseRef) => ipcRenderer.invoke('live:preview', ref),
  showLive: (ref?: VerseRef, part?: number) => ipcRenderer.invoke('live:show', ref, part),
  toggleShowFreeze: () => ipcRenderer.invoke('live:toggleShowFreeze'),
  freezeVerse: (ref: VerseRef) => ipcRenderer.invoke('live:freezeVerse', ref),
  hideLive: () => ipcRenderer.invoke('live:hide'),
  setPart: (delta: number) => ipcRenderer.invoke('live:setPart', delta),
  setHighlight: (text: string) => ipcRenderer.invoke('live:highlight', text),
  saveScreenshot: (displayId: number) => ipcRenderer.invoke('monitor:screenshot', displayId),
  autoPlayStart: () => ipcRenderer.invoke('autoplay:start'),
  autoPlayPause: () => ipcRenderer.invoke('autoplay:pause'),
  autoPlayStop: () => ipcRenderer.invoke('autoplay:stop'),
  autoPlayStep: (delta: number) => ipcRenderer.invoke('autoplay:step', delta),

  // Themes & Files
  saveThemes: (themes: ThemeConfig[]) => ipcRenderer.invoke('themes:save', themes) as Promise<ThemeConfig[]>,
  importThmDialog: () => ipcRenderer.invoke('themes:importThm'),
  exportThmDialog: (theme: ThemeConfig) => ipcRenderer.invoke('themes:exportThm', theme),
  browseMediaDialog: (kind: 'image' | 'video' | 'folder') => ipcRenderer.invoke('dialog:browse', kind),

  // Program (.prg) / VerseList (.vls) / PlayList (.pls)
  setProgram: (items: ProgramItem[]) => ipcRenderer.invoke('program:set', items),
  setProgramIndex: (idx: number) => ipcRenderer.invoke('program:setIndex', idx) as Promise<number>,
  loadPrgDialog: () => ipcRenderer.invoke('program:load'),
  savePrgDialog: (items: ProgramItem[]) => ipcRenderer.invoke('program:save', items),
  setVerseList: (refs: VerseRef[]) => ipcRenderer.invoke('vls:set', refs),
  loadVlsDialog: (append?: boolean) => ipcRenderer.invoke('vls:load', append),
  saveVlsDialog: (refs: VerseRef[]) => ipcRenderer.invoke('vls:save', refs),
  loadPlsDialog: () => ipcRenderer.invoke('pls:load'),
  savePlsDialog: () => ipcRenderer.invoke('pls:save'),

  // NDI
  ndiRefreshSources: () => ipcRenderer.invoke('ndi:refreshSources'),
  ndiConnectReceiver: (id: string, sourceName: string, bandwidth: string, wantAudio: boolean) =>
    ipcRenderer.invoke('ndi:connectReceiver', id, sourceName, bandwidth, wantAudio),
  ndiDisconnectReceiver: (id: string) => ipcRenderer.invoke('ndi:disconnectReceiver', id),
  ndiStatus: () => ipcRenderer.invoke('ndi:status'),
  onNdiFrame: (cb: (msg: unknown) => void) => {
    const fn = (_e: unknown, m: unknown) => cb(m)
    ipcRenderer.on('ndi:frame', fn)
    return () => { ipcRenderer.removeListener('ndi:frame', fn) }
  },
  onNdiAudio: (cb: (ev: { sampleRate: number; pcmBase64: string }) => void) => {
    const fn = (_e: unknown, m: { sampleRate: number; pcmBase64: string }) => cb(m)
    ipcRenderer.on('ndi:audio', fn)
    return () => { ipcRenderer.removeListener('ndi:audio', fn) }
  },

  // Voice
  voiceStart: () => ipcRenderer.invoke('voice:start'),
  voiceStop: () => ipcRenderer.invoke('voice:stop'),
  voiceListen: (on: boolean) => ipcRenderer.invoke('voice:listen', on),
  voicePushPcm: (ab: ArrayBuffer) => ipcRenderer.send('voice:pcm', ab),
  voiceTestTranscript: (text: string) => ipcRenderer.invoke('voice:testTranscript', text),

  // Auto-Updater
  getUpdateStatus: () => ipcRenderer.invoke('updater:status'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),

  // System Readiness & 1-Click Installer
  checkSystem: () => ipcRenderer.invoke('system:check') as Promise<import('@shared/types').SystemReadiness>,
  installNdi: () => ipcRenderer.invoke('system:installNdi') as Promise<{ ok: boolean; readiness: import('@shared/types').SystemReadiness }>,
  setupVoice: (opts?: { skipModels?: boolean }) =>
    ipcRenderer.invoke('system:setupVoice', opts) as Promise<{ ok: boolean; readiness: import('@shared/types').SystemReadiness }>,
  installVoiceOffline: () =>
    ipcRenderer.invoke('system:installVoiceOffline') as Promise<{ ok: boolean; canceled?: boolean; readiness: import('@shared/types').SystemReadiness }>,
  cancelSetup: () => ipcRenderer.invoke('system:cancelSetup') as Promise<boolean>,

  // Subscriptions
  onState: (cb: (s: LiveState) => void) => {
    const fn = (_e: unknown, s: LiveState) => cb(s)
    ipcRenderer.on('state:update', fn)
    return () => { ipcRenderer.removeListener('state:update', fn) }
  },
  onConfigUpdate: (cb: (c: AppConfig) => void) => {
    const fn = (_e: unknown, c: AppConfig) => cb(c)
    ipcRenderer.on('config:update', fn)
    return () => { ipcRenderer.removeListener('config:update', fn) }
  },
  onThemesUpdate: (cb: (t: ThemeConfig[]) => void) => {
    const fn = (_e: unknown, t: ThemeConfig[]) => cb(t)
    ipcRenderer.on('themes:update', fn)
    return () => { ipcRenderer.removeListener('themes:update', fn) }
  },
  onAutoPlayTick: (cb: (t: AutoPlayTick) => void) => {
    const fn = (_e: unknown, t: AutoPlayTick) => cb(t)
    ipcRenderer.on('autoplay:tick', fn)
    return () => { ipcRenderer.removeListener('autoplay:tick', fn) }
  },
  onMediaStatus: (cb: (m: MediaStatusEvent) => void) => {
    const fn = (_e: unknown, m: MediaStatusEvent) => cb(m)
    ipcRenderer.on('media:status', fn)
    return () => { ipcRenderer.removeListener('media:status', fn) }
  },
  onShortcut: (cb: (id: string) => void) => {
    const fn = (_e: unknown, id: string) => cb(id)
    ipcRenderer.on('shortcut', fn)
    return () => { ipcRenderer.removeListener('shortcut', fn) }
  },
  onWinState: (cb: (s: { maximized: boolean; fullscreen: boolean }) => void) => {
    const fn = (_e: unknown, s: { maximized: boolean; fullscreen: boolean }) => cb(s)
    ipcRenderer.on('win:state', fn)
    return () => { ipcRenderer.removeListener('win:state', fn) }
  },
  onSetupProgress: (cb: (ev: import('@shared/types').SetupProgressEvent) => void) => {
    const fn = (_e: unknown, ev: import('@shared/types').SetupProgressEvent) => cb(ev)
    ipcRenderer.on('system:setupProgress', fn)
    return () => { ipcRenderer.removeListener('system:setupProgress', fn) }
  }
}

contextBridge.exposeInMainWorld('scriptureShow', api)
export type ScriptureShowApi = typeof api
