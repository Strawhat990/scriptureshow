import { BIBLE_BOOKS, getBookById, isValidRef } from './books'
import type { ParsedReference, VerseRef } from './types'

// English spoken number map (0..90 + ordinals)
const EN_UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19
}
const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90
}
const EN_ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3,
  i: 1, ii: 2, iii: 3
}

// Tamil script + Romanized Tanglish spoken numbers
const TA_NUMBERS: Record<string, number> = {
  'ஒன்று': 1, 'ஒண்ணு': 1, 'முதல்': 1, 'முதலாம்': 1, 'onru': 1, 'onnu': 1, 'ondru': 1, 'mudhal': 1, 'muthal': 1,
  'இரண்டு': 2, 'ரெண்டு': 2, 'இரண்டாம்': 2, 'irandu': 2, 'rendu': 2, 'irandam': 2,
  'மூன்று': 3, 'மூணு': 3, 'மூன்றாம்': 3, 'moondru': 3, 'moonu': 3, 'mundram': 3,
  'நான்கு': 4, 'நாலு': 4, 'naangu': 4, 'naalu': 4, 'nangu': 4, 'nalu': 4,
  'ஐந்து': 5, 'அஞ்சு': 5, 'ainthu': 5, 'aindhu': 5, 'anju': 5, 'aindu': 5,
  'ஆறு': 6, 'aaru': 6, 'aru': 6,
  'ஏழு': 7, 'ezhu': 7, 'elu': 7,
  'எட்டு': 8, 'ettu': 8,
  'ஒன்பது': 9, 'onbathu': 9, 'ombadhu': 9, 'onbadhu': 9,
  'பத்து': 10, 'patthu': 10, 'pathu': 10,
  'பதினொன்று': 11, 'பதினொண்ணு': 11, 'pathinonnu': 11, 'padhinonru': 11,
  'பன்னிரண்டு': 12, 'பன்னெண்டு': 12, 'pannirendu': 12, 'pannendu': 12,
  'பதிமூன்று': 13, 'pathimoonu': 13, 'padhimoondru': 13,
  'பதினான்கு': 14, 'pathinaalu': 14, 'padhinaangu': 14,
  'பதினைந்து': 15, 'pathinainthu': 15, 'pathinanju': 15,
  'பதினாறு': 16, 'pathinaaru': 16, 'padhinaaru': 16,
  'பதினேழு': 17, 'pathinezhu': 17, 'padhinezhu': 17,
  'பதினெட்டு': 18, 'pathinettu': 18, 'padhinettu': 18,
  'பத்தொன்பது': 19, 'pathonbathu': 19, 'patthonbadhu': 19,
  'இருபது': 20, 'இருபத்து': 20, 'இருபத்': 20, 'irupathu': 20, 'iruvadhu': 20, 'irubathu': 20, 'iruvathu': 20,
  'முப்பது': 30, 'முப்பத்து': 30, 'முப்பத்': 30, 'muppathu': 30, 'muppadhu': 30,
  'நாற்பது': 40, 'நாற்பத்து': 40, 'நாற்பத்': 40, 'naarpathu': 40, 'naarpadhu': 40, 'napathu': 40,
  'ஐம்பது': 50, 'ஐம்பத்து': 50, 'ஐம்பத்': 50, 'aimbathu': 50, 'ambathu': 50,
  'அறுபது': 60, 'அறுபத்து': 60, 'அறுபத்': 60, 'arupathu': 60, 'arubathu': 60,
  'எழுபது': 70, 'எழுபத்து': 70, 'எழுபத்': 70, 'ezhupathu': 70, 'elupathu': 70,
  'எண்பது': 80, 'எண்பத்து': 80, 'எண்பத்': 80, 'enbathu': 80,
  'தொண்ணூறு': 90, 'தொண்ணூற்று': 90, 'thonnooru': 90, 'thonooru': 90,
  'நூறு': 100, 'நூற்று': 100, 'nooru': 100
}

