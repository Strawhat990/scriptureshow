import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import {
  createDefaultConfig,
  deepMergeConfig,
  DEFAULT_THEMES,
  sanitizeThemeForDisk,
  SKIN_PRESETS
} from '@shared/defaults'
import type { AppConfig, HistoryItem, ProgramItem, ThemeConfig, VerseRef } from '@shared/types'

export const CURRENT_THEMES_MIGRATION_VERSION = 2

function isValidThemeEntry(t: unknown): t is ThemeConfig {
  return Boolean(t && typeof t === 'object' && typeof (t as ThemeConfig).id === 'string' && typeof (t as ThemeConfig).name === 'string')
}

export class ConfigStore {
  public readonly baseDir: string
  public readonly profilesDir: string
  public readonly themesDir: string
  public readonly biblesDir: string
  public readonly dataOutputDir: string
  public readonly profileName: string
  public readonly isFreshConfig: boolean
  private readonly configPath: string
  private readonly themesPath: string
  private readonly statePath: string
  public config: AppConfig
  public themes: ThemeConfig[]
  public program: ProgramItem[] = []
  public history: HistoryItem[] = []
  public verseList: VerseRef[] = []

  constructor(profileName = 'Default') {
    this.profileName = profileName.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'Default'
    this.baseDir = path.join(app.getPath('userData'), 'ScriptureShow')
    this.profilesDir = path.join(this.baseDir, 'profiles', this.profileName)
    this.themesDir = path.join(this.baseDir, 'themes')
    this.biblesDir = path.join(this.baseDir, 'bibles')
    this.dataOutputDir = path.join(this.baseDir, 'output')

    for (const d of [this.baseDir, this.profilesDir, this.themesDir, this.biblesDir, this.dataOutputDir]) {
      fs.mkdirSync(d, { recursive: true })
    }

    this.configPath = path.join(this.profilesDir, 'config.json')
    this.themesPath = path.join(this.themesDir, 'themes.json')
    this.statePath = path.join(this.profilesDir, 'session.json')

    this.isFreshConfig = !fs.existsSync(this.configPath) && !fs.existsSync(`${this.configPath}.bak`)
    this.config = this.loadConfig()
    this.themes = this.loadThemes()
    this.loadSession()
  }

  private readJsonWithBackup<T>(filePath: string, validate: (v: unknown) => v is T): { data: T; fromBackup: boolean } | null {
    const candidates: Array<{ p: string; isBak: boolean }> = [
      { p: filePath, isBak: false },
      { p: `${filePath}.bak`, isBak: true }
    ]
    let sawCorruptMain = false
    for (const { p, isBak } of candidates) {
      if (!fs.existsSync(p)) continue
      try {
        const raw = fs.readFileSync(p, 'utf8')
        if (!raw.trim()) throw new Error('Empty JSON file')
        const parsed = JSON.parse(raw)
        if (!validate(parsed)) throw new Error('Schema validation failed')
        if (isBak && sawCorruptMain) {
          // Restore last-known-good backup to primary path cleanly
          try {
            this.atomicWrite(filePath, JSON.stringify(parsed, null, 2), false)
          } catch {}
        }
        return { data: parsed, fromBackup: isBak }
      } catch {
        if (!isBak) {
          sawCorruptMain = true
          this.backupCorrupt(filePath)
        }
      }
    }
    return null
  }

