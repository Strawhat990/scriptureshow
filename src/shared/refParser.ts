import { BIBLE_BOOKS, getBookById, isValidRef } from './books'
import { hasTamilScript, latinPhoneticSkeleton, stripTamilCaseSuffix, tamilPhoneticSkeleton } from './tamilPhonetics'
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

// Tamil script + Romanized Tanglish spoken numbers (including colloquial -த்தி / நூத்தி forms 1..176)
const TA_NUMBERS: Record<string, number> = {
  'ஒன்று': 1, 'ஒண்ணு': 1, 'ஒன்னு': 1, 'முதல்': 1, 'முதலாம்': 1, 'ஒன்றாம்': 1, 'ஒண்ணாம்': 1,
  'onru': 1, 'onnu': 1, 'ondru': 1, 'mudhal': 1, 'muthal': 1,
  'இரண்டு': 2, 'ரெண்டு': 2, 'இரண்டாம்': 2, 'ரெண்டாம்': 2, 'irandu': 2, 'rendu': 2, 'irandam': 2, 'rendam': 2,
  'மூன்று': 3, 'மூணு': 3, 'மூன்றாம்': 3, 'மூணாம்': 3, 'moondru': 3, 'moonu': 3, 'mundram': 3, 'moonam': 3,
  'நான்கு': 4, 'நாலு': 4, 'நான்காம்': 4, 'நாலாம்': 4, 'naangu': 4, 'naalu': 4, 'nangu': 4, 'nalu': 4,
  'ஐந்து': 5, 'அஞ்சு': 5, 'ஐந்தாம்': 5, 'அஞ்சாம்': 5, 'ainthu': 5, 'aindhu': 5, 'anju': 5, 'aindu': 5,
  'ஆறு': 6, 'ஆறாம்': 6, 'aaru': 6, 'aru': 6,
  'ஏழு': 7, 'ஏழாம்': 7, 'ezhu': 7, 'elu': 7,
  'எட்டு': 8, 'எட்டாம்': 8, 'ettu': 8,
  'ஒன்பது': 9, 'ஒம்பது': 9, 'ஒன்பதாம்': 9, 'onbathu': 9, 'ombadhu': 9, 'onbadhu': 9, 'ombathu': 9,
  'பத்து': 10, 'பத்தாம்': 10, 'patthu': 10, 'pathu': 10,
  'பதினொன்று': 11, 'பதினொண்ணு': 11, 'பதினொன்னு': 11, 'பதினொன்றாம்': 11, 'pathinonnu': 11, 'padhinonru': 11,
  'பன்னிரண்டு': 12, 'பன்னெண்டு': 12, 'பன்னிரெண்டு': 12, 'பன்னிரண்டாம்': 12, 'pannirendu': 12, 'pannendu': 12,
  'பதிமூன்று': 13, 'பதிமூணு': 13, 'பதிமூன்றாம்': 13, 'pathimoonu': 13, 'padhimoondru': 13,
  'பதினான்கு': 14, 'பதிநாலு': 14, 'பதினாலு': 14, 'pathinaalu': 14, 'padhinaangu': 14,
  'பதினைந்து': 15, 'பதினஞ்சு': 15, 'பதினைந்தாம்': 15, 'pathinainthu': 15, 'pathinanju': 15,
  'பதினாறு': 16, 'பதினாறாம்': 16, 'pathinaaru': 16, 'padhinaaru': 16,
  'பதினேழு': 17, 'பதினேழாம்': 17, 'pathinezhu': 17, 'padhinezhu': 17,
  'பதினெட்டு': 18, 'பதினெட்டாம்': 18, 'pathinettu': 18, 'padhinettu': 18,
  'பத்தொன்பது': 19, 'பத்தொம்பது': 19, 'பத்தொன்பதாம்': 19, 'pathonbathu': 19, 'patthonbadhu': 19, 'pathombathu': 19,
  'இருபது': 20, 'இருபத்து': 20, 'இருபத்தி': 20, 'இருவத்தி': 20, 'இருபத்': 20,
  'irupathu': 20, 'irupathi': 20, 'iruvadhu': 20, 'irubathu': 20, 'iruvathu': 20, 'iruvathi': 20,
  'முப்பது': 30, 'முப்பத்து': 30, 'முப்பத்தி': 30, 'முப்பத்': 30,
  'muppathu': 30, 'muppathi': 30, 'muppadhu': 30,
  'நாற்பது': 40, 'நாப்பது': 40, 'நாற்பத்து': 40, 'நாற்பத்தி': 40, 'நாப்பத்தி': 40, 'நாற்பத்': 40,
  'naarpathu': 40, 'naarpathi': 40, 'naarpadhu': 40, 'napathu': 40, 'napathi': 40,
  'ஐம்பது': 50, 'அம்பது': 50, 'ஐம்பத்து': 50, 'ஐம்பத்தி': 50, 'அம்பத்தி': 50, 'ஐம்பத்': 50,
  'aimbathu': 50, 'ambathu': 50, 'ambathi': 50, 'aimbathi': 50,
  'அறுபது': 60, 'அறுபத்து': 60, 'அறுபத்தி': 60, 'அறுபத்': 60,
  'arupathu': 60, 'arupathi': 60, 'arubathu': 60,
  'எழுபது': 70, 'எழுபத்து': 70, 'எழுபத்தி': 70, 'எழுபத்': 70,
  'ezhupathu': 70, 'ezhupathi': 70, 'elupathu': 70, 'elupathi': 70,
  'எண்பது': 80, 'எம்பது': 80, 'எண்பத்து': 80, 'எண்பத்தி': 80, 'எம்பத்தி': 80, 'எண்பத்': 80,
  'enbathu': 80, 'enbathi': 80, 'embathi': 80,
  'தொண்ணூறு': 90, 'தொண்ணூற்று': 90, 'தொண்ணூத்தி': 90, 'தொன்னூத்தி': 90, 'தொண்ணூத்': 90,
  'thonnooru': 90, 'thonnoothi': 90, 'thonooru': 90,
  'நூறு': 100, 'நூற்று': 100, 'நூத்தி': 100, 'நூத்து': 100,
  'nooru': 100, 'noothi': 100, 'nootru': 100,
  // Tamil-script English spoken numbers (produced by Tamil-ASR-Qwen3 on Tanglish/English speech!)
  'ஒன்': 1, 'வன்': 1, 'வண்': 1,
  'டூ': 2, 'ட்டூ': 2,
  'த்ரீ': 3, 'திரீ': 3, 'தீரீ': 3,
  'ஃபோர்': 4, 'போர்': 4, 'ஃபோ': 4,
  'ஃபைவ்': 5, 'பைவ்': 5, 'ஃபை': 5, 'ஃபைய்': 5,
  'சிக்ஸ்': 6, 'ஸிக்ஸ்': 6, 'சிக்ஸ': 6,
  'செவன்': 7, 'ஸெவன்': 7,
  'எயிட்': 8, 'எய்ட்': 8, 'ஏய்ட்': 8,
  'நைன்': 9, 'நெய்ன்': 9,
  'டென்': 10, 'ட்டென்': 10,
  'எலவன்': 11, 'லெவன்': 11, 'இலவன்': 11, 'எலெவன்': 11,
  'ட்வெல்வ்': 12, 'ட்வெல்': 12, 'டுவெல்வ்': 12,
  'தேர்ட்டீன்': 13, 'தேர்டீன்': 13, 'தர்ட்டீன்': 13,
  'ஃபோர்ட்டீன்': 14, 'போர்ட்டீன்': 14, 'ஃபோர்டீன்': 14,
  'ஃபிப்டீன்': 15, 'பிப்டீன்': 15, 'ஃபிஃப்டீன்': 15,
  'சிக்ஸ்டீன்': 16, 'ஸிக்ஸ்டீன்': 16, 'சிக்ஸ்டின்': 16,
  'செவன்டீன்': 17, 'செவென்டீன்': 17, 'ஸெவன்டீன்': 17,
  'எய்ட்டீன்': 18, 'எயிடீன்': 18, 'எய்டீன்': 18,
  'நைன்டீன்': 19, 'நெய்ன்டீன்': 19,
  'ட்வென்டி': 20, 'டுவென்டி': 20, 'ட்வென்ட்டி': 20, 'டிவண்டி': 20,
  'தேர்டி': 30, 'தேர்ட்டி': 30, 'தர்ட்டி': 30,
  'ஃபோர்டி': 40, 'ஃபோர்ட்டி': 40, 'போர்ட்டி': 40,
  'ஃபிப்டி': 50, 'ஃபிப்ட்டி': 50, 'பிப்டி': 50,
  'சிக்ஸ்டி': 60, 'ஸிக்ஸ்டி': 60,
  'செவன்டி': 70, 'ஸெவன்டி': 70,
  'எய்டி': 80, 'எய்ட்டி': 80,
  'நைன்டி': 90, 'நைன்ட்டி': 90,
  'ஹண்ட்ரட்': 100, 'அண்ட்ரட்': 100, 'ஹன்ட்ரட்': 100
}