const TA_PREFIX_TENS: Array<[string, number]> = [
  ['இருபத்து', 20], ['இருபத்', 20], ['irupathu', 20], ['iruvathu', 20], ['irubathu', 20],
  ['முப்பத்து', 30], ['முப்பத்', 30], ['muppathu', 30],
  ['நாற்பத்து', 40], ['நாற்பத்', 40], ['naarpathu', 40], ['napathu', 40],
  ['ஐம்பத்து', 50], ['ஐம்பத்', 50], ['aimbathu', 50], ['ambathu', 50],
  ['அறுபத்து', 60], ['அறுபத்', 60], ['arupathu', 60],
  ['எழுபத்து', 70], ['எழுபத்', 70], ['ezhupathu', 70],
  ['எண்பத்து', 80], ['எண்பத்', 80], ['enbathu', 80],
  ['தொண்ணூற்று', 90], ['thonnooru', 90],
  ['நூற்று', 100], ['nooru', 100]
]

const CHAPTER_CUES = new Set([
  'chapter', 'chap', 'ch', 'chp', 'அதிகாரம்', 'அதிகாரத்தில்', 'அதி', 'adhigaram', 'athigaram', 'adhikaram', 'adigaram'
])
const VERSE_CUES = new Set([
  'verse', 'verses', 'ver', 'vs', 'v', 'வசனம்', 'வசனத்தில்', 'வசனங்கள்', 'வ', 'vasanam', 'vasanangal', 'vacanam'
])
const RANGE_CUES = new Set(['to', 'through', 'thru', 'till', 'until', 'dash', 'முதல்', 'வரை', 'வரைக்கும்', 'varai', 'varaikkum'])
const FILLER_CUES = new Set([
  'turn', 'with', 'me', 'open', 'your', 'bible', 'bibles', 'to', 'the', 'book', 'of',
  'in', 'let', 'us', 'read', 'from', 'gospel', 'according', 'st', 'saint', 'please', 'go',
  'எடுத்துக்கொள்ளுங்கள்', 'வாசிக்கலாம்', 'எடுங்கள்', 'பாருங்கள்', 'எடுக்கவும்', 'படியுங்கள்',
  'eduthukollungal', 'vasikkalam', 'vaasikkalam', 'edungal', 'parungal'
])

// Normalizes string for matching while preserving Tamil Unicode script
function normalizeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[’'`]/g, '')
    .replace(/\b(twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety)[-–—](one|two|three|four|five|six|seven|eight|nine)\b/gi, '$1 $2')
    .replace(/([a-zA-Z\u0B80-\u0BFF])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z\u0B80-\u0BFF])/g, '$1 $2')
    .replace(/[:.,;!?()\[\]{}]/g, ' :sep: ')
    .replace(/[-–—]/g, ' - ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeBookKey(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[\s.\-']/g, '')
}

function isTamilText(s: string): boolean {
  return /[\u0B80-\u0BFF]/.test(s)
}

// Fast Levenshtein distance for typo matching ("matthre" -> "matthew")
function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  let prev = new Array<number>(n + 1)
  let curr = new Array<number>(n + 1)
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    const tmp = prev
    prev = curr
    curr = tmp
  }
  return prev[n]
}

interface AliasEntry {
  bookId: number
  key: string
  raw: string
  source: 'en' | 'ta' | 'tanglish'
}

