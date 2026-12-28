import { describe, expect, it } from 'vitest'
import {
  applyTextForm,
  formatReferenceHeader,
  joinVersesText,
  parseWordsOfChrist,
  splitScriptureParts
} from '../src/shared/textFormatter'
import { DEFAULT_ASPECT } from '../src/shared/defaults'

describe('textFormatter', () => {
  it('applies BibleShow text form tokens', () => {
    const out = applyTextForm(
      'Ⓢ⏎(Ⓑ Ⓒ:Ⓥ Ⓣ)',
      { book: 43, chapter: 3, verse: 16 },
      'For God so loved the world',
      'KJV'
    )
    expect(out).toBe('For God so loved the world\n(John 3:16 KJV)')
  })

  it('splits long scripture cleanly at sentence boundaries', () => {
    const text = 'First sentence here is quite long indeed. Second sentence also has several words in it. Third sentence finishes it off cleanly.'
    const parts = splitScriptureParts(text, 60)
    expect(parts.length).toBeGreaterThanOrEqual(2)
    expect(parts.join(' ')).toBe(text)
    expect(parts[0].endsWith('.')).toBe(true)
  })

  it('joins verses with custom separator', () => {
    const joined = joinVersesText(
      [
        { verse: 1, text: 'In the beginning' },
        { verse: 2, text: 'And the earth' }
      ],
      '—'
    )
    expect(joined).toBe('1 In the beginning — 2 And the earth')
  })

  it('parses Words of Christ markers', () => {
    const segs = parseWordsOfChrist('Jesus said, <red>I am the way</red>, unto him.')
    expect(segs).toEqual([
      { text: 'Jesus said, ', isWoC: false },
      { text: 'I am the way', isWoC: true },
      { text: ', unto him.', isWoC: false }
    ])
  })

  it('formats bilingual reference header strictly in selection order with bullet separator', () => {
    const ta = { id: 'TAIRV', shortName: 'TA', language: 'Tamil' }
    const hi = { id: 'HIIRV', shortName: 'HI', language: 'Hindi' }
    const en = { id: 'KJV', shortName: 'KJV', language: 'English' }
    const en2 = { id: 'ESV', shortName: 'ESV', language: 'English' }
    const ref = { book: 1, chapter: 1, verse: 1 }

    expect(formatReferenceHeader(ref, [ta, hi], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('ஆதியாகமம் • उत्पत्ति 1:1')
    expect(formatReferenceHeader(ref, [hi, en], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('उत्पत्ति • Genesis 1:1')
    expect(formatReferenceHeader(ref, [ta, en], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('ஆதியாகமம் • Genesis 1:1')
    expect(formatReferenceHeader(ref, [en, ta], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('Genesis • ஆதியாகமம் 1:1')
    expect(formatReferenceHeader(ref, [en], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('Genesis 1:1')
    expect(formatReferenceHeader(ref, [en, en2], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: false }))
      .toBe('Genesis 1:1')
    expect(formatReferenceHeader(ref, [ta, en], { ...DEFAULT_ASPECT, refAllBooks: true, addAcronym: true }))
      .toBe('ஆதியாகமம் • Genesis 1:1 (TA / KJV)')
  })
})
