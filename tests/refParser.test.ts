import { describe, expect, it } from 'vitest'
import { arbitrateTranscripts, parseScriptureReference } from '../src/shared/refParser'
import { BIBLE_BOOKS, getAvailableBookLangs, getBookDisplayName, normalizeBibleLangCode, resolveBookListLang } from '../src/shared/books'

describe('BIBLE_BOOKS metadata', () => {
  it('contains all 66 canonical books with Tamil & English names', () => {
    expect(BIBLE_BOOKS).toHaveLength(66)
    expect(BIBLE_BOOKS[0].enName).toBe('Genesis')
    expect(BIBLE_BOOKS[39].enName).toBe('Matthew')
    expect(BIBLE_BOOKS[65].enName).toBe('Revelation')
    for (const b of BIBLE_BOOKS) {
      expect(b.taName.length).toBeGreaterThan(0)
      expect(b.chapterCounts.length).toBeGreaterThan(0)
    }
  })
})

describe('parseScriptureReference — English, typos, spoken numbers & slot fusion', () => {
  it('parses typo "matthre 5:11" -> Matthew 5:11', () => {
    const res = parseScriptureReference('matthre 5:11')
    expect(res).not.toBeNull()
    expect(res!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(res!.confidence).toBeGreaterThan(0.7)
  })

  it('parses phonetic typos "phillipians 4:13" and "revalation 21 4"', () => {
    expect(parseScriptureReference('phillipians 4:13')!.ref).toEqual({ book: 50, chapter: 4, verse: 13 })
    expect(parseScriptureReference('revalation 21 4')!.ref).toEqual({ book: 66, chapter: 21, verse: 4 })
  })

  it('parses spoken English "first john chapter three verse sixteen"', () => {
    const res = parseScriptureReference('first john chapter three verse sixteen')
    expect(res!.ref).toEqual({ book: 62, chapter: 3, verse: 16 })
  })

  it('parses preacher sentence with range', () => {
    const res = parseScriptureReference('turn with me to Romans 8 28 to 31')
    expect(res!.ref).toEqual({ book: 45, chapter: 8, verse: 28, endVerse: 31 })
  })

  it('parses concatenated "john 316" -> John 3:16', () => {
    const res = parseScriptureReference('john 316')
    expect(res!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
  })

  it('parses single-chapter book "Jude 5" -> Jude 1:5', () => {
    const res = parseScriptureReference('Jude 5')
    expect(res!.ref).toEqual({ book: 65, chapter: 1, verse: 5 })
  })

  it('ignores Tamil script and Tanglish book names in English-only voice parser', () => {
    expect(parseScriptureReference('மத்தேயு 5:11')).toBeNull()
    expect(parseScriptureReference('Yovan 3:16')).toBeNull()
    expect(parseScriptureReference('sangitham 23 1')).toBeNull()
  })

  it('rejects out-of-bounds references', () => {
    expect(parseScriptureReference('Matthew 99:5')).toBeNull()
    expect(parseScriptureReference('John 3:99')).toBeNull()
  })

  it('arbitrates parallel English candidates with consensus boost', () => {
    const win = arbitrateTranscripts([
      { text: 'turn to matthew five eleven', confidence: 0.85, engine: 'whisper-turbo' },
      { text: 'Matthew 5 11', confidence: 0.9, engine: 'whisper-turbo' }
    ])
    expect(win).not.toBeNull()
    expect(win!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(win!.confidence).toBeGreaterThan(0.95)
  })

  it('supports custom mispronunciation aliases map', () => {
    const aliases = { mypsalmbook: 19 }
    expect(parseScriptureReference('mypsalmbook 23 1', { customAliases: aliases })!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
  })

  it('resolves primary Bible language codes and displays localized book names', () => {
    expect(normalizeBibleLangCode('Tamil')).toBe('ta')
    expect(normalizeBibleLangCode('ta')).toBe('ta')
    expect(normalizeBibleLangCode('Hindi')).toBe('hi')
    expect(normalizeBibleLangCode('English')).toBe('en')
    expect(normalizeBibleLangCode('', 'ta')).toBe('ta')
    expect(getBookDisplayName(1, 'Tamil')).toBe('ஆதியாகமம்')
    expect(getBookDisplayName(42, 'ta')).toBe('லூக்கா')
    expect(getBookDisplayName(1, 'Hindi')).toBe('उत्पत्ति')
    expect(getBookDisplayName(42, 'English')).toBe('Luke')
  })

  it('resolves independent book list language and available toggle options', () => {
    expect(resolveBookListLang('en', 'ta')).toBe('en')
    expect(resolveBookListLang('ta', 'en')).toBe('ta')
    expect(resolveBookListLang('hi', 'en')).toBe('hi')
    expect(resolveBookListLang(undefined, 'ta')).toBe('ta')
    expect(getAvailableBookLangs([{ language: 'English' }, { language: 'Tamil' }])).toEqual(['en', 'ta'])
    expect(
      getAvailableBookLangs([{ language: 'English' }, { language: 'Tamil' }, { language: 'Hindi' }])
    ).toEqual(['en', 'ta', 'hi'])
    expect(getAvailableBookLangs([{ language: 'English' }], 'hi')).toEqual(['en', 'ta', 'hi'])
  })

  it('fuses book name and chapter/verse digits across English transcript candidates', () => {
    const fused = arbitrateTranscripts([
      { text: 'Colossians', confidence: 0.92, engine: 'whisper-turbo' },
      { text: 'chapter three verse twenty three', confidence: 0.9, engine: 'whisper-turbo' }
    ])
    expect(fused).not.toBeNull()
    expect(fused!.engine).toBe('fused')
    expect(fused!.ref).toEqual({ book: 51, chapter: 3, verse: 23 })
  })
})
