import { describe, expect, it } from 'vitest'
import { arbitrateTranscripts, parseScriptureReference } from '../src/shared/refParser'
import { BIBLE_BOOKS, getBookDisplayName, normalizeBibleLangCode } from '../src/shared/books'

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

describe('Tamil mispronunciation, colloquial numbers, suffix stripping & slot fusion', () => {
  it('parses mispronounced & phonetic Tamil book names', () => {
    expect(parseScriptureReference('மத்தேஉ 5:11')!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(parseScriptureReference('யோவன் 3 16')!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseScriptureReference('பிலிபியர் 4:13')!.ref).toEqual({ book: 50, chapter: 4, verse: 13 })
    expect(parseScriptureReference('எபிரியர் 11:1')!.ref).toEqual({ book: 58, chapter: 11, verse: 1 })
    expect(parseScriptureReference('கொலோசியர் 3:23')!.ref).toEqual({ book: 51, chapter: 3, verse: 23 })
    expect(parseScriptureReference('2 தெசலோனியர் 2 4')!.ref).toEqual({ book: 53, chapter: 2, verse: 4 })
  })

  it('parses Tamil case suffixes attached to book names', () => {
    expect(parseScriptureReference('மத்தேயுவில் 5:11')!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(parseScriptureReference('சங்கீதத்திலே 23:1')!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
    expect(parseScriptureReference('ரோமரிலே 8:28')!.ref).toEqual({ book: 45, chapter: 8, verse: 28 })
    expect(parseScriptureReference('யோவானை 3:16')!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
  })

  it('parses spoken colloquial Tamil -த்தி and நூத்தி numbers (1..176)', () => {
    expect(parseScriptureReference('சங்கீதம் நூத்தி பத்தொன்பது நூத்தி அஞ்சு')!.ref).toEqual({ book: 19, chapter: 119, verse: 105 })
    expect(parseScriptureReference('சங்கீதம் நூத்தி இருபத்தி ஒண்ணு 1')!.ref).toEqual({ book: 19, chapter: 121, verse: 1 })
    expect(parseScriptureReference('ஏசாயா நாப்பத்தி ஒண்ணு பத்து')!.ref).toEqual({ book: 23, chapter: 41, verse: 10 })
    expect(parseScriptureReference('ரெண்டாம் கொரிந்தியர் அஞ்சு பதினேழு')!.ref).toEqual({ book: 47, chapter: 5, verse: 17 })
  })

  it('parses Tamil-script English book names & cues', () => {
    expect(parseScriptureReference('மேத்யூ சாப்டர் 5 வெர்ஸ் 11')!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(parseScriptureReference('ஜான் 3 16')!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseScriptureReference('ரெவலேஷன் 21 4')!.ref).toEqual({ book: 66, chapter: 21, verse: 4 })
    expect(parseScriptureReference('சாம்ஸ் இருபத்தி மூணு ஒண்ணு')!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
  })

  it('parses real live Tamil-ASR-Qwen3 Tamil-script English outputs', () => {
    expect(parseScriptureReference('ஜான் த்ரீ வெர்ஸ் சிக்ஸ்டீன்')!.ref).toEqual({ book: 43, chapter: 3, verse: 16 })
    expect(parseScriptureReference('டேர்ன் வித் மீ டு மேத்தியூ சாப்டர் ஃபைவ் வெர்ஸ் எலவன்')!.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
  })

  it('supports custom mispronunciation aliases map', () => {
    const aliases = { 'என்கோல்புத்தகம்': 19 }
    expect(parseScriptureReference('என்கோல்புத்தகம் 23 1', { customAliases: aliases })!.ref).toEqual({ book: 19, chapter: 23, verse: 1 })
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

  it('fuses book from Tamil engine with chapter/verse digits from English engine', () => {
    const fused = arbitrateTranscripts([
      { text: 'கொலோசெயர்', confidence: 0.92, engine: 'indic-transcribe' },
      { text: 'chapter three verse twenty three', confidence: 0.9, engine: 'whisper-turbo' }
    ])
    expect(fused).not.toBeNull()
    expect(fused!.engine).toBe('fused')
    expect(fused!.ref).toEqual({ book: 51, chapter: 3, verse: 23 })
  })
})
