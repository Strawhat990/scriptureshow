/**
 * Pure Tamil & Tanglish/English phonetic normalization helpers for mispronunciation-tolerant
 * scripture reference parsing and fuzzy quote fallback (0% GPU, < 0.1 ms).
 */

const TAMIL_RX = /[\u0B80-\u0BFF]/

export function hasTamilScript(input: string): boolean {
  return TAMIL_RX.test(input)
}

/**
 * Collapses common spoken/ASR Tamil consonant, grantha, vowel-length, and pulli confusions
 * so mispronounced or slightly garbled Tamil book names and verse quotes still match cleanly.
 * Examples:
 *   "மத்தேஉ" vs "மத்தேயு", "பிலிபியர்" vs "பிலிப்பியர்", "கொலோசியர்" vs "கொலோசெயர்",
 *   "எபிரியர்" vs "எபிரெயர்", "தெசலோனியர்" vs "தெசலோனிக்கேயர்", "யோவன்" vs "யோவான்"
 */
export function tamilPhoneticSkeleton(input: string): string {
  if (!input) return ''
  let s = input
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase()
    .replace(/[\s.,;:!?()[\]{}"'`’\-–—]+/g, '')

  // Grantha & conjunct normalization
  s = s.replace(/க்ஷ/g, 'ச')
  s = s.replace(/ஶ்ரீ|ஸ்ரீ/g, 'சிரி')

  // Fold commonly confused Tamil consonants
  s = s
    .replace(/ற/g, 'ர')
    .replace(/[ளழ]/g, 'ல')
    .replace(/[ணன]/g, 'ந')
    .replace(/[ஜஶஷஸ]/g, 'ச')
    .replace(/ஹ/g, 'க')
    .replace(/ஃ/g, '')

  // Fold vowel lengths & diphthongs for spoken/ASR tolerance
  s = s
    .replace(/ஆ/g, 'அ')
    .replace(/ஈ/g, 'இ')
    .replace(/ஊ/g, 'உ')
    .replace(/ஏ/g, 'எ')
    .replace(/ஓ/g, 'ஒ')
    .replace(/ஐ/g, 'அய')
    .replace(/ஔ/g, 'அவ')
    // Vowel signs (combining marks)
    .replace(/ா/g, '')
    .replace(/ீ/g, 'ி')
    .replace(/ூ/g, 'ு')
    .replace(/ே/g, 'ெ')
    .replace(/ோ/g, 'ொ')
    .replace(/ை/g, 'ய')
    .replace(/ௌ/g, 'வ')
    // Remove pulli (virama) so missing/extra gemination matches identically
    .replace(/்/g, '')

  // Collapse consecutive identical characters (handles "ப்ப" vs "ப", "த்த" vs "த", "ன்ன" vs "ந")
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (i === 0 || s[i] !== s[i - 1]) out += s[i]
  }
  return out
}

const TAMIL_CASE_SUFFIXES = [
  'த்திலே', 'த்தில்', 'த்தில', 'த்தினுடைய', 'த்தின்',
  'விலே', 'வில்', 'வில', 'வுடைய', 'வுக்கு', 'வோடு',
  'இலே', 'இல்', 'இல', 'உடைய', 'உக்கு', 'க்கு', 'ஓடு',
  'ஆல்', 'உம்', 'கள்', 'களை', 'களில்', 'ிலே', 'ில', 'ில்',
  'ை', 'ே', 'ா', 'ல்', 'ல'
]

/**
 * Generates candidate stem forms by stripping common spoken Tamil case/locative/plural suffixes.
 * Example: "சங்கீதத்திலே" -> ["சங்கீதத்திலே", "சங்கீதம்"], "மத்தேயுவில்" -> ["மத்தேயுவில்", "மத்தேயு"]
 */
export function stripTamilCaseSuffix(word: string): string[] {
  const clean = word.normalize('NFC').trim()
  const out = new Set<string>([clean])
  if (!hasTamilScript(clean) || clean.length < 4) return [clean]

  for (const suf of TAMIL_CASE_SUFFIXES) {
    if (clean.endsWith(suf) && clean.length - suf.length >= 2) {
      const stem = clean.slice(0, -suf.length)
      out.add(stem)
      // Restore common Tamil -ம் sandhi ("சங்கீதத்தில்" -> "சங்கீத" -> "சங்கீதம்")
      if (suf.startsWith('த்த') && !stem.endsWith('ம்')) {
        out.add(`${stem}ம்`)
      }
      // Remove trailing glide consonant (மத்தேயுவில் -> மத்தேயு / யோவானில் -> யோவான்)
      if (stem.endsWith('வ') || stem.endsWith('ய')) {
        const trimmed = stem.slice(0, -1)
        if (trimmed.length >= 2) out.add(trimmed)
      }
      if ((suf === 'ில்' || suf === 'ிலே' || suf === 'ில' || suf === 'ை' || suf === 'ே') && !stem.endsWith('்')) {
        out.add(`${stem}்`)
      }
    }
  }
  return [...out]
}

/**
 * Lightweight church-oriented Latin/Tanglish/English phonetic key.
 * Example: "phillipians" -> "filipian", "revalation" -> "revlation", "matthre" -> "matre"
 */
export function latinPhoneticSkeleton(input: string): string {
  if (!input) return ''
  let s = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

  // Preserve leading book ordinal digit ("1", "2", "3")
  const leadDigit = /^\d/.exec(s)?.[0] ?? ''
  if (leadDigit) s = s.slice(1)

  s = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/kh/g, 'k')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/zh/g, 'l')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/wh/g, 'w')
    .replace(/qu/g, 'kw')
    .replace(/ee/g, 'i')
    .replace(/ea/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ou/g, 'u')
    .replace(/y/g, 'i')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/c([eiy])/g, 's$1')
    .replace(/c/g, 'k')

  // Collapse repeated letters
  let dedup = ''
  for (let i = 0; i < s.length; i++) {
    if (i === 0 || s[i] !== s[i - 1]) dedup += s[i]
  }
  // Drop trailing plural 's' for longer names ("psalms" -> "psalm", "romans" -> "roman")
  if (dedup.length >= 5 && dedup.endsWith('s')) {
    dedup = dedup.slice(0, -1)
  }
  return leadDigit + dedup
}

export const TAMIL_QUOTE_STOPWORDS = new Set([
  'மற்றும்', 'அவர்', 'அவர்கள்', 'அதை', 'அது', 'இது', 'இந்த', 'அந்த', 'என்று', 'என்ற',
  'ஒரு', 'என்', 'உன்', 'நம்', 'நான்', 'நீ', 'நீங்கள்', 'நாம்', 'அப்பொழுது', 'ஆனால்',
  'ஆகையால்', 'பின்பு', 'எல்லாம்', 'எல்லா', 'இருந்து', 'உள்ள', 'இல்லை', 'என்ன', 'ஆக'
])

export const ENGLISH_QUOTE_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'his', 'her', 'they', 'them', 'this', 'from',
  'but', 'not', 'are', 'was', 'were', 'have', 'has', 'had', 'will', 'shall', 'unto',
  'you', 'your', 'our', 'who', 'whom', 'which', 'into', 'upon', 'there', 'then'
])
