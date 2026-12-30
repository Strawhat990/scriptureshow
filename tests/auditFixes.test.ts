import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_THEMES,
  computeThemeBoxes,
  createDefaultConfig,
  deepMergeConfig,
  isThemeBackgroundOpaque,
  normalizeArgbHex,
  patchAffectsSlideOutput
} from '@shared/defaults'
import { parseScriptureReference } from '@shared/refParser'
import { parseThm, serializeThm } from '../src/main/importers/bibleShowIni'
import { MediaManager, getMimeType } from '../src/main/mediaManager'

vi.mock('electron', () => ({
  app: { getAppPath: () => process.cwd() }
}))

describe('Audit fixes — config, themes, layout boxes & opacity', () => {
  it('deepMergeConfig preserves untouched nested keys', () => {
    const base = createDefaultConfig('C:\\tmp\\out')
    const merged = deepMergeConfig(base, {
      aspect: { addAcronym: false } as typeof base.aspect,
      copyright: { duration: 5, box: { left: 10 } } as unknown as typeof base.copyright,
      voice: { confidenceThreshold: 0.85 } as typeof base.voice
    })
    expect(merged.aspect.addAcronym).toBe(false)
    expect(merged.aspect.wordsOfChrist).toBe(base.aspect.wordsOfChrist)
    expect(merged.copyright.duration).toBe(5)
    expect(merged.copyright.box.left).toBe(10)
    expect(merged.copyright.box.top).toBe(base.copyright.box.top)
    expect(merged.copyright.style.fontFamily).toBe(base.copyright.style.fontFamily)
    expect(merged.voice.confidenceThreshold).toBe(0.85)
    expect(merged.voice.pttHotkey).toBe('F11')
    expect(merged.displays).toHaveLength(4)
  })

  it('patchAffectsSlideOutput gates UI-only patches cleanly', () => {
    expect(patchAffectsSlideOutput({ panels: createDefaultConfig().panels })).toBe(false)
    expect(patchAffectsSlideOutput({ windowBounds: { width: 1200, height: 700 } })).toBe(false)
    expect(patchAffectsSlideOutput({ tooltips: false })).toBe(false)
    expect(patchAffectsSlideOutput({ activeThemeId: 'classic-black' })).toBe(true)
    expect(patchAffectsSlideOutput({ aspect: createDefaultConfig().aspect })).toBe(true)
    expect(patchAffectsSlideOutput({ displays: createDefaultConfig().displays })).toBe(true)
  })

  it('computeThemeBoxes handles symmetrical top/bottom and freeform modes', () => {
    const base = structuredClone(DEFAULT_THEMES[0])
    base.symmetricalLayout = true
    base.symRefUp = true
    base.layMargin = 4
    base.layProp = 10
    const top = computeThemeBoxes(base)
    expect(top.refBox.top).toBe(4)
    expect(top.verseBox.top).toBeGreaterThan(top.refBox.top + top.refBox.height)

    base.symRefUp = false
    const bot = computeThemeBoxes(base)
    expect(bot.verseBox.top).toBe(4)
    expect(bot.refBox.top).toBeGreaterThan(bot.verseBox.top + bot.verseBox.height)

    base.symmetricalLayout = false
    base.refBox = { left: 12, top: 70, width: 30, height: 9 }
    const free = computeThemeBoxes(base)
    expect(free.refBox).toEqual(base.refBox)
  })

  it('isThemeBackgroundOpaque detects alpha/lower-third/transparent themes accurately', () => {
    const royal = DEFAULT_THEMES.find((t) => t.id === 'royal-blue')!
    const black = DEFAULT_THEMES.find((t) => t.id === 'classic-black')!
    const lt = DEFAULT_THEMES.find((t) => t.id === 'lower-third-broadcast')!
    const key = DEFAULT_THEMES.find((t) => t.id === 'transparent-key')!
    expect(isThemeBackgroundOpaque(royal)).toBe(true)
    expect(isThemeBackgroundOpaque(black)).toBe(true)
    expect(isThemeBackgroundOpaque(lt)).toBe(false)
    expect(isThemeBackgroundOpaque(key)).toBe(false)
    expect(isThemeBackgroundOpaque({ ...black, effects: { ...black.effects, transparency: 10 } })).toBe(false)
  })

  it('duplicated lower-third-broadcast theme preserves refBoxStyle & verseBoxStyle', () => {
    const lt = DEFAULT_THEMES.find((t) => t.id === 'lower-third-broadcast')!
    const copy = { ...structuredClone(lt), id: 'thm_custom_copy_123', name: 'My Lower Third' }
    expect(copy.refBoxStyle?.background).toContain('linear-gradient')
    expect(copy.verseBoxStyle?.background).toContain('linear-gradient')
    expect(copy.refBoxStyle?.borderRadius).toBe(28)
    expect(copy.verseBoxStyle?.borderRadius).toBe(36)
  })
})

