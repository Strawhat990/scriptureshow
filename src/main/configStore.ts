import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { createDefaultConfig, deepMergeConfig, DEFAULT_THEMES, SKIN_PRESETS } from '@shared/defaults'
import type { AppConfig, HistoryItem, ProgramItem, ThemeConfig, VerseRef } from '@shared/types'

export class ConfigStore {
  public readonly baseDir: string
  public readonly profilesDir: string
  public readonly themesDir: string
  public readonly biblesDir: string
  public readonly dataOutputDir: string
  public readonly profileName: string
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

    this.config = this.loadConfig()
    this.themes = this.loadThemes()
    this.loadSession()
  }

  private loadConfig(): AppConfig {
    const def = createDefaultConfig(this.dataOutputDir)
    def.profile = this.profileName
    if (fs.existsSync(this.configPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'))
        const merged = deepMergeConfig(def, raw)
        merged.displays = merged.displays.map((d) => ({
          ...d,
          dataFolder: d.dataFolder || this.dataOutputDir
        })) as AppConfig['displays']
        // One-time migration to BibleShow classic sky-blue 4-column UI (check raw, not merged default!)
        const rawLayoutVersion = typeof raw?.uiLayoutVersion === 'number' ? raw.uiLayoutVersion : 0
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
        // One-time migration to bilingual reference-matched layout defaults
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
        // One-time migration to standalone Voice panel visible by default
        if (rawLayoutVersion < 4) {
          merged.uiLayoutVersion = 4
          merged.panels = {
            ...merged.panels,
            voice: { ...merged.panels.voice, visible: true }
          }
          dirty = true
        }
        // Strip removed dead config keys cleanly if present on disk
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
      } catch {
        this.backupCorrupt(this.configPath)
        return def
      }
    }
    return def
  }

  private loadThemes(): ThemeConfig[] {
    if (fs.existsSync(this.themesPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.themesPath, 'utf8'))
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Migrate legacy lower-third-broadcast box plates & untouched legacy text sizes (72/64) to bilingual auto-fit defaults
          const ltDefault = DEFAULT_THEMES.find((t) => t.id === 'lower-third-broadcast')
          return parsed.map((t: ThemeConfig) => {
            let next = t
            if (next.id === 'lower-third-broadcast' && !next.refBoxStyle && ltDefault) {
              next = { ...next, refBoxStyle: ltDefault.refBoxStyle, verseBoxStyle: ltDefault.verseBoxStyle }
            }
            if (next.verseStyle && (next.verseStyle.maxSize === 72 || (next.id === 'royal-blue' && next.verseStyle.maxSize <= 100))) {
              next = { ...next, verseStyle: { ...next.verseStyle, maxSize: 150 } }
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
            if (next.symmetricalLayout && (next.id === 'royal-blue' || next.id === 'classic-black') && (next.layMargin === 3 || (next.id === 'royal-blue' && next.layMargin === 0.5))) {
              next = { ...next, layMargin: 4, layProp: 13 }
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
        }
      } catch {
        this.backupCorrupt(this.themesPath)
      }
    }
    this.saveThemes(DEFAULT_THEMES)
    return structuredClone(DEFAULT_THEMES)
  }

  private loadSession(): void {
    if (!fs.existsSync(this.statePath)) return
    try {
      const s = JSON.parse(fs.readFileSync(this.statePath, 'utf8'))
      if (Array.isArray(s.program)) this.program = s.program
      if (Array.isArray(s.history)) this.history = s.history.slice(0, 200)
      if (Array.isArray(s.verseList)) this.verseList = s.verseList
    } catch {
      this.backupCorrupt(this.statePath)
    }
  }

  private backupCorrupt(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.copyFileSync(filePath, `${filePath}.bak.${Date.now()}`)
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
    this.themes = themes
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

  private atomicWrite(filePath: string, data: string): void {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, data, 'utf8')
    fs.renameSync(tmp, filePath)
  }
}
