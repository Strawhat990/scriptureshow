import type { AspectConfig, VerseRef } from './types'
import { getBookDisplayName } from './books'

/**
 * Splits a long scripture string cleanly at sentence/word boundaries into parts
 * each <= maxLen characters (preserving hyphenation rules when endHyphen=true).
 */
export function splitScriptureParts(text: string, maxLen: number, avoidEndHyphen = false): string[] {
  const clean = text.trim()
  if (!clean || maxLen <= 0 || clean.length <= maxLen) return [clean]

  const parts: string[] = []
  let remaining = clean
  while (remaining.length > maxLen) {
    let sliceEnd = maxLen
    // Prefer sentence terminator inside [maxLen*0.45 .. maxLen]
    const minBreak = Math.floor(maxLen * 0.45)
    const windowStr = remaining.slice(0, maxLen)
    const sentenceMatches = [...windowStr.matchAll(/[.!?;:।]\s+/g)]
    const lastSent = sentenceMatches.length ? sentenceMatches[sentenceMatches.length - 1] : null
    if (lastSent && lastSent.index !== undefined && lastSent.index + 1 >= minBreak) {
      sliceEnd = lastSent.index + 1
    } else {
      // Otherwise prefer comma / semicolon / space
      const lastComma = Math.max(windowStr.lastIndexOf(', '), windowStr.lastIndexOf('; '))
      const lastSpace = windowStr.lastIndexOf(' ')
      if (lastComma >= minBreak) {
        sliceEnd = lastComma + 1
      } else if (lastSpace >= minBreak) {
        sliceEnd = lastSpace
      } else if (avoidEndHyphen) {
        const nextSpace = remaining.indexOf(' ', maxLen)
        if (nextSpace !== -1 && nextSpace < maxLen + 20) sliceEnd = nextSpace
      }
    }
    const chunk = remaining.slice(0, sliceEnd).trim()
    if (chunk) parts.push(chunk)
    remaining = remaining.slice(sliceEnd).trim()
  }
  if (remaining) parts.push(remaining)
  return parts
}

/**
 * Renders BibleShow Text Form template tokens:
 * Ⓑ Book, Ⓒ Chapter, Ⓥ Verse, Ⓢ Scripture, Ⓣ Translation acronym, ⏎ Newline.
 */
export function applyTextForm(
  template: string,
  ref: VerseRef,
  scripture: string,
  versionAcronym: string,
  language = 'en',
  overrideBookName?: string
): string {
  const book = overrideBookName || getBookDisplayName(ref.book, language)
  const verseStr = ref.endVerse && ref.endVerse > ref.verse ? `${ref.verse}-${ref.endVerse}` : `${ref.verse}`
  return template
    .replaceAll('Ⓑ', book)
    .replaceAll('Ⓒ', String(ref.chapter))
    .replaceAll('Ⓥ', verseStr)
    .replaceAll('Ⓢ', scripture)
    .replaceAll('Ⓣ', versionAcronym)
    .replaceAll('⏎', '\n')
}

export function formatReferenceHeader(
  ref: VerseRef,
  versions: Array<{ id: string; shortName: string; language: string }>,
  aspect: AspectConfig
): string {
  if (!versions.length) return ''
  const vStr = ref.endVerse && ref.endVerse > ref.verse ? `${ref.verse}-${ref.endVerse}` : `${ref.verse}`
  if (aspect.refAllBooks && versions.length > 1) {
    const names = [...new Set(versions.map((v) => getBookDisplayName(ref.book, v.language)))]
    const acr = aspect.addAcronym ? ` (${versions.map((v) => v.shortName).join(' / ')})` : ''
    return `${names.join(' • ')} ${ref.chapter}:${vStr}${acr}`
  }
  const primary = versions[0]
  const book = getBookDisplayName(ref.book, primary.language)
  const acr = aspect.addAcronym ? ` (${versions.map((v) => v.shortName).join('/')})` : ''
  return `${book} ${ref.chapter}:${vStr}${acr}`
}

/**
 * Joins multiple verses into a single display line/block using BibleShow's VerseSeparator.
 */
export function joinVersesText(
  verses: Array<{ verse: number; text: string }>,
  separator: string,
  includeNumbers = true
): string {
  const sep = separator === '⏎' ? '\n' : ` ${separator} `
  return verses
    .map((v) => (includeNumbers ? `${v.verse} ${v.text.trim()}` : v.text.trim()))
    .join(sep)
}

/**
 * Splits a verse containing `<red>...</red>` or `‹...›` Words of Christ markers
 * into styled segments.
 */
export interface StyledSegment {
  text: string
  isWoC: boolean
}

export function parseWordsOfChrist(text: string): StyledSegment[] {
  const segs: StyledSegment[] = []
  const regex = /<(?:red|woc|J)>(.*?)<\/(?:red|woc|J)>|‹(.*?)›/gis
  let last = 0
  let m: RegExpExecArray | null
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) segs.push({ text: text.slice(last, m.index), isWoC: false })
    segs.push({ text: m[1] ?? m[2] ?? '', isWoC: true })
    last = m.index + m[0].length
  }
  if (last < text.length) segs.push({ text: text.slice(last), isWoC: false })
  return segs.length ? segs : [{ text, isWoC: false }]
}