const BOOK_ALIASES: AliasEntry[] = (() => {
  const list: AliasEntry[] = []
  const seen = new Set<string>()
  for (const b of BIBLE_BOOKS) {
    const push = (raw: string, source: 'en' | 'ta' | 'tanglish') => {
      const key = normalizeBookKey(raw)
      if (!key) return
      const uniq = `${b.id}|${key}`
      if (seen.has(uniq)) return
      seen.add(uniq)
      list.push({ bookId: b.id, key, raw, source })
    }
    push(b.enName, 'en')
    push(b.enShort, 'en')
    push(b.taName, 'ta')
    push(b.taShort, 'ta')
    for (const a of b.aliases) {
      const src: 'en' | 'ta' | 'tanglish' = isTamilText(a)
        ? 'ta'
        : ['aathiyagamam','athiyagamam','adhiyagamam','yathiragamam','yaathiragamam','leviyaragamam',
           'ennagamam','upagamam','ubagamam','yosuva','niyayathipathigal','rooth','samuvel',
           'rajakkal','irajakkal','nalagamam','naalagamam','esra','negemiya','nehemiya','yobu','yopu',
           'sangitham','sangeetham','sankeetham','neethimozhigal','neethimoligal','pirasangi','prasangi',
           'unnathapattu','unnadappattu','esaya','yesaya','yeesaya','eremiya','yeremiya','pulambal',
           'esekkiyel','ezekkiyel','thaniyel','daniyel','osiya','yovel','aamos','obathiya','yona',
           'meega','meeka','nagoom','aabakook','seppaniya','aagai','sagariya','sakariya','malkiya',
           'malgiya','matheyu','mattheyu','mathaiyu','marku','maarku','lukka','lookka','yovan',
           'yohaan','yowaan','apposthalar','apostalar','romar','korithiyar','korinthiyar','kalathiyar',
           'galathiyar','epesiyar','ebesiyar','pilippiyar','philippiyar','koloseyar','thesalonikkeyar',
           'thimotheyu','theethu','pilemon','ebireyar','ebreyar','yakkobu','yakobu','pethuru','pedhuru',
           'yutha','yoodha','velipaduthal','velipaduthina'].some((t) => a.includes(t))
          ? 'tanglish'
          : 'en'
      push(a, src)
    }
  }
  return list
})()

function parseSpokenNumberSequence(tokens: string[], startIdx: number): { value: number; consumed: number } | null {
  if (startIdx >= tokens.length) return null
  const tok = tokens[startIdx]
  if (/^\d+$/.test(tok)) {
    return { value: Number(tok), consumed: 1 }
  }
  // English ordinals
  if (tok in EN_ORDINALS) {
    return { value: EN_ORDINALS[tok], consumed: 1 }
  }
  // English compound numbers: "hundred", "twenty three", "one hundred nineteen"
  if (tok === 'hundred' || tok === 'a') {
    if (tok === 'hundred') {
      let val = 100
      let used = 1
      if (startIdx + used < tokens.length && tokens[startIdx + used] === 'and') used++
      const rest = parseSpokenNumberSequence(tokens, startIdx + used)
      if (rest && rest.value < 100) {
        val += rest.value
        used += rest.consumed
      }
      return { value: val, consumed: used }
    }
    if (tokens[startIdx + 1] === 'hundred') {
      const rest = parseSpokenNumberSequence(tokens, startIdx + 1)
      if (rest) return { value: rest.value, consumed: rest.consumed + 1 }
    }
  }
  if (tok in EN_UNITS) {
    const u = EN_UNITS[tok]
    if (tokens[startIdx + 1] === 'hundred') {
      let val = u * 100
      let used = 2
      if (tokens[startIdx + used] === 'and') used++
      const rest = parseSpokenNumberSequence(tokens, startIdx + used)
      if (rest && rest.value < 100) {
        val += rest.value
        used += rest.consumed
      }
      return { value: val, consumed: used }
    }
    return { value: u, consumed: 1 }
  }
  if (tok in EN_TENS) {
    let val = EN_TENS[tok]
    let used = 1
    const next = tokens[startIdx + 1]
    if (next && next in EN_UNITS && EN_UNITS[next] > 0 && EN_UNITS[next] < 10) {
      val += EN_UNITS[next]
      used = 2
    }
    return { value: val, consumed: used }
  }
  // Tamil exact number word
  if (tok in TA_NUMBERS) {
    const val = TA_NUMBERS[tok]
    if (val === 100) {
      const next = tokens[startIdx + 1]
      if (next && next in TA_NUMBERS && TA_NUMBERS[next] < 100) {
        const sub = parseSpokenNumberSequence(tokens, startIdx + 1)
        if (sub && sub.value < 100) return { value: val + sub.value, consumed: 1 + sub.consumed }
        return { value: val + TA_NUMBERS[next], consumed: 2 }
      }
    } else if (val % 10 === 0) {
      const next = tokens[startIdx + 1]
      if (next && next in TA_NUMBERS && TA_NUMBERS[next] < 10) {
        return { value: val + TA_NUMBERS[next], consumed: 2 }
      }
    }
    return { value: val, consumed: 1 }
  }
  // Tamil prefix compound (e.g. இருபத்துமூன்று, நூற்றுபத்தொன்பது)
  for (const [pref, base] of TA_PREFIX_TENS) {
    if (tok.startsWith(pref) && tok.length > pref.length) {
      const tail = tok.slice(pref.length)
      if (tail in TA_NUMBERS) return { value: base + TA_NUMBERS[tail], consumed: 1 }
      for (const [pref2, base2] of TA_PREFIX_TENS) {
        if (tail.startsWith(pref2)) {
          const tail2 = tail.slice(pref2.length)
          if (tail2 in TA_NUMBERS) return { value: base + base2 + TA_NUMBERS[tail2], consumed: 1 }
        }
      }
    }
  }
  return null
}