  private loadConfig(): AppConfig {
    const def = createDefaultConfig(this.dataOutputDir)
    def.profile = this.profileName
    // Preserve unset themesMigrationVersion on pre-existing config files so one-time theme migration runs once
    const loaded = this.readJsonWithBackup<Record<string, unknown>>(
      this.configPath,
      (v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
    )
    if (loaded) {
      const raw = loaded.data
      const merged = deepMergeConfig(def, raw as Partial<AppConfig>)
      merged.displays = merged.displays.map((d) => ({
        ...d,
        dataFolder: d.dataFolder || this.dataOutputDir
      })) as AppConfig['displays']
      // Check raw version (NOT merged default!) so one-time migrations run strictly once
      const rawLayoutVersion = typeof raw?.uiLayoutVersion === 'number' ? raw.uiLayoutVersion : 0
      merged.themesMigrationVersion = typeof raw?.themesMigrationVersion === 'number' ? raw.themesMigrationVersion : 0
      let dirty = false
      if (rawLayoutVersion < 2) {
        merged.uiLayoutVersion = 2
        merged.nightMode = false
        merged.skin = { ...SKIN_PRESETS[0] }
        merged.brwColorBooks = false
        merged.brwFontSize = Math.max(14, merged.brwFontSize || 15)
        merged.voice = { ...merged.voice, pauseOnManualClick: true }
        merged.panels = {
          ...merged.panels,
          voice: { ...merged.panels.voice, visible: false }
        }
        dirty = true
      }
      if (rawLayoutVersion < 3) {
        merged.uiLayoutVersion = 3
        merged.aspect = {
          ...merged.aspect,
          refAllBooks: true,
          addAcronym: false,
          showVersionTag: true,
          dualGapPct: 7,
          secondaryScalePct: 88,
          lineHeight: 1.3
        }
        dirty = true
      }
      if (rawLayoutVersion < 4) {
        merged.uiLayoutVersion = 4
        merged.panels = {
          ...merged.panels,
          voice: { ...merged.panels.voice, visible: true }
        }
        dirty = true
      }
      if (rawLayoutVersion < 5) {
        merged.uiLayoutVersion = 5
        merged.aspect = {
          ...merged.aspect,
          dualGapPct: 3.5,
          secondaryScalePct: 95,
          lineHeight: 1.14
        }
        dirty = true
      }
      if (rawLayoutVersion < 6) {
        merged.uiLayoutVersion = 6
        const validProfiles = new Set(['auto', 'whisper-turbo', 'dev-4gb', 'cpu'])
        const legacyProfile = String(merged.voice?.profile || 'auto')
        merged.voice = {
          ...merged.voice,
          profile: (validProfiles.has(legacyProfile) ? legacyProfile : 'auto') as AppConfig['voice']['profile'],
          languageMode: 'en'
        }
        delete (merged.voice as unknown as Record<string, unknown>).enableConsensusVoter
        dirty = true
      }
      const clean = merged as unknown as Record<string, unknown>
      for (const k of ['refAddAcronym', 'refAllBooks', 'brwFontStyle', 'customTranslations']) {
        if (k in clean) { delete clean[k]; dirty = true }
      }
      if (merged.autoPlay && 'splitPos' in (merged.autoPlay as unknown as Record<string, unknown>)) {
        delete (merged.autoPlay as unknown as Record<string, unknown>).splitPos
        dirty = true
      }
      if (dirty) {
        this.atomicWrite(this.configPath, JSON.stringify(merged, null, 2))
      }
      return merged
    }
    return def
  }

  private loadThemes(): ThemeConfig[] {
    const loaded = this.readJsonWithBackup<ThemeConfig[]>(
      this.themesPath,
      (v): v is ThemeConfig[] => Array.isArray(v) && v.length > 0 && v.some(isValidThemeEntry)
    )
    if (loaded) {
      let themes = loaded.data.filter(isValidThemeEntry)
      const themeMigVer = typeof this.config.themesMigrationVersion === 'number' ? this.config.themesMigrationVersion : 0
      // Run legacy style migrations STRICTLY ONCE so future restarts/updates never revert user edits!
      if (themeMigVer < CURRENT_THEMES_MIGRATION_VERSION) {
        const ltDefault = DEFAULT_THEMES.find((t) => t.id === 'lower-third-broadcast')
        themes = themes.map((t: ThemeConfig) => {
          let next = t
          if (next.id === 'lower-third-broadcast' && !next.refBoxStyle && ltDefault) {
            next = { ...next, refBoxStyle: ltDefault.refBoxStyle, verseBoxStyle: ltDefault.verseBoxStyle }
          }
          if (next.verseStyle && (next.verseStyle.maxSize === 72 || (next.id === 'royal-blue' && next.verseStyle.maxSize <= 100))) {
            next = { ...next, verseStyle: { ...next.verseStyle, maxSize: 180 } }
          }
          if (themeMigVer < 2 && next.symmetricalLayout && !next.isLowerThird && next.id !== 'lower-third-broadcast') {
            next = {
              ...next,
              layMargin: next.layMargin >= 3 ? 1.5 : next.layMargin,
              layProp: next.layProp >= 12 ? 9.5 : next.layProp,
              verseStyle: next.verseStyle && next.verseStyle.maxSize === 150
                ? { ...next.verseStyle, maxSize: 180 }
                : next.verseStyle
            }
          }
          if (next.refStyle && (next.refStyle.maxSize === 64 || (next.id === 'royal-blue' && next.refStyle.color === '#FFFDE68A'))) {
            next = {
              ...next,
              refStyle: {
                ...next.refStyle,
                maxSize: 84,
                color: next.refStyle.color === '#FFFDE68A' || next.refStyle.color === '#FFECECC5' ? '#FFFDE047' : next.refStyle.color
              }
            }
          }
          if (themeMigVer < 1 && next.symmetricalLayout && (next.id === 'royal-blue' || next.id === 'classic-black') && (next.layMargin === 3 || (next.id === 'royal-blue' && next.layMargin === 0.5))) {
            next = { ...next, layMargin: 1.5, layProp: 9.5 }
          }
          const addDevanagari = (fam: string) =>
            fam && fam.includes('Noto Sans Tamil') && !fam.includes('Noto Sans Devanagari')
              ? fam.replace('Noto Sans Tamil', 'Noto Sans Tamil, Noto Sans Devanagari')
              : fam
          if (next.refStyle) {
            next = { ...next, refStyle: { ...next.refStyle, fontFamily: addDevanagari(next.refStyle.fontFamily) } }
          }
          if (next.verseStyle) {
            next = { ...next, verseStyle: { ...next.verseStyle, fontFamily: addDevanagari(next.verseStyle.fontFamily) } }
          }
          return next
        })
        this.saveThemes(themes)
        this.config.themesMigrationVersion = CURRENT_THEMES_MIGRATION_VERSION
        this.saveConfig()
      }
      return themes
    }
    this.config.themesMigrationVersion = CURRENT_THEMES_MIGRATION_VERSION
    this.saveConfig()
    this.saveThemes(DEFAULT_THEMES)
    return structuredClone(DEFAULT_THEMES)
  }

  private loadSession(): void {
    const loaded = this.readJsonWithBackup<Record<string, unknown>>(
      this.statePath,
      (v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v))
    )
    if (!loaded) return
    const s = loaded.data
    if (Array.isArray(s.program)) this.program = s.program as ProgramItem[]
    if (Array.isArray(s.history)) this.history = (s.history as HistoryItem[]).slice(0, 200)
    if (Array.isArray(s.verseList)) this.verseList = s.verseList as VerseRef[]
  }

