import { describe, expect, it } from 'vitest'
import {
  applyTextForm,
  joinVersesText,
  parseWordsOfChrist,
  splitScriptureParts
} from '../src/shared/textFormatter'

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
})
