import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { BibleMeta } from '@shared/types'

function makeUniqueBibleId(baseName: string, filePath: string): string {
  const prefix = baseName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7) || 'IMPORT'
  const hash = crypto.createHash('sha1').update(path.resolve(filePath).toLowerCase()).digest('hex').slice(0, 3).toUpperCase()
  return `${prefix}${hash}`
}

export interface NormalizedBibleBook {
  id: number
  name: string
  abbrev: string
  chapters: string[][]
}

export interface NormalizedBible {
  meta: BibleMeta
  books: NormalizedBibleBook[]
}

function stripTags(s: string): string {
  // Preserve <red>...</red> markers for Words of Christ; strip other XML tags
  return s
    .replace(/<hi[^>]*type="red"[^>]*>(.*?)<\/hi>/gis, '<red>$1</red>')
    .replace(/<J>(.*?)<\/J>/gis, '<red>$1</red>')
    .replace(/<(?!\/?red\b)[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function importBibleFromFile(filePath: string): NormalizedBible {
  const ext = path.extname(filePath).toLowerCase()
  const baseName = path.basename(filePath, ext)
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')

  if (ext === '.json') {
    const data = JSON.parse(raw)
    if (data.meta && Array.isArray(data.books)) {
      return data as NormalizedBible
    }
    // thiagobodruk / standard array format
    const arr = Array.isArray(data) ? data : data.Book || data.books || []
    const books: NormalizedBibleBook[] = arr.map((b: Record<string, unknown>, i: number) => ({
      id: Number(b.id || i + 1),
      name: String(b.name || `Book ${i + 1}`),
      abbrev: String(b.abbrev || ''),
      chapters: ((b.chapters || b.Chapter || []) as unknown[]).map((ch) => {
        if (Array.isArray(ch)) return ch.map((v) => stripTags(String(typeof v === 'string' ? v : (v as Record<string, unknown>)?.text ?? '')))
        const rec = ch as Record<string, unknown>
        const vs = (rec.Verse || rec.verses || []) as unknown[]
        return vs.map((v) => stripTags(String(typeof v === 'string' ? v : (v as Record<string, unknown>)?.Verse ?? '')))
      })
    }))
    return {
      meta: {
        id: makeUniqueBibleId(baseName, filePath),
        shortName: baseName.slice(0, 6).toUpperCase(),
        fullName: baseName,
        description: `Imported from ${path.basename(filePath)}`,
        translator: '',
        url: '',
        copyright: 'User Imported',
        language: /[\u0B80-\u0BFF]/.test(JSON.stringify(books[0]?.chapters?.[0]?.[0] ?? '')) ? 'Tamil' : 'English',
        source: filePath,
        lastUpdate: new Date().toISOString().slice(0, 10),
        hasOT: books.length >= 39,
        hasNT: books.length >= 66,
        hasApocrypha: books.length > 66,
        hasWordsOfChrist: false,
        protected: false,
        verseMapping: 'KJV',
        filePath
      },
      books
    }
  }

  if (ext === '.xml' || ext === '.osis' || ext === '.xmm') {
    // Parse Zefania XML (<BIBLEBOOK bnumber="1" or '1'><CHAPTER cnumber="1"><VERS vnumber="1">text</VERS>...)
    const books: NormalizedBibleBook[] = []
    const bookRegex = /<BIBLEBOOK[^>]*bnumber=["'](\d+)["'][^>]*?(?:bname=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/BIBLEBOOK>/gi
    let bm: RegExpExecArray | null
    while ((bm = bookRegex.exec(raw)) !== null) {
      const bookId = Number(bm[1])
      const bname = bm[2] || `Book ${bookId}`
      const chBody = bm[3]
      const chapters: string[][] = []
      const chRegex = /<CHAPTER[^>]*cnumber=["'](\d+)["'][^>]*>([\s\S]*?)<\/CHAPTER>/gi
      let cm: RegExpExecArray | null
      while ((cm = chRegex.exec(chBody)) !== null) {
        const chIdx = Number(cm[1]) - 1
        const vs: string[] = []
        const vRegex = /<VERS[^>]*vnumber=["'](\d+)["'][^>]*>([\s\S]*?)<\/VERS>/gi
        let vm: RegExpExecArray | null
        while ((vm = vRegex.exec(cm[2])) !== null) {
          vs[Number(vm[1]) - 1] = stripTags(vm[2])
        }
        chapters[chIdx] = Array.from({ length: vs.length }, (_, k) => vs[k] ?? '')
      }
      books.push({ id: bookId, name: bname, abbrev: '', chapters: Array.from({ length: chapters.length }, (_, k) => chapters[k] ?? []) })
    }
    if (!books.length) {
      throw new Error(`Unsupported XML Bible format in ${path.basename(filePath)} (expected Zefania XML <BIBLEBOOK>)`)
    }
    return {
      meta: {
        id: makeUniqueBibleId(baseName, filePath),
        shortName: baseName.slice(0, 6).toUpperCase(),
        fullName: baseName,
        description: `Imported XML Bible from ${path.basename(filePath)}`,
        translator: '',
        url: '',
        copyright: 'User Imported',
        language: /[\u0B80-\u0BFF]/.test(raw.slice(0, 4000)) ? 'Tamil' : 'English',
        source: filePath,
        lastUpdate: new Date().toISOString().slice(0, 10),
        hasOT: books.some((b) => b.id <= 39),
        hasNT: books.some((b) => b.id >= 40),
        hasApocrypha: books.some((b) => b.id > 66),
        hasWordsOfChrist: /<red>|type="red"|<J>/i.test(raw),
        protected: false,
        verseMapping: 'KJV',
        filePath
      },
      books
    }
  }

  throw new Error(`Unsupported Bible file extension "${ext}". Supported: .json, .xml (Zefania), .bib (Jet/Access).`)
}