  private backupCorrupt(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.copyFileSync(filePath, `${filePath}.corrupt.${Date.now()}`)
      }
    } catch {
      // ignore backup failure
    }
  }

  saveConfig(next?: Partial<AppConfig>): AppConfig {
    if (next) {
      this.config = deepMergeConfig(this.config, next)
    }
    this.atomicWrite(this.configPath, JSON.stringify(this.config, null, 2))
    return this.config
  }

  saveThemes(themes: ThemeConfig[]): ThemeConfig[] {
    const sanitized = themes.filter(isValidThemeEntry).map(sanitizeThemeForDisk)
    if (!sanitized.length) {
      throw new Error('Refused to save empty themes list')
    }
    this.themes = sanitized
    this.atomicWrite(this.themesPath, JSON.stringify(this.themes, null, 2))
    return this.themes
  }

  saveSession(): void {
    this.atomicWrite(
      this.statePath,
      JSON.stringify({
        program: this.program,
        history: this.history.slice(0, 200),
        verseList: this.verseList
      })
    )
  }

  listProfiles(): string[] {
    const pRoot = path.join(this.baseDir, 'profiles')
    if (!fs.existsSync(pRoot)) return ['Default']
    const dirs = fs
      .readdirSync(pRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
    return dirs.length ? dirs : ['Default']
  }

  private atomicWrite(filePath: string, data: string, updateBackup = true): void {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
    const fd = fs.openSync(tmp, 'w', 0o644)
    try {
      const buf = Buffer.from(data, 'utf8')
      fs.writeSync(fd, buf, 0, buf.length, 0)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }

    // Keep last-known-good .bak copy before replacing the target file
    if (updateBackup && fs.existsSync(filePath)) {
      try {
        const st = fs.statSync(filePath)
        if (st.size > 2) {
          fs.copyFileSync(filePath, `${filePath}.bak`)
        }
      } catch {
        // never block primary save on backup copy error
      }
    }

    let lastErr: unknown = null
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        fs.renameSync(tmp, filePath)
        return
      } catch (err: unknown) {
        lastErr = err
        const code = (err as NodeJS.ErrnoException)?.code
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
          const waitUntil = Date.now() + 25 * (attempt + 1)
          while (Date.now() < waitUntil) {
            // brief synchronous retry window for Windows AV/indexer locks
          }
          continue
        }
        break
      }
    }
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
    } catch {}
    throw lastErr || new Error(`Failed to write ${filePath}`)
  }
}
