import { BIBLE_BOOKS, getBookById, isValidRef } from './books'
import { latinPhoneticSkeleton } from './englishPhonetics'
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

const CHAPTER_CUES = new Set(['chapter', 'chap', 'ch', 'chp'])
const VERSE_CUES = new Set(['verse', 'verses', 'ver', 'vs', 'v'])
const RANGE_CUES = new Set(['to', 'through', 'thru', 'till', 'until', 'dash'])
const FILLER_CUES = new Set([
  'turn', 'with', 'me', 'open', 'your', 'bible', 'bibles', 'to', 'the', 'book', 'of',
  'in', 'let', 'us', 'read', 'from', 'gospel', 'according', 'st', 'saint', 'please', 'go'
])

// Romanized Tanglish aliases present in shared BIBLE_BOOKS metadata (excluded from English voice matching)
const TANGLISH_ALIAS_FRAGMENTS = [
  'aathiyagamam','athiyagamam','adhiyagamam','yathiragamam','yaathiragamam','leviyaragamam',
  'ennagamam','upagamam','ubagamam','yosuva','yoshua','niyayathipathigal','rooth','samuvel',
  'rajakkal','irajakkal','nalagamam','naalagamam','esra','negemiya','nehemiya','yobu','yopu',
  'sangitham','sangeetham','sankeetham','sangeedam','neethimozhigal','neethimoligal','neethimoli','pirasangi','prasangi',
  'unnathapattu','unnadappattu','esaya','yesaya','yeesaya','eremiya','yeremiya','pulambal',
  'esekkiyel','ezekkiyel','thaniyel','daniyel','osiya','yovel','aamos','obathiya','yona',
  'meega','meeka','nagoom','aabakook','seppaniya','aagai','hagai','sagariya','sakariya','malkiya',
  'malgiya','matheyu','mattheyu','mathaiyu','marku','maarku','lukka','lookka','yovan','yowan',
  'yohaan','yowaan','apposthalar','apostalar','romar','korithiyar','korinthiyar','kalathiyar',
  'galathiyar','epesiyar','ebesiyar','pilippiyar','philippiyar','koloseyar','thesalonikkeyar',
  'thimotheyu','theethu','pilemon','ebireyar','ebreyar','yakkobu','yakobu','pethuru','pedhuru',
  'yutha','yoodha','velipaduthal','velipaduthina'
]

function normalizeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[’'`]/g, '')
    .replace(/\b(twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety)[-–—](one|two|three|four|five|six|seven|eight|nine)\b/gi, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .replace(/[:.,;!?()\[\]{}]/g, ' :sep: ')
    .replace(/[-–—]/g, ' - ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeBookKey(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[\s.\-']/g, '')
}

function hasTamilScript(s: string): boolean {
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
  phonoKey: string
  raw: string
  source: 'en'
}