function matchBook(candidateRaw: string, customAliases?: Record<string, number>): {
  bookId: number
  score: number
  source: 'en' | 'ta' | 'tanglish'
} | null {
  const key = normalizeBookKey(candidateRaw)
  if (!key || key.length < 2) return null

  if (customAliases) {
    for (const [alias, id] of Object.entries(customAliases)) {
      if (normalizeBookKey(alias) === key) {
        return { bookId: id, score: 1.0, source: isTamilText(alias) ? 'ta' : 'en' }
      }
    }
  }

  // 1. Exact alias match
  for (const a of BOOK_ALIASES) {
    if (a.key === key) {
      return { bookId: a.bookId, score: 1.0, source: a.source }
    }
  }

  // 2. Prefix match (length >= 3)
  if (key.length >= 3) {
    let bestPref: AliasEntry | null = null
    for (const a of BOOK_ALIASES) {
      if (a.key.startsWith(key) && (!bestPref || a.key.length < bestPref.key.length)) {
        bestPref = a
      }
    }
    if (bestPref) {
      const ratio = key.length / bestPref.key.length
      if (ratio >= 0.45) {
        return { bookId: bestPref.bookId, score: 0.78 + ratio * 0.16, source: bestPref.source }
      }
    }
  }

  // 3. Fuzzy edit-distance match (catches "matthre" -> "matthew", "revalation" -> "revelation", "sangeethm" -> "sangeetham")
  if (key.length >= 4 && !/\d/.test(key.slice(1))) {
    let best: { bookId: number; score: number; source: 'en' | 'ta' | 'tanglish' } | null = null
    for (const a of BOOK_ALIASES) {
      if (a.key.length < 4) continue
      if (Math.abs(a.key.length - key.length) > 3) continue
      const maxLen = Math.max(a.key.length, key.length)
      const dist = levenshtein(key, a.key)
      const sim = 1 - dist / maxLen
      // Avoid matching different numbered books (1 John vs 2 John)
      const kLead = /^\d/.exec(key)?.[0] ?? ''
      const aLead = /^\d/.exec(a.key)?.[0] ?? ''
      if (kLead !== aLead) continue
      // Also require same script (Tamil vs Latin)
      if (isTamilText(key) !== isTamilText(a.key)) continue
      const threshold = maxLen <= 5 ? 0.72 : 0.66
      if (sim >= threshold && (!best || sim > best.score)) {
        best = { bookId: a.bookId, score: sim * 0.94, source: a.source }
      }
    }
    if (best) return best
  }

  return null
}

function resolveBookOrdinal(tok: string): number | null {
  if (tok === '1' || tok === '1st' || tok === 'first' || tok === 'one' || tok === 'i' || tok === 'முதலாம்' || tok === 'முதல்' || tok === 'mudhal') return 1
  if (tok === '2' || tok === '2nd' || tok === 'second' || tok === 'two' || tok === 'ii' || tok === 'இரண்டாம்' || tok === 'irandam' || tok === 'rendam') return 2
  if (tok === '3' || tok === '3rd' || tok === 'third' || tok === 'three' || tok === 'iii' || tok === 'மூன்றாம்' || tok === 'moondram') return 3
  return null
}

/**
 * Parses a typed or spoken scripture reference in English, Tamil script, or Tanglish.
 * Examples:
 *   "matthre 5:11" -> Matthew 5:11
 *   "first john chapter three verse sixteen" -> 1 John 3:16
 *   "turn with me to romans 8 28 to 31" -> Romans 8:28-31
 *   "மத்தேயு 5:11" -> Matthew 5:11
 *   "சங்கீதம் இருபத்து மூன்று ஒன்று" -> Psalms 23:1
 *   "yovan 3 16" -> John 3:16
 *   "john 316" -> John 3:16
 */
