import { describe, expect, it } from 'vitest'
import {
  parsePls,
  parsePrg,
  parseThm,
  parseVls,
  serializePls,
  serializePrg,
  serializeThm,
  serializeVls
} from '../src/main/importers/bibleShowIni'
import { DEFAULT_AUTOPLAY, DEFAULT_THEMES } from '../src/shared/defaults'

describe('BibleShow UTF-16 INI importers', () => {
  it('round-trips .prg bookmarks', () => {
    const items = [
      { id: '1', ref: { version: 'KJV', book: 44, chapter: 4, verse: 12 } },
      { id: '2', ref: { version: 'TA', book: 40, chapter: 5, verse: 11, endVerse: 12 } }
    ]
    const raw = serializePrg(items)
    const parsed = parsePrg(raw)
    expect(parsed).toHaveLength(2)
    expect(parsed[0].ref).toEqual(items[0].ref)
    expect(parsed[1].ref).toEqual(items[1].ref)
  })

  it('round-trips .vls verse lists', () => {
    const refs = [
      { book: 43, chapter: 4, verse: 24 },
      { book: 51, chapter: 3, verse: 14, endVerse: 17 }
    ]
    expect(parseVls(serializeVls(refs))).toEqual(refs)
  })

  it('round-trips .pls playlists with settings', () => {
    const refs = [{ book: 20, chapter: 3, verse: 5 }]
    const cfg = { ...DEFAULT_AUTOPLAY, timeSeconds: 15, shuffle: true, blankSlideBetweenChapters: true }
    const out = parsePls(serializePls(refs, cfg))
    expect(out.refs).toEqual(refs)
    expect(out.settings.timeSeconds).toBe(15)
    expect(out.settings.shuffle).toBe(true)
    expect(out.settings.blankSlideBetweenChapters).toBe(true)
  })

  it('round-trips .thm themes preserving layout, font, effects, and colors', () => {
    const theme = DEFAULT_THEMES[2] // Lower Third Broadcast
    const parsed = parseThm(serializeThm(theme), theme.id, theme.name)
    expect(parsed.refBox).toEqual(theme.refBox)
    expect(parsed.verseBox).toEqual(theme.verseBox)
    expect(parsed.bgColor).toBe(theme.bgColor)
    expect(parsed.verseStyle.maxSize).toBe(theme.verseStyle.maxSize)
    expect(parsed.isLowerThird).toBe(true)
  })
})
