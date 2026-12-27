import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  isPackaged: false,
  version: '1.0.0',
  exists: false,
  ymlContent: ''
}))

const mockAutoUpdater = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  return {
    autoDownload: false,
    autoInstallOnAppQuit: true,
    allowPrerelease: false,
    requestHeaders: {} as Record<string, string>,
    checkForUpdates: vi.fn(async () => ({})),
    downloadUpdate: vi.fn(async () => []),
    quitAndInstall: vi.fn(),
    on(ev: string, fn: (...args: unknown[]) => void) {
      const list = listeners.get(ev) || []
      list.push(fn)
      listeners.set(ev, list)
    },
    emit(ev: string, ...args: unknown[]) {
      for (const fn of listeners.get(ev) || []) fn(...args)
    },
    removeAllListeners() {
      listeners.clear()
    }
  }
})

vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
  return {
    ...actual,
    default: {
      ...actual,
      existsSync: (p: string) => (String(p).endsWith('app-update.yml') ? state.exists : actual.existsSync(p)),
      readFileSync: (p: string, enc?: BufferEncoding) =>
        String(p).endsWith('app-update.yml') ? state.ymlContent : actual.readFileSync(p, enc)
    }
  }
})

vi.mock('electron', () => ({
  app: {
    get isPackaged() { return state.isPackaged },
    getVersion: () => state.version
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: mockAutoUpdater
}))

import { AppUpdater } from '../src/main/updater'
import { createDefaultConfig } from '../src/shared/defaults'

describe('AppUpdater', () => {
  beforeEach(() => {
    state.isPackaged = false
    state.version = '1.0.0'
    state.exists = false
    state.ymlContent = ''
    mockAutoUpdater.removeAllListeners()
    mockAutoUpdater.checkForUpdates.mockClear()
    mockAutoUpdater.downloadUpdate.mockClear()
    mockAutoUpdater.quitAndInstall.mockClear()
  })

  it('skips autoUpdater cleanly in dev mode without throwing', async () => {
    const cfg = createDefaultConfig()
    cfg.updateCheck = true
    const u = new AppUpdater(() => cfg, () => {})
    const res = await u.checkForUpdates(true)
    expect(res.state).toBe('dev')
    expect(res.currentVersion).toBe('1.0.0')
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('respects offlineMode even when packaged', async () => {
    state.isPackaged = true
    state.exists = true
    state.ymlContent = 'owner: realuser\nrepo: scriptureshow\n'
    const cfg = createDefaultConfig()
    cfg.offlineMode = true
    cfg.updateCheck = true
    const u = new AppUpdater(() => cfg, () => {})
    const res = await u.checkForUpdates(true)
    expect(res.state).toBe('idle')
    expect(res.message).toMatch(/Offline/i)
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('skips placeholder owner/repo safely', async () => {
    state.isPackaged = true
    state.exists = true
    state.ymlContent = 'owner: YOUR_GITHUB_USERNAME\nrepo: YOUR_REPO_NAME\n'
    const cfg = createDefaultConfig()
    cfg.updateCheck = true
    const u = new AppUpdater(() => cfg, () => {})
    const res = await u.checkForUpdates(true)
    expect(res.state).toBe('idle')
    expect(res.message).toMatch(/electron-builder\.yml/i)
    expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('tracks lifecycle events and calls cleanup before quitAndInstall', async () => {
    state.isPackaged = true
    state.exists = true
    state.ymlContent = 'owner: realuser\nrepo: scriptureshow\n'
    const order: string[] = []
    mockAutoUpdater.quitAndInstall.mockImplementation(() => { order.push('quitAndInstall') })

    const cfg = createDefaultConfig()
    cfg.updateCheck = true
    const u = new AppUpdater(() => cfg, () => { order.push('cleanup') })

    await u.checkForUpdates(true)
    expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledOnce()

    mockAutoUpdater.emit('update-available', { version: '1.0.1' })
    expect(u.getStatus().state).toBe('available')
    expect(u.getStatus().latestVersion).toBe('1.0.1')

    mockAutoUpdater.emit('download-progress', { percent: 64.4, bytesPerSecond: 102400 })
    expect(u.getStatus().state).toBe('downloading')
    expect(u.getStatus().percent).toBe(64)

    mockAutoUpdater.emit('update-downloaded', { version: '1.0.1' })
    expect(u.getStatus().state).toBe('downloaded')

    expect(u.installAndRestart()).toBe(true)
    expect(order).toEqual(['cleanup', 'quitAndInstall'])
  })
})
