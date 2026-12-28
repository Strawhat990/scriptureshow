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

/**
 * Detects Tamil / Hindi (Devanagari) / English from sample scripture text.
 */
export function detectBibleLanguage(sample: string): string {
  const s = sample || ''
  if (/[\u0B80-\u0BFF]/.test(s)) return 'Tamil'
  if (/[\u0900-\u097F]/.test(s)) return 'Hindi'
  return 'English'
}

// Canonical OSIS / USFX 3-4 letter book codes -> 1..66
const BOOK_CODE_TO_ID: Record<string, number> = {
  gen: 1, exod: 2, exo: 2, lev: 3, num: 4, deut: 5, deu: 5, josh: 6, jos: 6, judg: 7, jdg: 7, ruth: 8, rut: 8,
  '1sam': 9, '1sa': 9, '2sam': 10, '2sa': 10, '1kgs': 11, '1ki': 11, '2kgs': 12, '2ki': 12,
  '1chr': 13, '1ch': 13, '2chr': 14, '2ch': 14, ezra: 15, ezr: 15, neh: 16, esth: 17, est: 17,
  job: 18, ps: 19, psa: 19, prov: 20, pro: 20, eccl: 21, ecc: 21, song: 22, sng: 22, sos: 22,
  isa: 23, jer: 24, lam: 25, ezek: 26, ezk: 26, dan: 27, hos: 28, joel: 29, jol: 29, amos: 30, amo: 30,
  obad: 31, oba: 31, jonah: 32, jon: 32, mic: 33, nah: 34, nam: 34, hab: 35, zeph: 36, zep: 36,
  hag: 37, zech: 38, zec: 38, mal: 39,
  matt: 40, mat: 40, mark: 41, mrk: 41, luke: 42, luk: 42, john: 43, jhn: 43, acts: 44, act: 44,
  rom: 45, '1cor': 46, '1co': 46, '2cor': 47, '2co': 47, gal: 48, eph: 49, phil: 50, php: 50,
  col: 51, '1thess': 52, '1th': 52, '2thess': 53, '2th': 53, '1tim': 54, '1ti': 54, '2tim': 55, '2ti': 55,
  titus: 56, tit: 56, phlm: 57, phm: 57, heb: 58, jas: 59, jam: 59, '1pet': 60, '1pe': 60,
  '2pet': 61, '2pe': 61, '1john': 62, '1jn': 62, '2john': 63, '2jn': 63, '3john': 64, '3jn': 64,
  jude: 65, jud: 65, rev: 66
}