const BOOK_ALIASES: AliasEntry[] = (() => {
  const list: AliasEntry[] = []
  const seen = new Set<string>()
  for (const b of BIBLE_BOOKS) {
    const push = (raw: string) => {
      if (hasTamilScript(raw)) return
      const key = normalizeBookKey(raw)
      if (!key) return
      const uniq = `${b.id}|${key}`
      if (seen.has(uniq)) return
      seen.add(uniq)
      const phonoKey = latinPhoneticSkeleton(key)
      list.push({ bookId: b.id, key, phonoKey, raw, source: 'en' })
    }
    push(b.enName)
    push(b.enShort)
    for (const a of b.aliases) {
      if (hasTamilScript(a)) continue
      if (TANGLISH_ALIAS_FRAGMENTS.some((t) => a.includes(t))) continue
      push(a)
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
  return null
}

function matchBook(
  candidateRaw: string,
  customAliases?: Record<string, number>,
  allowShortFuzzy = false
): {
  bookId: number
  score: number
  source: 'en'
} | null {
  const key = normalizeBookKey(candidateRaw)
  if (!key || key.length < 2) return null

  if (customAliases) {
    for (const [alias, id] of Object.entries(customAliases)) {
      const aKey = normalizeBookKey(alias)
      if (aKey === key) {
        return { bookId: id, score: 1.0, source: 'en' }
      }
      const aPhono = latinPhoneticSkeleton(alias)
      const fPhono = latinPhoneticSkeleton(key)
      if (aPhono.length >= 3 && aPhono === fPhono) {
        return { bookId: id, score: 0.96, source: 'en' }
      }
    }
  }

  // 1. Exact alias match
  for (const a of BOOK_ALIASES) {
    if (a.key === key) {
      return { bookId: a.bookId, score: 1.0, source: 'en' }
    }
  }

  // 2. Exact phonetic skeleton match (handles "phillipians", "revalation", "matthre")
  const phono = latinPhoneticSkeleton(key)
  if (phono.length >= 3) {
    const kLead = /^\d/.exec(key)?.[0] ?? ''
    for (const a of BOOK_ALIASES) {
      if (a.phonoKey === phono) {
        const aLead = /^\d/.exec(a.key)?.[0] ?? ''
        if (kLead !== aLead) continue
        return { bookId: a.bookId, score: 0.94, source: 'en' }
      }
    }
  }

  // 3. Prefix match (length >= 3)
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
        return { bookId: bestPref.bookId, score: 0.78 + ratio * 0.16, source: 'en' }
      }
    }
  }

  // 4. Phonetic & raw Levenshtein fuzzy match
  const minFuzzyLen = allowShortFuzzy ? 3 : 4
  if (key.length < minFuzzyLen || /\d/.test(key.slice(1))) return null
  const kLead = /^\d/.exec(key)?.[0] ?? ''
  let best: { bookId: number; score: number; source: 'en' } | null = null
  for (const a of BOOK_ALIASES) {
    if (a.key.length < minFuzzyLen) continue
    const aLead = /^\d/.exec(a.key)?.[0] ?? ''
    if (kLead !== aLead) continue

    const rawMax = Math.max(a.key.length, key.length)
    const rawSim = Math.abs(a.key.length - key.length) <= 3
      ? 1 - levenshtein(key, a.key) / rawMax
      : 0

    let phonoSim = 0
    if (phono.length >= 3 && a.phonoKey.length >= 3 && Math.abs(a.phonoKey.length - phono.length) <= 3) {
      const pMax = Math.max(a.phonoKey.length, phono.length)
      phonoSim = 1 - levenshtein(phono, a.phonoKey) / pMax
    }

    const sim = Math.max(rawSim, phonoSim)
    const maxLen = Math.max(rawMax, a.phonoKey.length, phono.length)
    const threshold = maxLen <= 5 ? 0.72 : 0.65
    if (sim >= threshold) {
      const weighted = sim * (phonoSim >= rawSim ? 0.93 : 0.94)
      if (!best || weighted > best.score) {
        best = { bookId: a.bookId, score: weighted, source: 'en' }
      }
    }
  }
  return best
}

function resolveBookOrdinal(tok: string): number | null {
  if (['1', '1st', 'first', 'one', 'i'].includes(tok)) return 1
  if (['2', '2nd', 'second', 'two', 'ii'].includes(tok)) return 2
  if (['3', '3rd', 'third', 'three', 'iii'].includes(tok)) return 3
  return null
}