const TA_PREFIX_TENS: Array<[string, number]> = [
  ['நூற்று', 100], ['நூத்தி', 100], ['நூத்து', 100], ['nootru', 100], ['noothi', 100], ['nooru', 100],
  ['இருபத்து', 20], ['இருபத்தி', 20], ['இருவத்தி', 20], ['இருபத்', 20], ['irupathi', 20], ['irupathu', 20], ['iruvathi', 20], ['iruvathu', 20], ['irubathu', 20],
  ['முப்பத்து', 30], ['முப்பத்தி', 30], ['முப்பத்', 30], ['muppathi', 30], ['muppathu', 30],
  ['நாற்பத்து', 40], ['நாற்பத்தி', 40], ['நாப்பத்தி', 40], ['நாற்பத்', 40], ['naarpathi', 40], ['naarpathu', 40], ['napathi', 40], ['napathu', 40],
  ['ஐம்பத்து', 50], ['ஐம்பத்தி', 50], ['அம்பத்தி', 50], ['ஐம்பத்', 50], ['aimbathi', 50], ['aimbathu', 50], ['ambathi', 50], ['ambathu', 50],
  ['அறுபத்து', 60], ['அறுபத்தி', 60], ['அறுபத்', 60], ['arupathi', 60], ['arupathu', 60],
  ['எழுபத்து', 70], ['எழுபத்தி', 70], ['எழுபத்', 70], ['ezhupathi', 70], ['ezhupathu', 70], ['elupathi', 70],
  ['எண்பத்து', 80], ['எண்பத்தி', 80], ['எம்பத்தி', 80], ['எண்பத்', 80], ['enbathi', 80], ['enbathu', 80], ['embathi', 80],
  ['தொண்ணூற்று', 90], ['தொண்ணூத்தி', 90], ['தொன்னூத்தி', 90], ['thonnoothi', 90], ['thonnooru', 90]
]

