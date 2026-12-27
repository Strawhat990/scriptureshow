import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { AppConfig, UpdateStatus } from '@shared/types'

/**
 * Safe GitHub Releases auto-updater wrapper for ScriptureShow.
 * - Never crashes in dev mode (electron.exe .)
 * - Respects offlineMode and unconfigured placeholder owner/repo
 * - Never auto-restarts mid-service (operator explicitly clicks "Restart & Install")
 * - Optional private-repo support via GH_TOKEN environment variable (never persisted)
 * - Runs graceful teardown of NdiBridge/Voice/OBS before NSIS overwrites files
 */
export class AppUpdater extends EventEmitter {
  private status: UpdateStatus
  private initialized = false
  private installing = false

  constructor(
    private readonly getConfig: () => AppConfig,
    private readonly onBeforeQuitInstall: () => void
  ) {
    super()
    const currentVersion = app.getVersion()
    this.status = {
      state: app.isPackaged ? 'idle' : 'dev',
      currentVersion,
      message: app.isPackaged ? undefined : 'Dev mode — auto-update runs on installed .exe'
    }
  }

  public getStatus(): UpdateStatus {
    return this.status
  }

  public isInstalling(): boolean {
    return this.installing
  }

  private setStatus(next: Partial<UpdateStatus>): void {
    this.status = {
      ...this.status,
      ...next,
      currentVersion: app.getVersion()
    }
    this.emit('status', this.status)
  }

  private isFeedConfigured(): { ok: boolean; reason?: string } {
    if (!app.isPackaged) {
      return { ok: false, reason: 'Dev mode — auto-update runs on installed .exe' }
    }
    const updateYmlPath = path.join(process.resourcesPath || '', 'app-update.yml')
    if (!fs.existsSync(updateYmlPath)) {
      return { ok: false, reason: 'Update feed not configured in this build' }
    }
    try {
      const yml = fs.readFileSync(updateYmlPath, 'utf8')
      if (yml.includes('YOUR_GITHUB_USERNAME') || yml.includes('YOUR_REPO_NAME')) {
        return { ok: false, reason: 'Set GitHub owner/repo in electron-builder.yml before releasing' }
      }
    } catch {
      return { ok: false, reason: 'Could not read app-update.yml' }
    }
    return { ok: true }
  }

  private ensureInitialized(): void {
    if (this.initialized) return
    this.initialized = true

    autoUpdater.autoDownload = Boolean(this.getConfig().autoDownloadUpdates)
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.allowPrerelease = false

    // Optional private GitHub repo token read strictly from process environment
    if (process.env.GH_TOKEN) {
      autoUpdater.requestHeaders = {
        ...autoUpdater.requestHeaders,
        Authorization: `token ${process.env.GH_TOKEN}`
      }
    }

    autoUpdater.on('checking-for-update', () => {
      this.setStatus({ state: 'checking', error: undefined, message: 'Checking GitHub Releases…' })
    })
    autoUpdater.on('update-available', (info) => {
      this.setStatus({
        state: 'available',
        latestVersion: info.version,
        percent: 0,
        error: undefined,
        message: `Version ${info.version} available`
      })
    })
    autoUpdater.on('update-not-available', () => {
      this.setStatus({
        state: 'not-available',
        percent: undefined,
        bytesPerSecond: undefined,
        error: undefined,
        message: 'Up to date'
      })
    })
    autoUpdater.on('download-progress', (p) => {
      this.setStatus({
        state: 'downloading',
        percent: Math.round(p.percent),
        bytesPerSecond: p.bytesPerSecond,
        error: undefined,
        message: `Downloading ${Math.round(p.percent)}%`
      })
    })
    autoUpdater.on('update-downloaded', (info) => {
      this.setStatus({
        state: 'downloaded',
        latestVersion: info.version,
        percent: 100,
        bytesPerSecond: undefined,
        error: undefined,
        message: `v${info.version} ready — restart to install`
      })
    })
    autoUpdater.on('error', (err) => {
      this.setStatus({
        state: 'error',
        error: err instanceof Error ? err.message : String(err),
        message: 'Update check failed'
      })
    })
  }

  public syncAutoDownloadPreference(): void {
    if (this.initialized) {
      autoUpdater.autoDownload = Boolean(this.getConfig().autoDownloadUpdates)
    }
  }

  public async checkForUpdates(manual = false): Promise<UpdateStatus> {
    const cfg = this.getConfig()
    if (cfg.offlineMode) {
      this.setStatus({ state: 'idle', error: undefined, message: 'Offline mode enabled' })
      return this.status
    }
    const feed = this.isFeedConfigured()
    if (!feed.ok) {
      this.setStatus({
        state: app.isPackaged ? 'idle' : 'dev',
        error: undefined,
        message: feed.reason
      })
      return this.status
    }
    if (!manual && !cfg.updateCheck) return this.status

    this.ensureInitialized()
    autoUpdater.autoDownload = Boolean(cfg.autoDownloadUpdates)
    try {
      await autoUpdater.checkForUpdates()
    } catch (err) {
      this.setStatus({
        state: 'error',
        error: err instanceof Error ? err.message : String(err),
        message: 'Update check failed'
      })
    }
    return this.status
  }

  public async downloadUpdate(): Promise<UpdateStatus> {
    const feed = this.isFeedConfigured()
    if (!feed.ok || this.getConfig().offlineMode) return this.status
    this.ensureInitialized()
    try {
      await autoUpdater.downloadUpdate()
    } catch (err) {
      this.setStatus({
        state: 'error',
        error: err instanceof Error ? err.message : String(err),
        message: 'Download failed'
      })
    }
    return this.status
  }

  public installAndRestart(): boolean {
    if (this.status.state !== 'downloaded' || this.installing) return false
    this.installing = true
    try {
      this.onBeforeQuitInstall()
    } catch {
      // ensure quitAndInstall still proceeds cleanly
    }
    autoUpdater.quitAndInstall(false, true)
    return true
  }
}