/**
 * Parses a typed or spoken English scripture reference.
 * Examples:
 *   "matthre 5:11" -> Matthew 5:11
 *   "first john chapter three verse sixteen" -> 1 John 3:16
 *   "turn with me to romans 8 28 to 31" -> Romans 8:28-31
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
  const tokens: string[] = []
  for (const t of rawTokens) {
    if (t === ':sep:') {
      if (tokens.length && tokens[tokens.length - 1] !== ':') tokens.push(':')
      continue
    }
    if (FILLER_CUES.has(t) && !CHAPTER_CUES.has(t) && !VERSE_CUES.has(t) && !RANGE_CUES.has(t)) {
      tokens.push(`~${t}`)
      continue
    }
    tokens.push(t)
  }

  let bestResult: ParsedReference | null = null
  const cleanTok = (t: string) => (t.startsWith('~') ? t.slice(1) : t)

  for (let i = 0; i < tokens.length; i++) {
    const t0 = tokens[i]
    if (t0 === ':' || t0 === '-' || t0.startsWith('~')) continue
    if (CHAPTER_CUES.has(t0) || VERSE_CUES.has(t0)) continue

    for (const span of [3, 2, 1]) {
      if (i + span > tokens.length) continue
      const slice = tokens.slice(i, i + span)
      if (slice.some((s) => s === ':' || s === '-')) continue
      const words = slice.map(cleanTok)
      if (words.slice(1).some((w) => /^\d+$/.test(w))) continue
      const ord = resolveBookOrdinal(words[0])
      if (words.length >= 2 && ord === null && /^\d+$/.test(words[0])) continue
      const candidateParts = ord && words.length >= 2 ? [String(ord), ...words.slice(1)] : words
      const candidateStr = candidateParts.join(' ')

      if (/^\d+$/.test(candidateStr)) continue
      const hasCueInUtterance = tokens.some((tk) => {
        const c = cleanTok(tk)
        return CHAPTER_CUES.has(c) || VERSE_CUES.has(c) || tk === ':'
      })
      const bookHit = matchBook(candidateStr, options?.customAliases, hasCueInUtterance)
      if (!bookHit) continue

      const book = getBookById(bookHit.bookId)
      if (!book) continue

      let cursor = i + span
      let hasExplicitCue = false
      const nums: Array<{ value: number }> = []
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

      // Single-chapter books ("Jude 5" -> Jude 1:5, "Jude 5 to 8" -> Jude 1:5-8)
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

export function extractBookCandidate(
  input: string,
  customAliases?: Record<string, number>
): { bookId: number; score: number; matchedText: string; source: 'en' } | null {
  const raw = input.trim()
  if (!raw) return null
  const normalized = normalizeText(raw)
  const rawTokens = normalized.split(' ').filter((t) => t && t !== ':sep:')
  const tokens = rawTokens.filter((t) => !FILLER_CUES.has(t) && !CHAPTER_CUES.has(t) && !VERSE_CUES.has(t) && !RANGE_CUES.has(t) && t !== '-')
  let best: { bookId: number; score: number; matchedText: string; source: 'en' } | null = null
  for (let i = 0; i < tokens.length; i++) {
    for (const span of [3, 2, 1]) {
      if (i + span > tokens.length) continue
      const words = tokens.slice(i, i + span)
      if (words.slice(1).some((w) => /^\d+$/.test(w))) continue
      const ord = resolveBookOrdinal(words[0])
      if (words.length >= 2 && ord === null && /^\d+$/.test(words[0])) continue
      const candidateParts = ord && words.length >= 2 ? [String(ord), ...words.slice(1)] : words
      const candidateStr = candidateParts.join(' ')
      if (/^\d+$/.test(candidateStr)) continue
      const hit = matchBook(candidateStr, customAliases, false)
      if (hit && (!best || hit.score > best.score)) {
        best = { bookId: hit.bookId, score: hit.score, matchedText: words.join(' '), source: hit.source }
      }
    }
  }
  return best
}

export function extractNumberSequence(input: string): {
  nums: number[]
  hasExplicitCue: boolean
  ordinalPrefix: number | null
} {
  const normalized = normalizeText(input)
  const rawTokens = normalized.split(' ').filter(Boolean)
  const cleanTokens: string[] = []
  let hasExplicitCue = false
  for (const t of rawTokens) {
    if (t === ':sep:') {
      if (cleanTokens.length && cleanTokens[cleanTokens.length - 1] !== ':') cleanTokens.push(':')
      continue
    }
    if (CHAPTER_CUES.has(t) || VERSE_CUES.has(t)) hasExplicitCue = true
    cleanTokens.push(t)
  }
  const nums: number[] = []
  let ordinalPrefix: number | null = null
  let cursor = 0
  while (cursor < cleanTokens.length && nums.length < 3) {
    const cur = cleanTokens[cursor]
    if (cur === ':' || cur === '-' || CHAPTER_CUES.has(cur) || VERSE_CUES.has(cur) || RANGE_CUES.has(cur) || FILLER_CUES.has(cur)) {
      if (cur === ':' && nums.length === 1) hasExplicitCue = true
      cursor++
      continue
    }
    const ord = resolveBookOrdinal(cur)
    if (ord !== null && cursor === 0 && nums.length === 0) {
      ordinalPrefix = ord
      cursor++
      continue
    }
    const parsed = parseSpokenNumberSequence(cleanTokens, cursor)
    if (parsed && parsed.value > 0) {
      nums.push(parsed.value)
      cursor += parsed.consumed
    } else {
      cursor++
    }
  }
  return { nums, hasExplicitCue, ordinalPrefix }
}

/**
 * Fuses a valid scripture reference when one transcript candidate captured the book name
 * and another captured the chapter/verse digits.
 */