const CHAPTER_CUES = new Set([
  'chapter', 'chap', 'ch', 'chp',
  'அதிகாரம்', 'அதிகாரத்தில்', 'அதிகாரத்திலே', 'அதிகார', 'அதி',
  'சாப்டர்', 'சேப்டர்', 'சப்டர்',
  'adhigaram', 'athigaram', 'adhikaram', 'adigaram'
])
const VERSE_CUES = new Set([
  'verse', 'verses', 'ver', 'vs', 'v',
  'வசனம்', 'வசனத்தில்', 'வசனத்திலே', 'வசனங்கள்', 'வசன', 'வச', 'வச்சனம்', 'வ',
  'வெர்ஸ்', 'வேர்ஸ்', 'வர்ஸ்', 'வெர்சஸ்',
  'vasanam', 'vasanangal', 'vacanam'
])
const RANGE_CUES = new Set(['to', 'through', 'thru', 'till', 'until', 'dash', 'முதல்', 'வரை', 'வரைக்கும்', 'வரையில்', 'varai', 'varaikkum'])
const FILLER_CUES = new Set([
  'turn', 'with', 'me', 'open', 'your', 'bible', 'bibles', 'to', 'the', 'book', 'of',
  'in', 'let', 'us', 'read', 'from', 'gospel', 'according', 'st', 'saint', 'please', 'go',
  'எடுத்துக்கொள்ளுங்கள்', 'எடுத்துக்', 'கொள்ளுங்கள்', 'வாசிக்கலாம்', 'எடுங்கள்', 'பாருங்கள்',
  'எடுக்கவும்', 'படியுங்கள்', 'திருப்புங்கள்', 'புத்தகத்தில்', 'சுவிசேஷம்', 'நாம்',
  'டேர்ன்', 'டர்ன்', 'வித்', 'மீ', 'டு', 'தி',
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
  phonoKey: string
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
      const phonoKey = isTamilText(key) ? tamilPhoneticSkeleton(key) : latinPhoneticSkeleton(key)
      list.push({ bookId: b.id, key, phonoKey, raw, source })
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

function matchBook(
  candidateRaw: string,
  customAliases?: Record<string, number>,
  allowShortFuzzy = false
): {
  bookId: number
  score: number
  source: 'en' | 'ta' | 'tanglish'
} | null {
  const key = normalizeBookKey(candidateRaw)
  if (!key || key.length < 2) return null

  const candidateForms = isTamilText(candidateRaw)
    ? stripTamilCaseSuffix(candidateRaw.replace(/\s+/g, '')).map(normalizeBookKey).filter((s) => s.length >= 2)
    : [key]
  // Also allow suffix-stripped final word when candidate contains a leading ordinal ("1 கொரிந்தியரில்")
  if (isTamilText(candidateRaw) && candidateRaw.includes(' ')) {
    const parts = candidateRaw.trim().split(/\s+/)
    const last = parts[parts.length - 1]
    for (const stem of stripTamilCaseSuffix(last)) {
      const joined = normalizeBookKey([...parts.slice(0, -1), stem].join(' '))
      if (joined.length >= 2 && !candidateForms.includes(joined)) candidateForms.push(joined)
    }
  }

  if (customAliases) {
    for (const [alias, id] of Object.entries(customAliases)) {
      const aKey = normalizeBookKey(alias)
      const aPhono = isTamilText(alias) ? tamilPhoneticSkeleton(alias) : latinPhoneticSkeleton(alias)
      for (const form of candidateForms) {
        if (aKey === form) {
          return { bookId: id, score: 1.0, source: isTamilText(alias) ? 'ta' : 'en' }
        }
        const fPhono = isTamilText(form) ? tamilPhoneticSkeleton(form) : latinPhoneticSkeleton(form)
        if (aPhono.length >= 3 && aPhono === fPhono) {
          return { bookId: id, score: 0.96, source: isTamilText(alias) ? 'ta' : 'en' }
        }
      }
    }
  }

  // 1. Exact alias match (including Tamil case-suffix stems)
  for (const form of candidateForms) {
    for (const a of BOOK_ALIASES) {
      if (a.key === form) {
        return { bookId: a.bookId, score: form === key ? 1.0 : 0.96, source: a.source }
      }
    }
  }

  // 2. Exact phonetic skeleton match (handles "மத்தேஉ", "பிலிபியர்", "கொலோசியர்", "phillipians", "revalation")
  for (const form of candidateForms) {
    const isTa = isTamilText(form)
    const phono = isTa ? tamilPhoneticSkeleton(form) : latinPhoneticSkeleton(form)
    if (phono.length < 3) continue
    for (const a of BOOK_ALIASES) {
      if (isTa !== isTamilText(a.key)) continue
      if (a.phonoKey === phono) {
        // Avoid matching different numbered books (1 John vs 2 John)
        const kLead = /^\d/.exec(form)?.[0] ?? ''
        const aLead = /^\d/.exec(a.key)?.[0] ?? ''
        if (kLead !== aLead) continue
        return { bookId: a.bookId, score: 0.94, source: a.source }
      }
    }
  }

  // 3. Prefix match (length >= 3)
  for (const form of candidateForms) {
    if (form.length < 3) continue
    let bestPref: AliasEntry | null = null
    for (const a of BOOK_ALIASES) {
      if (isTamilText(form) !== isTamilText(a.key)) continue
      if (a.key.startsWith(form) && (!bestPref || a.key.length < bestPref.key.length)) {
        bestPref = a
      }
    }
    if (bestPref) {
      const ratio = form.length / bestPref.key.length
      if (ratio >= 0.45) {
        return { bookId: bestPref.bookId, score: 0.78 + ratio * 0.16, source: bestPref.source }
      }
    }
  }

  // 4. Phonetic & raw Levenshtein fuzzy match (catches mispronunciations and short 3-char Tamil stems with cues)
  const minFuzzyLen = allowShortFuzzy ? 3 : 4
  let best: { bookId: number; score: number; source: 'en' | 'ta' | 'tanglish' } | null = null
  for (const form of candidateForms) {
    if (form.length < minFuzzyLen || /\d/.test(form.slice(1))) continue
    const isTa = isTamilText(form)
    const phono = isTa ? tamilPhoneticSkeleton(form) : latinPhoneticSkeleton(form)
    const kLead = /^\d/.exec(form)?.[0] ?? ''
    for (const a of BOOK_ALIASES) {
      if (a.key.length < minFuzzyLen) continue
      if (isTa !== isTamilText(a.key)) continue
      const aLead = /^\d/.exec(a.key)?.[0] ?? ''
      if (kLead !== aLead) continue

      const rawMax = Math.max(a.key.length, form.length)
      const rawSim = Math.abs(a.key.length - form.length) <= 3
        ? 1 - levenshtein(form, a.key) / rawMax
        : 0

      let phonoSim = 0
      if (phono.length >= 3 && a.phonoKey.length >= 3 && Math.abs(a.phonoKey.length - phono.length) <= 3) {
        const pMax = Math.max(a.phonoKey.length, phono.length)
        phonoSim = 1 - levenshtein(phono, a.phonoKey) / pMax
      }

      const sim = Math.max(rawSim, phonoSim)
      const maxLen = Math.max(rawMax, a.phonoKey.length, phono.length)
      const threshold = isTa ? (maxLen <= 5 ? 0.67 : 0.62) : (maxLen <= 5 ? 0.72 : 0.65)
      if (sim >= threshold) {
        const weighted = sim * (phonoSim >= rawSim ? 0.93 : 0.94)
        if (!best || weighted > best.score) {
          best = { bookId: a.bookId, score: weighted, source: a.source }
        }
      }
    }
  }
  return best
}

function resolveBookOrdinal(tok: string): number | null {
  if (['1','1st','first','one','i','முதலாம்','முதல்','முதலாவது','ஒன்றாம்','ஒண்ணாம்','ஒன்னாம்','ஃபர்ஸ்ட்','பஸ்ட்','பஸ்டு','mudhal','onram'].includes(tok)) return 1
  if (['2','2nd','second','two','ii','இரண்டாம்','இரண்டாவது','ரெண்டாம்','செகண்ட்','செகண்டு','irandam','rendam'].includes(tok)) return 2
  if (['3','3rd','third','three','iii','மூன்றாம்','மூன்றாவது','மூணாம்','தேர்ட்','தேர்டு','moondram','moonam'].includes(tok)) return 3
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
      const hasCueInUtterance = tokens.some((tk) => {
        const c = cleanTok(tk)
        return CHAPTER_CUES.has(c) || VERSE_CUES.has(c) || tk === ':'
      })
      const bookHit = matchBook(candidateStr, options?.customAliases, hasCueInUtterance)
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

export function extractBookCandidate(
  input: string,
  customAliases?: Record<string, number>
): { bookId: number; score: number; matchedText: string; source: 'en' | 'ta' | 'tanglish' } | null {
  const raw = input.trim()
  if (!raw) return null
  const normalized = normalizeText(raw)
  const rawTokens = normalized.split(' ').filter((t) => t && t !== ':sep:')
  const tokens = rawTokens.filter((t) => !FILLER_CUES.has(t) && !CHAPTER_CUES.has(t) && !VERSE_CUES.has(t) && !RANGE_CUES.has(t) && t !== '-')
  let best: { bookId: number; score: number; matchedText: string; source: 'en' | 'ta' | 'tanglish' } | null = null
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
 * Fuses a valid scripture reference when one engine captured the book name cleanly
 * (e.g. Indic-Transcribe-Core got "கொரிந்தியர்") and another captured the digits
 * (e.g. Whisper got "two chapter thirteen verse four").
 */
export function fuseCrossEngineCandidates(
  candidates: Array<{ text: string; confidence?: number; engine: string }>,
  customAliases?: Record<string, number>
): (ParsedReference & { engine: string }) | null {
  if (candidates.length < 2) return null
  let bestBook: { bookId: number; score: number; matchedText: string; source: 'en' | 'ta' | 'tanglish'; conf: number } | null = null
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
 * Arbitrates parallel transcripts (e.g. Indic-Transcribe-Core + Tamil-ASR-Qwen3 + Whisper-Large-v3-Turbo)
 * and picks the highest-confidence valid scripture reference (falling back to cross-engine slot fusion).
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
