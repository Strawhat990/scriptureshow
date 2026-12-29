import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let fakeUserData = ''

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'userData' ? fakeUserData : fakeUserData)
  }
}))

import { ConfigStore, CURRENT_THEMES_MIGRATION_VERSION } from '../src/main/configStore'
import { DEFAULT_THEMES, sanitizeThemeForDisk } from '../src/shared/defaults'

describe('ConfigStore verse theme & style persistence', () => {
  beforeEach(() => {
    fakeUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'scriptureshow-themes-'))
  })

  afterEach(() => {
    fs.rmSync(fakeUserData, { recursive: true, force: true })
  })

  it('strips ephemeral loopback media URLs before saving themes.json', () => {
    const cleaned = sanitizeThemeForDisk({
      ...DEFAULT_THEMES[0],
      bgPicPath: 'C:/media/bg.png',
      bgPicUrl: 'http://127.0.0.1:45880/media/bg.png',
      bgVidPath: 'C:/media/clip.mp4',
      bgVidUrl: 'http://127.0.0.1:45880/media/clip.mp4',
      bgVidPosterUrl: 'http://127.0.0.1:45880/media/clip_poster.jpg',
      bgVidStart: 4.5,
      bgVidEnd: 12.25,
      bgVidPaused: true
    })
    expect('bgPicUrl' in cleaned).toBe(false)
    expect('bgVidUrl' in cleaned).toBe(false)
    expect('bgVidPosterUrl' in cleaned).toBe(false)
    expect(cleaned.bgVidStart).toBe(4.5)
    expect(cleaned.bgVidEnd).toBe(12.25)
    expect(cleaned.bgVidPaused).toBe(true)
    expect(cleaned.bgVidPath).toBe('C:/media/clip.mp4')
  })

  it('preserves user verse style edits across restarts (no repeated migration overwrite)', () => {
    const store1 = new ConfigStore('Default')
    expect(store1.config.themesMigrationVersion).toBe(CURRENT_THEMES_MIGRATION_VERSION)

    // Intentionally set values that previously triggered loadThemes() overwrite on EVERY launch!
    const customThemes = store1.themes.map((t) =>
      t.id === 'royal-blue'
        ? {
            ...t,
            layMargin: 3,
            layProp: 10,
            background: 'Video' as const,
            bgVidPath: 'C:/media/worship.mp4',
            bgVidUrl: 'http://127.0.0.1:45880/media/worship.mp4',
            bgVidStart: 5.5,
            bgVidEnd: 15.0,
            bgVidPaused: true,
            bgVidDuration: 30,
            refStyle: { ...t.refStyle, maxSize: 64, color: '#FFFDE68A' },
            verseStyle: { ...t.verseStyle, maxSize: 80, fontFamily: 'Georgia, serif' }
          }
        : t
    )
    const customTheme = {
      ...structuredClone(DEFAULT_THEMES[0]),
      id: 'sunday-custom',
      name: 'Sunday Morning Custom',
      verseStyle: { ...DEFAULT_THEMES[0].verseStyle, maxSize: 92, color: '#FFFEF08A' }
    }
    store1.saveThemes([...customThemes, customTheme])
    store1.saveConfig({ activeThemeId: 'sunday-custom' })

    // Verify disk file has no ephemeral URLs
    const themesPath = path.join(store1.themesDir, 'themes.json')
    const rawText = fs.readFileSync(themesPath, 'utf8')
    expect(rawText).not.toContain('http://127.0.0.1:')

    // Simulate app close & reopen (and post-update relaunch)
    const store2 = new ConfigStore('Default')
    expect(store2.config.activeThemeId).toBe('sunday-custom')
    const rb = store2.themes.find((t) => t.id === 'royal-blue')!
    expect(rb.verseStyle.maxSize).toBe(80)
    expect(rb.verseStyle.fontFamily).toBe('Georgia, serif')
    expect(rb.refStyle.maxSize).toBe(64)
    expect(rb.refStyle.color).toBe('#FFFDE68A')
    expect(rb.layMargin).toBe(3)
    expect(rb.layProp).toBe(10)
    expect(rb.bgVidPath).toBe('C:/media/worship.mp4')
    expect(rb.bgVidStart).toBe(5.5)
    expect(rb.bgVidEnd).toBe(15.0)
    expect(rb.bgVidPaused).toBe(true)
    const sc = store2.themes.find((t) => t.id === 'sunday-custom')!
    expect(sc.name).toBe('Sunday Morning Custom')
    expect(sc.verseStyle.maxSize).toBe(92)
    expect(sc.verseStyle.color).toBe('#FFFEF08A')
  })

  it('recovers custom themes from themes.json.bak if themes.json is corrupted', () => {
    const store1 = new ConfigStore('Default')
    const custom = {
      ...structuredClone(DEFAULT_THEMES[0]),
      id: 'saved-forever',
      name: 'Saved Forever'
    }
    store1.saveThemes([...store1.themes, custom])
    // Second write guarantees .bak holds the saved custom theme
    store1.saveThemes(
      store1.themes.map((t) => (t.id === 'saved-forever' ? { ...t, layMargin: 6 } : t))
    )

    const themesPath = path.join(store1.themesDir, 'themes.json')
    expect(fs.existsSync(`${themesPath}.bak`)).toBe(true)

    // Corrupt primary themes.json (simulates power cut / killed write)
    fs.writeFileSync(themesPath, '{broken json', 'utf8')

    const store2 = new ConfigStore('Default')
    expect(store2.themes.some((t) => t.id === 'saved-forever')).toBe(true)
    // Corrupt file preserved for forensics
    const dirFiles = fs.readdirSync(store1.themesDir)
    expect(dirFiles.some((f) => f.startsWith('themes.json.corrupt.'))).toBe(true)
    // Primary themes.json healed automatically
    expect(JSON.parse(fs.readFileSync(themesPath, 'utf8')).some((t: { id: string }) => t.id === 'saved-forever')).toBe(true)
  })

  it('runs legacy migration once on pre-v1 configs, then respects future user edits', () => {
    const themesDir = path.join(fakeUserData, 'ScriptureShow', 'themes')
    const profDir = path.join(fakeUserData, 'ScriptureShow', 'profiles', 'Default')
    fs.mkdirSync(themesDir, { recursive: true })
    fs.mkdirSync(profDir, { recursive: true })

    // Pre-v1 config without themesMigrationVersion + legacy royal-blue (maxSize: 72)
    fs.writeFileSync(path.join(profDir, 'config.json'), JSON.stringify({ uiLayoutVersion: 4 }), 'utf8')
    const legacyThemes = DEFAULT_THEMES.map((t) =>
      t.id === 'royal-blue' ? { ...t, verseStyle: { ...t.verseStyle, maxSize: 72 } } : t
    )
    fs.writeFileSync(path.join(themesDir, 'themes.json'), JSON.stringify(legacyThemes), 'utf8')

    // First launch migrates 72 -> 150 and stamps themesMigrationVersion = 1
    const s1 = new ConfigStore('Default')
    expect(s1.config.themesMigrationVersion).toBe(CURRENT_THEMES_MIGRATION_VERSION)
    expect(s1.themes.find((t) => t.id === 'royal-blue')!.verseStyle.maxSize).toBe(180)

    // Now user intentionally sets Royal Blue maxSize back to 72
    s1.saveThemes(s1.themes.map((t) => (t.id === 'royal-blue' ? { ...t, verseStyle: { ...t.verseStyle, maxSize: 72 } } : t)))

    // Second launch MUST keep 72!
    const s2 = new ConfigStore('Default')
    expect(s2.themes.find((t) => t.id === 'royal-blue')!.verseStyle.maxSize).toBe(72)
  })

  it('refuses to overwrite themes.json with an empty array', () => {
    const store = new ConfigStore('Default')
    expect(() => store.saveThemes([])).toThrow()
    expect(store.themes.length).toBeGreaterThan(0)
  })
})
