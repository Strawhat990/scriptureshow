import { describe, expect, it } from 'vitest'
import { arbitrateTranscripts, parseScriptureReference } from '../src/shared/refParser'
import { BIBLE_BOOKS } from '../src/shared/books'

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

describe('parseScriptureReference — English, typos, spoken numbers, Tamil & Tanglish', () => {
  it('parses typo "matthre 5:11" -> Matthew 5:11', () => {
    const res = parseScriptureReference('matthre 5:11')
    expect(res).not.toBeNull()
    expect(res!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(res!.confidence).toBeGreaterThan(0.7)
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

  it('parses Tamil script "மத்தேயு 5:11"', () => {
    const res = parseScriptureReference('மத்தேயு 5:11')
    expect(res!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(res!.source).toBe('ta')
  })

  it('parses Tamil script with spoken cues "யோவான் அதிகாரம் 3 வசனம் 16"', () => {
    const res = parseScriptureReference('யோவான் அதிகாரம் 3 வசனம் 16')
    expect(res!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(res!.hasExplicitCue).toBe(true)
  })

  it('parses Tamil spoken numbers "சங்கீதம் இருபத்து மூன்று ஒன்று"', () => {
    const res = parseScriptureReference('சங்கீதம் இருபத்து மூன்று ஒன்று')
    expect(res!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
  })

  it('parses Tanglish "Yovan 3:16" and "sangitham 23 1"', () => {
    expect(parseScriptureReference('Yovan 3:16')!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseScriptureReference('sangitham 23 1')!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
  })

  it('rejects out-of-bounds references', () => {
    expect(parseScriptureReference('Matthew 99:5')).toBeNull()
    expect(parseScriptureReference('John 3:99')).toBeNull()
  })

  it('arbitrates parallel dual-engine outputs with consensus boost', () => {
    const win = arbitrateTranscripts([
      { text: 'turn to matthew five eleven', confidence: 0.85, engine: 'whisper-turbo' },
      { text: 'மத்தேயு 5 11', confidence: 0.9, engine: 'tamil-qwen3' }
    ])
    expect(win).not.toBeNull()
    expect(win!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(win!.confidence).toBeGreaterThan(0.95)
  })
})
