import fs from 'node:fs'
import path from 'node:path'
import MDBReader from 'mdb-reader'
import { detectBibleLanguage, type NormalizedBible, type NormalizedBibleBook } from './bibleFormats'
import type { VerseDbEntry } from '@shared/types'

/**
 * Clean-room importer for user-supplied legacy Microsoft Jet (Access) .bib and .vdb files
 * (the format used by BibleShow 5). Uses pure-JS `mdb-reader` — no ACE/OLEDB driver required.
 */
export function importLegacyBib(filePath: string): NormalizedBible {
  const buf = fs.readFileSync(filePath)
  const reader = new MDBReader(buf)
  const tables = reader.getTableNames()
  const baseName = path.basename(filePath, path.extname(filePath))

  // Inspect known/common BibleShow / Access verse table patterns dynamically
  const verseTableName =
    tables.find((t) => /bible|verse|text|scripture|content/i.test(t)) ??
    tables.find((t) => !/^MSys/i.test(t))

  if (!verseTableName) {
    throw new Error(`No readable verse table found in ${path.basename(filePath)}. Tables: ${tables.join(', ')}`)
  }

  const table = reader.getTable(verseTableName)
  const rows = table.getData() as Array<Record<string, unknown>>
  if (!rows.length) {
    throw new Error(`Table "${verseTableName}" is empty.`)
  }

  const cols = Object.keys(rows[0])
  const pickCol = (patterns: RegExp[]) => cols.find((c) => patterns.some((p) => p.test(c)))
  const bookCol = pickCol([/^book$/i, /book.?id|bk|carte/i])
  const chapCol = pickCol([/^chap/i, /^ch$/i, /capitol/i])
  const verCol = pickCol([/^vers/i, /^vs$/i, /^v$/i, /verset/i])
  const txtCol = pickCol([/^text$/i, /scripture|content|body|txt/i])

  if (!bookCol || !chapCol || !verCol || !txtCol) {
    throw new Error(
      `Could not map columns in "${verseTableName}" (found: ${cols.join(', ')}). ` +
      `Note: password/workgroup-protected Jet DBs (.mdw) require exporting unencrypted first.`
    )
  }

  const bookMap = new Map<number, string[][]>()
  for (const row of rows) {
    const b = Number(row[bookCol])
    const c = Number(row[chapCol])
    const v = Number(row[verCol])
    const txt = String(row[txtCol] ?? '').trim()
    if (!Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(v) || b < 1 || c < 1 || v < 1) continue
    let chaps = bookMap.get(b)
    if (!chaps) {
      chaps = []
      bookMap.set(b, chaps)
    }
    if (!chaps[c - 1]) chaps[c - 1] = []
    chaps[c - 1][v - 1] = txt
  }

  const books: NormalizedBibleBook[] = [...bookMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([id, chapters]) => ({
      id,
      name: `Book ${id}`,
      abbrev: '',
      chapters: chapters.map((ch) => (ch || []).map((t) => t ?? ''))
    }))

  return {
    meta: {
      id: baseName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'BIB',
      shortName: baseName.slice(0, 6).toUpperCase(),
      fullName: baseName,
      description: `Imported legacy .bib from ${path.basename(filePath)}`,
      translator: '',
      url: '',
      copyright: 'User Imported',
      language: detectBibleLanguage(String(rows[0]?.[txtCol] ?? '') + String(rows[1]?.[txtCol] ?? '')),
      source: filePath,
      lastUpdate: new Date().toISOString().slice(0, 10),
      hasOT: books.some((b) => b.id <= 39),
      hasNT: books.some((b) => b.id >= 40),
      hasApocrypha: books.some((b) => b.id > 66),
      hasWordsOfChrist: false,
      protected: false,
      verseMapping: 'KJV',
      filePath
    },
    books
  }
}

export function importLegacyVdb(filePath: string): VerseDbEntry[] {
  const buf = fs.readFileSync(filePath)
  const reader = new MDBReader(buf)
  const dbName = path.basename(filePath, path.extname(filePath))
  const tables = reader.getTableNames().filter((t) => !/^MSys/i.test(t))
  const entries: VerseDbEntry[] = []
  let seq = 1

  for (const tName of tables) {
    const rows = reader.getTable(tName).getData() as Array<Record<string, unknown>>
    for (const r of rows) {
      const topic = String(r.Topic ?? r.Category ?? r.Subject ?? r.Name ?? tName)
      const b = Number(r.Book ?? r.BookID ?? 0)
      const c = Number(r.Chapter ?? r.Chap ?? 0)
      const v = Number(r.Verse ?? r.StartVerse ?? 0)
      const ev = Number(r.EndVerse ?? 0)
      if (b > 0 && c > 0 && v > 0) {
        entries.push({
          id: seq++,
          databaseName: dbName,
          topic,
          ref: { book: b, chapter: c, verse: v, ...(ev > v ? { endVerse: ev } : {}) }
        })
      }
    }
  }
  return entries
}