export function fuseCrossEngineCandidates(
  candidates: Array<{ text: string; confidence?: number; engine: string }>,
  customAliases?: Record<string, number>
): (ParsedReference & { engine: string }) | null {
  if (candidates.length < 2) return null
  let bestBook: { bookId: number; score: number; matchedText: string; source: 'en'; conf: number } | null = null
  let bestNums: { nums: number[]; hasExplicitCue: boolean; conf: number } | null = null

  for (const c of candidates) {
    if (!c.text.trim()) continue
    const ac = c.confidence ?? 0.85
    const b = extractBookCandidate(c.text, customAliases)
    if (b && (!bestBook || b.score * ac > bestBook.score * bestBook.conf)) {
      bestBook = { ...b, conf: ac }
    }
    const n = extractNumberSequence(c.text)
    if (n.nums.length >= 2 && (!bestNums || (n.hasExplicitCue ? 1 : 0) + n.nums.length > (bestNums.hasExplicitCue ? 1 : 0) + bestNums.nums.length)) {
      bestNums = { nums: n.nums, hasExplicitCue: n.hasExplicitCue, conf: ac }
    }
  }
  if (!bestBook || !bestNums) return null

  const book = getBookById(bestBook.bookId)
  if (!book) return null
  let chapter = bestNums.nums[0]
  let verse = bestNums.nums[1]
  let endVerse = bestNums.nums.length >= 3 ? bestNums.nums[2] : undefined
  if (book.chapterCounts.length === 1 && !bestNums.hasExplicitCue && chapter > 1 && isValidRef(book.id, 1, chapter, verse)) {
    endVerse = verse
    verse = chapter
    chapter = 1
  }
  if (!isValidRef(book.id, chapter, verse, endVerse)) {
    if (endVerse !== undefined && isValidRef(book.id, chapter, verse)) endVerse = undefined
    else return null
  }
  const conf = Math.max(0, Math.min(0.92, bestBook.score * 0.78 + Math.min(bestBook.conf, bestNums.conf) * 0.1 + (bestNums.hasExplicitCue ? 0.05 : 0)))
  return {
    ref: { book: book.id, chapter, verse, ...(endVerse && endVerse > verse ? { endVerse } : {}) },
    confidence: conf,
    matchedBookText: bestBook.matchedText,
    source: bestBook.source,
    hasExplicitCue: bestNums.hasExplicitCue,
    raw: candidates.map((c) => c.text).filter(Boolean).join(' | '),
    engine: 'fused'
  }
}

/**
 * Picks the highest-confidence valid English scripture reference from transcript candidates
 * (falling back to slot fusion when split across candidates).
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
  if (winner) return winner
  return fuseCrossEngineCandidates(candidates, customAliases)
}