describe('Audit fixes — MediaManager SHA-1 dedupe, special paths & traversal guard', () => {
  it('blocks path traversal and deduplicates filenames with spaces and #', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-media-test-'))
    const mm = new MediaManager(tmpRoot, () => 'http://127.0.0.1:45880')
    expect(mm.getStoredPath('../secret.txt')).toBeNull()
    expect(mm.getStoredPath('..\\evil.png')).toBeNull()
    expect(mm.getStoredPath('sub/file.png')).toBeNull()

    const srcA = path.join(tmpRoot, 'church photo #1 (2026).png')
    const srcB = path.join(tmpRoot, 'duplicate copy.png')
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
    fs.writeFileSync(srcA, bytes)
    fs.writeFileSync(srcB, bytes)

    const a = await mm.registerFile(srcA)
    const b = await mm.registerFile(srcB)
    expect(a.kind).toBe('image')
    expect(a.id).toBe(b.id)
    expect(a.url).toBe(`http://127.0.0.1:45880/media/${a.id}`)
    expect(mm.getStoredPath(a.id)).toBe(a.storedPath)
    expect(getMimeType(a.storedPath)).toBe('image/png')

    const resolved = mm.resolveThemeUrls({ ...structuredClone(DEFAULT_THEMES[0]), bgPicPath: a.storedPath })
    expect(resolved.bgPicUrl).toBe(a.url)

    fs.rmSync(tmpRoot, { recursive: true, force: true })
  })
})

describe('Audit fixes — NdiManager startup command queue', () => {
  it('queues commands safely before bridge emits ready', async () => {
    const { NdiManager } = await import('../src/main/ndiManager')
    const ndi = new NdiManager()
    // Stub start() so test doesn't spawn native binary in unit test
    vi.spyOn(ndi, 'start').mockResolvedValue()
    ndi.configureSender(1, true, 'ScriptureShow - Display 1', 30)
    ndi.connectReceiver('bg', 'Some NDI Source', 'highest', false)
    ndi.refreshSources()
    expect(ndi.getQueuedCommandCount()).toBe(3)
    ndi.stop()
    expect(ndi.getQueuedCommandCount()).toBe(0)
  })
})

describe('Full end-to-end audit fixes — hex validation, .thm roundtrip & refParser edge cases', () => {
  it('normalizeArgbHex validates #AARRGGBB / #RRGGBB and rejects malformed hex', () => {
    expect(normalizeArgbHex('#334455')).toBe('#FF334455')
    expect(normalizeArgbHex('#80aabbcc')).toBe('#80AABBCC')
    expect(normalizeArgbHex('#ZZ12')).toBeNull()
    expect(normalizeArgbHex('#12345')).toBeNull()
    expect(normalizeArgbHex('')).toBeNull()
  })

  it('.thm serialize/parse roundtrips lower-third box plates, symRefUp, isLowerThird & woc color', () => {
    const lt = DEFAULT_THEMES.find((t) => t.id === 'lower-third-broadcast')!
    const ini = serializeThm(lt)
    const parsed = parseThm(ini, 'thm_imported_lt', 'Imported LT')
    expect(parsed.isLowerThird).toBe(true)
    expect(parsed.symRefUp).toBe(lt.symRefUp)
    expect(parsed.refBoxStyle).toEqual(lt.refBoxStyle)
    expect(parsed.verseBoxStyle).toEqual(lt.verseBoxStyle)
    expect(parsed.wocStyle.color).toBe(lt.wocStyle.color)
  })

  it('refParser handles English Psalms 119, hyphenated tens, and single-chapter ranges', () => {
    const ps119 = parseScriptureReference('Psalms one hundred nineteen 105')
    expect(ps119?.ref).toMatchObject({ book: 19, chapter: 119, verse: 105 })

    const rom28 = parseScriptureReference('Romans eight twenty-eight')
    expect(rom28?.ref).toMatchObject({ book: 45, chapter: 8, verse: 28 })

    const judeRange = parseScriptureReference('Jude 5 to 8')
    expect(judeRange?.ref).toMatchObject({ book: 65, chapter: 1, verse: 5, endVerse: 8 })
  })
})
