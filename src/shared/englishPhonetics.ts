/**
 * Pure English phonetic normalization helpers for mispronunciation-tolerant
 * scripture reference parsing and fuzzy quote fallback (0% GPU, < 0.1 ms).
 */

/**
 * Lightweight church-oriented Latin/English phonetic key.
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

export const ENGLISH_QUOTE_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'his', 'her', 'they', 'them', 'this', 'from',
  'but', 'not', 'are', 'was', 'were', 'have', 'has', 'had', 'will', 'shall', 'unto',
  'you', 'your', 'our', 'who', 'whom', 'which', 'into', 'upon', 'there', 'then'
])