export function parseScriptureReference(
  input: string,
  options?: {
    acousticConfidence?: number
    customAliases?: Record<string, number>
  }
): ParsedReference | null {
  const raw = input.trim()
  if (!raw) return null

  const normalized = normalizeText(raw)
  const rawTokens = normalized.split(' ').filter(Boolean)
  // Keep meaningful tokens (preserve ':sep:' as boundary marker)
  const tokens: string[] = []
  for (const t of rawTokens) {
    if (t === ':sep:') {
      if (tokens.length && tokens[tokens.length - 1] !== ':') tokens.push(':')
      continue
    }
    if (FILLER_CUES.has(t) && !CHAPTER_CUES.has(t) && !VERSE_CUES.has(t) && !RANGE_CUES.has(t)) {
      // Only skip fillers before we match a number or if clearly filler
      tokens.push(`~${t}`)
      continue
    }
    tokens.push(t)
  }

  // Try sliding start index to find book name even inside a preacher sentence
  let bestResult: ParsedReference | null = null
  const cleanTok = (t: string) => (t.startsWith('~') ? t.slice(1) : t)

  for (let i = 0; i < tokens.length; i++) {
    const t0 = tokens[i]
    if (t0 === ':' || t0 === '-' || t0.startsWith('~')) continue
    if (CHAPTER_CUES.has(t0) || VERSE_CUES.has(t0)) continue

    // Try 3-word, 2-word, 1-word book candidates (including ordinal prefix conversion)
    for (const span of [3, 2, 1]) {
      if (i + span > tokens.length) continue
      const slice = tokens.slice(i, i + span)
      if (slice.some((s) => s === ':' || s === '-')) continue
      const words = slice.map(cleanTok)
      // Reject any numeric token inside book candidate after index 0 (prevents "matthew 99" matching "matthew")
      if (words.slice(1).some((w) => /^\d+$/.test(w))) continue
      // Normalize leading ordinal word ("first john" -> "1 john", "i corinthians" -> "1 corinthians")
      const ord = resolveBookOrdinal(words[0])
      if (words.length >= 2 && ord === null && /^\d+$/.test(words[0])) continue
      const candidateParts = ord && words.length >= 2 ? [String(ord), ...words.slice(1)] : words
      const candidateStr = candidateParts.join(' ')

      // Avoid matching bare number as book
      if (/^\d+$/.test(candidateStr)) continue
      const bookHit = matchBook(candidateStr, options?.customAliases)
      if (!bookHit) continue

      const book = getBookById(bookHit.bookId)
      if (!book) continue

      // Now parse numbers after book span
      let cursor = i + span
      let hasExplicitCue = false
      const nums: Array<{ value: number; isRangeStart?: boolean }> = []
      let expectingRangeEnd = false
      let endVerse: number | undefined

      while (cursor < tokens.length && nums.length < 3) {
        const cur = tokens[cursor]
        const curClean = cleanTok(cur)
        if (cur === ':' || cur.startsWith('~')) {
          if (cur === ':' && nums.length === 1) hasExplicitCue = true
          cursor++
          continue
        }
        if (CHAPTER_CUES.has(curClean) || VERSE_CUES.has(curClean)) {
          hasExplicitCue = true
          cursor++
          continue
        }
        if (cur === '-' || RANGE_CUES.has(curClean)) {
          if (nums.length >= 2) {
            expectingRangeEnd = true
            cursor++
            continue
          }
          cursor++
          continue
        }
        const parsedNum = parseSpokenNumberSequence(tokens.map(cleanTok), cursor)
        if (parsedNum && parsedNum.value > 0) {
          if (expectingRangeEnd && nums.length >= 2) {
            endVerse = parsedNum.value
            break
          }
          nums.push({ value: parsedNum.value })
          cursor += parsedNum.consumed
        } else {
          // Stop if another word breaks the reference sequence after we already have chapter
          if (nums.length >= 1) break
          cursor++
        }
      }

      if (nums.length === 0) continue

      let chapter = nums[0].value
      let verse = nums.length >= 2 ? nums[1].value : 1
      let resolvedEnd = endVerse ?? (nums.length >= 3 ? nums[2].value : undefined)

      // Handle concatenated spoken ref like "john 316" -> John 3:16
      if (nums.length === 1 && chapter > book.chapterCounts.length && chapter >= 100 && chapter <= 9999) {
        const s = String(chapter)
        let fixed = false
        for (const splitAt of [1, 2, 3]) {
          if (splitAt >= s.length) continue
          const cTry = Number(s.slice(0, splitAt))
          const vTry = Number(s.slice(splitAt))
          if (isValidRef(book.id, cTry, vTry)) {
            chapter = cTry
            verse = vTry
            fixed = true
            break
          }
        }
        if (!fixed) continue
      }

      // Single-chapter books ("Jude 5" -> Jude 1:5, "Jude 5 to 8" -> Jude 1:5-8, "Obadiah 4" -> Obadiah 1:4)
      if (book.chapterCounts.length === 1) {
        if (nums.length === 1 && chapter > 1 && isValidRef(book.id, 1, chapter)) {
          verse = chapter
          chapter = 1
        } else if (nums.length === 2 && !hasExplicitCue && chapter > 1 && isValidRef(book.id, 1, chapter, verse)) {
          resolvedEnd = verse
          verse = chapter
          chapter = 1
        }
      }

      // Validate range or single verse against versification table
      if (!isValidRef(book.id, chapter, verse, resolvedEnd)) {
        if (resolvedEnd !== undefined && isValidRef(book.id, chapter, verse)) {
          resolvedEnd = undefined
        } else {
          continue
        }
      }

      const acoustic = options?.acousticConfidence ?? 1.0
      const cueBonus = hasExplicitCue ? 0.06 : 0
      const explicitVerseBonus = nums.length >= 2 ? 0.04 : -0.05
      const confidence = Math.max(0, Math.min(1, bookHit.score * 0.85 + acoustic * 0.1 + cueBonus + explicitVerseBonus))

      const ref: VerseRef = {
        book: book.id,
        chapter,
        verse,
        ...(resolvedEnd && resolvedEnd > verse ? { endVerse: resolvedEnd } : {})
      }
      const parsed: ParsedReference = {
        ref,
        confidence,
        matchedBookText: words.join(' '),
        source: bookHit.source,
        hasExplicitCue,
        raw
      }
      if (!bestResult || parsed.confidence > bestResult.confidence) {
        bestResult = parsed
      }
    }
  }

  return bestResult
}