function stripTags(s: string): string {
  // Preserve <red>...</red> markers for Words of Christ; strip notes/other XML tags
  return s
    .replace(/<note[\s\S]*?<\/note>/gi, '')
    .replace(/<f[\s\S]*?<\/f>/gi, '')
    .replace(/<x[\s\S]*?<\/x>/gi, '')
    .replace(/<hi[^>]*type=["']red["'][^>]*>([\s\S]*?)<\/hi>/gi, '<red>$1</red>')
    .replace(/<q[^>]*who=["']Jesus["'][^>]*>([\s\S]*?)<\/q>/gi, '<red>$1</red>')
    .replace(/<J>([\s\S]*?)<\/J>/gi, '<red>$1</red>')
    .replace(/<(?!\/?red\b)[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function parseZefaniaXml(raw: string): NormalizedBibleBook[] {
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
    books.push({
      id: bookId,
      name: bname,
      abbrev: '',
      chapters: Array.from({ length: chapters.length }, (_, k) => chapters[k] ?? [])
    })
  }
  return books
}

function parseOsisXml(raw: string): NormalizedBibleBook[] {
  const bookMap = new Map<number, { name: string; chapters: string[][] }>()
  const assign = (osisId: string, body: string) => {
    const parts = osisId.trim().split('.')
    if (parts.length < 3) return
    const id = BOOK_CODE_TO_ID[parts[0].toLowerCase()]
    const c = Number(parts[1])
    const v = Number(parts[2])
    if (!id || !Number.isFinite(c) || !Number.isFinite(v) || c < 1 || v < 1) return
    const txt = stripTags(body)
    let entry = bookMap.get(id)
    if (!entry) {
      entry = { name: parts[0], chapters: [] }
      bookMap.set(id, entry)
    }
    if (!entry.chapters[c - 1]) entry.chapters[c - 1] = []
    entry.chapters[c - 1][v - 1] = txt
  }

  // Form 1: wrapped <verse osisID="Gen.1.1">text</verse>
  const wrappedRx = /<verse[^>]*osisID=["']([^"']+)["'][^>]*>([\s\S]*?)<\/verse>/gi
  let wm: RegExpExecArray | null
  while ((wm = wrappedRx.exec(raw)) !== null) {
    assign(wm[1], wm[2])
  }

  // Form 2: milestone <verse sID="Gen.1.1" osisID="Gen.1.1"/>text<verse eID="Gen.1.1"/>
  const mileRx = /<verse[^>]*sID=["']([^"']+)["'][^>]*\/>([\s\S]*?)<verse[^>]*eID=["']\1["'][^>]*\/>/gi
  let mm: RegExpExecArray | null
  while ((mm = mileRx.exec(raw)) !== null) {
    assign(mm[1], mm[2])
  }

  return [...bookMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([id, data]) => ({
      id,
      name: data.name,
      abbrev: data.name,
      chapters: Array.from({ length: data.chapters.length }, (_, ci) => {
        const ch = data.chapters[ci] || []
        return Array.from({ length: ch.length }, (_, vi) => ch[vi] ?? '')
      })
    }))
}

function parseUsfxXml(raw: string): NormalizedBibleBook[] {
  const books: NormalizedBibleBook[] = []
  const bookRx = /<book[^>]*id=["']([A-Za-z0-9]+)["'][^>]*>([\s\S]*?)<\/book>/gi
  let bm: RegExpExecArray | null
  while ((bm = bookRx.exec(raw)) !== null) {
    const code = bm[1].toLowerCase()
    const id = BOOK_CODE_TO_ID[code]
    if (!id) continue
    const body = bm[2]
    const chapters: string[][] = []
    let curC = 0
    let curV = 0
    const tokenRx = /<c\s+id=["'](\d+)["'][^>]*\/?>|<v\s+id=["'](\d+)["'][^>]*\/?>|<ve\s*\/?>|([^<]+|<[^>]+>)/gi
    let tm: RegExpExecArray | null
    while ((tm = tokenRx.exec(body)) !== null) {
      if (tm[1]) {
        curC = Number(tm[1])
        curV = 0
        if (curC >= 1 && !chapters[curC - 1]) chapters[curC - 1] = []
      } else if (tm[2]) {
        curV = Number(tm[2])
        if (curC >= 1 && curV >= 1 && chapters[curC - 1][curV - 1] === undefined) {
          chapters[curC - 1][curV - 1] = ''
        }
      } else if (tm[0].toLowerCase().startsWith('<ve')) {
        curV = 0
      } else if (curC >= 1 && curV >= 1 && tm[3]) {
        chapters[curC - 1][curV - 1] = (chapters[curC - 1][curV - 1] || '') + tm[3]
      }
    }
    books.push({
      id,
      name: bm[1],
      abbrev: bm[1],
      chapters: Array.from({ length: chapters.length }, (_, ci) => {
        const ch = chapters[ci] || []
        return Array.from({ length: ch.length }, (_, vi) => stripTags(ch[vi] || ''))
      })
    })
  }
  return books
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
    const sample = JSON.stringify(books.slice(0, 2).map((b) => b.chapters?.[0]?.slice(0, 3)))
    return {
      meta: {
        id: makeUniqueBibleId(baseName, filePath),
        shortName: baseName.slice(0, 6).toUpperCase(),
        fullName: baseName,
        description: `Imported from ${path.basename(filePath)}`,
        translator: '',
        url: '',
        copyright: 'User Imported',
        language: detectBibleLanguage(sample),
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

  if (ext === '.xml' || ext === '.osis' || ext === '.xmm' || ext === '.usfx') {
    let books: NormalizedBibleBook[] = []
    let fmtLabel = 'XML'
    if (/<BIBLEBOOK\b/i.test(raw)) {
      books = parseZefaniaXml(raw)
      fmtLabel = 'Zefania XML'
    } else if (/<osis\b|<verse[^>]+osisID=/i.test(raw)) {
      books = parseOsisXml(raw)
      fmtLabel = 'OSIS XML'
    } else if (/<usfx\b|<book\s+id=["'][A-Z0-9]+["']/i.test(raw)) {
      books = parseUsfxXml(raw)
      fmtLabel = 'USFX XML'
    }
    if (!books.length) {
      throw new Error(
        `Unsupported XML Bible format in ${path.basename(filePath)} (supported: Zefania <BIBLEBOOK>, OSIS <verse osisID/sID>, USFX <book id="GEN">).`
      )
    }
    const sample = books.slice(0, 2).map((b) => b.chapters?.[0]?.slice(0, 3).join(' ')).join(' ')
    return {
      meta: {
        id: makeUniqueBibleId(baseName, filePath),
        shortName: baseName.slice(0, 6).toUpperCase(),
        fullName: baseName,
        description: `Imported ${fmtLabel} Bible from ${path.basename(filePath)}`,
        translator: '',
        url: '',
        copyright: 'User Imported',
        language: detectBibleLanguage(sample),
        source: filePath,
        lastUpdate: new Date().toISOString().slice(0, 10),
        hasOT: books.some((b) => b.id <= 39),
        hasNT: books.some((b) => b.id >= 40),
        hasApocrypha: books.some((b) => b.id > 66),
        hasWordsOfChrist: /<red>|type=["']red["']|who=["']Jesus["']|<J>/i.test(raw),
        protected: false,
        verseMapping: 'KJV',
        filePath
      },
      books
    }
  }

  throw new Error(`Unsupported Bible file extension "${ext}". Supported: .json, .xml/.osis/.usfx, .bib (Jet/Access).`)
}