/**
 * Arbitrates parallel transcripts (e.g. Whisper-Large-v3-Turbo + Tamil-ASR-Qwen3)
 * and picks the highest-confidence valid scripture reference.
 */
export function arbitrateTranscripts(
  candidates: Array<{ text: string; confidence?: number; engine: string }>,
  customAliases?: Record<string, number>
): (ParsedReference & { engine: string }) | null {
  let winner: (ParsedReference & { engine: string }) | null = null
  const votes = new Map<string, number>()

  const parsedAll: Array<{ parsed: ParsedReference; engine: string }> = []
  for (const c of candidates) {
    if (!c.text.trim()) continue
    const p = parseScriptureReference(c.text, {
      acousticConfidence: c.confidence ?? 0.9,
      customAliases
    })
    if (p) {
      const k = `${p.ref.book}:${p.ref.chapter}:${p.ref.verse}:${p.ref.endVerse ?? ''}`
      votes.set(k, (votes.get(k) ?? 0) + 1)
      parsedAll.push({ parsed: p, engine: c.engine })
    }
  }

  for (const { parsed, engine } of parsedAll) {
    const k = `${parsed.ref.book}:${parsed.ref.chapter}:${parsed.ref.verse}:${parsed.ref.endVerse ?? ''}`
    const consensusBoost = (votes.get(k) ?? 1) > 1 ? 0.08 : 0
    const score = Math.min(1, parsed.confidence + consensusBoost)
    if (!winner || score > winner.confidence) {
      winner = { ...parsed, confidence: score, engine }
    }
  }
  return winner
}
