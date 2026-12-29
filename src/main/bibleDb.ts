import fs from 'node:fs'
import path from 'node:path'
import initSqlJs, { type Database } from 'sql.js'
import MiniSearch from 'minisearch'
import { app } from 'electron'
import type { BibleMeta, SearchOptions, SearchRange, SearchResponse, SearchResult, VerseDbEntry, VerseRecord } from '@shared/types'
import { BIBLE_BOOKS } from '@shared/books'
import { ENGLISH_QUOTE_STOPWORDS, hasTamilScript, TAMIL_QUOTE_STOPWORDS, tamilPhoneticSkeleton } from '@shared/tamilPhonetics'
import { importBibleFromFile, type NormalizedBible } from './importers/bibleFormats'
import { importLegacyBib, importLegacyVdb } from './importers/legacyJet'

interface IndexedVerse {
  id: string // `${version}|${book}|${chapter}|${verse}`
  version: string
  book: number
  chapter: number
  verse: number
  text: string
  norm: string
}

function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
}

function matchesRange(book: number, chapter: number, range: SearchRange, curBook?: number, curChap?: number): boolean {
  const bInfo = BIBLE_BOOKS[book - 1]
  switch (range) {
    case 'ALL': return true
    case 'OT': return book <= 39
    case 'NT': return book >= 40
    case 'LAW': return bInfo?.category === 'law'
    case 'HISTORY': return bInfo?.category === 'history'
    case 'WISDOM': return bInfo?.category === 'wisdom'
    case 'PROPHET1': return bInfo?.category === 'prophet1'
    case 'PROPHET2': return bInfo?.category === 'prophet2'
    case 'GOSPELS': return bInfo?.category === 'gospel'
    case 'PAUL': return bInfo?.category === 'paul'
    case 'EPISTLES': return bInfo?.category === 'epistle'
    case 'CURRENT_BOOK': return curBook ? book === curBook : true
    case 'CURRENT_CHAPTER': return curBook && curChap ? book === curBook && chapter === curChap : true
    default: return true
  }
}

const MAX_CHAPTER_CACHE = 120

export class BibleDatabase {
  private db!: Database
  private readonly dbPath: string
  private readonly biblesDir: string
  private readonly searchers = new Map<string, MiniSearch<IndexedVerse>>()
  private readonly metas = new Map<string, BibleMeta>()
  private readonly chapterCache = new Map<string, VerseRecord[]>()

  constructor(biblesDir: string) {
    this.biblesDir = biblesDir
    this.dbPath = path.join(biblesDir, 'library.sqlite')
  }

  async init(): Promise<void> {
    const SQL = await initSqlJs()
    if (fs.existsSync(this.dbPath)) {
      this.db = new SQL.Database(fs.readFileSync(this.dbPath))
    } else {
      this.db = new SQL.Database()
    }
    this.ensureSchema()
    await this.loadStarterBiblesIfMissing()
    this.refreshMetas()
    this.seedDefaultVerseDbs()
  }

  private ensureSchema(): void {
    this.db.run('PRAGMA foreign_keys = ON;')
    this.db.run(`
      CREATE TABLE IF NOT EXISTS bibles (
        id TEXT PRIMARY KEY,
        short_name TEXT NOT NULL,
        full_name TEXT NOT NULL,
        description TEXT,
        translator TEXT,
        url TEXT,
        copyright TEXT,
        language TEXT,
        source TEXT,
        last_update TEXT,
        has_ot INTEGER,
        has_nt INTEGER,
        has_apocrypha INTEGER,
        has_woc INTEGER,
        protected INTEGER,
        verse_mapping TEXT,
        file_path TEXT,
        is_default INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS verses (
        version TEXT NOT NULL,
        book INTEGER NOT NULL,
        chapter INTEGER NOT NULL,
        verse INTEGER NOT NULL,
        text TEXT NOT NULL,
        PRIMARY KEY (version, book, chapter, verse),
        FOREIGN KEY (version) REFERENCES bibles(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_verses_bcv ON verses(version, book, chapter);
      CREATE TABLE IF NOT EXISTS versedb (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        db_name TEXT NOT NULL,
        topic TEXT NOT NULL,
        book INTEGER NOT NULL,
        chapter INTEGER NOT NULL,
        verse INTEGER NOT NULL,
        end_verse INTEGER,
        note TEXT
      );
    `)
    const curVer = this.queryScalar<number>('PRAGMA user_version') ?? 0
    if (curVer < 1) {
      this.db.run('PRAGMA user_version = 1;')
    }
  }

  private getBundledDataDir(): string {
    const candidates = [
      path.join(process.resourcesPath || '', 'data', 'bibles'),
      path.join(app.getAppPath(), 'resources', 'data', 'bibles'),
      path.join(process.cwd(), 'resources', 'data', 'bibles')
    ]
    return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1]
  }

  private async loadStarterBiblesIfMissing(): Promise<void> {
    const existing = this.queryScalar<number>('SELECT COUNT(*) FROM bibles') ?? 0
    const bundledDir = this.getBundledDataDir()
    if (!fs.existsSync(bundledDir)) return

    const files = fs.readdirSync(bundledDir).filter((f) => f.endsWith('.json'))
    for (const file of files) {
      const fullPath = path.join(bundledDir, file)
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as NormalizedBible
        if (!parsed?.meta?.id || !Array.isArray(parsed.books)) continue
        const already = this.queryScalar<number>(`SELECT COUNT(*) FROM bibles WHERE id = ?`, [parsed.meta.id])
        if ((already ?? 0) === 0 || existing === 0) {
          this.upsertBible(parsed, true)
        }
      } catch (err) {
        console.warn('[bibleDb] failed to load starter bible', file, err)
      }
    }
    this.persist()
  }

  private seedDefaultVerseDbs(): void {
    const count = this.queryScalar<number>('SELECT COUNT(*) FROM versedb') ?? 0
    if (count > 0) return
    const seed: Array<[string, string, number, number, number, number?]> = [
      ['Favorites', 'Salvation', 43, 3, 16],
      ['Favorites', 'Salvation', 45, 10, 9, 10],
      ['Favorites', 'Salvation', 49, 2, 8, 9],
      ['Favorites', 'Salvation', 44, 4, 12],
      ['Favorites', 'Faith & Trust', 20, 3, 5, 6],
      ['Favorites', 'Faith & Trust', 58, 11, 1],
      ['Favorites', 'Faith & Trust', 45, 8, 28],
      ['Favorites', 'Comfort & Peace', 19, 23, 1, 6],
      ['Favorites', 'Comfort & Peace', 43, 14, 27],
      ['Favorites', 'Comfort & Peace', 50, 4, 6, 7],
      ['Favorites', 'Strength', 23, 40, 31],
      ['Favorites', 'Strength', 50, 4, 13],
      ['Favorites', 'Beatitudes', 40, 5, 3, 12],
      ['Topical Bible', 'Worship', 43, 4, 23, 24],
      ['Topical Bible', 'Worship', 19, 95, 6],
      ['Topical Bible', 'Worship', 45, 12, 1],
      ['Topical Bible', 'Love', 46, 13, 4, 8],
      ['Topical Bible', 'Love', 62, 4, 7, 8],
      ['Topical Bible', 'Prayer', 40, 6, 9, 13],
      ['Topical Bible', 'Prayer', 52, 5, 16, 18],
      ['Topical Bible', 'Wisdom', 20, 3, 1, 5],
      ['Topical Bible', 'Wisdom', 59, 1, 5],
      ['Topical Bible', 'Grace', 47, 12, 9],
      ['Topical Bible', 'Grace', 56, 2, 11],
      ['All Books', 'Key Verses', 1, 1, 1],
      ['All Books', 'Key Verses', 19, 119, 105],
      ['All Books', 'Key Verses', 40, 5, 11],
      ['All Books', 'Key Verses', 40, 28, 19, 20],
      ['All Books', 'Key Verses', 66, 21, 4]
    ]
    const stmt = this.db.prepare(
      'INSERT INTO versedb (db_name, topic, book, chapter, verse, end_verse) VALUES (?,?,?,?,?,?)'
    )
    this.db.run('BEGIN TRANSACTION')
    for (const [dbn, topic, b, c, v, ev] of seed) {
      stmt.run([dbn, topic, b, c, v, ev ?? null])
    }
    stmt.free()
    this.db.run('COMMIT')
    this.persist()
  }

  public upsertBible(bible: NormalizedBible, isDefault = false): BibleMeta {
    const m = bible.meta
    this.db.run('BEGIN TRANSACTION')
    try {
      this.db.run('DELETE FROM verses WHERE version = ?', [m.id])
      this.db.run(
        `INSERT OR REPLACE INTO bibles (
          id, short_name, full_name, description, translator, url, copyright, language,
          source, last_update, has_ot, has_nt, has_apocrypha, has_woc, protected,
          verse_mapping, file_path, is_default
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          m.id, m.shortName, m.fullName, m.description, m.translator, m.url, m.copyright,
          m.language, m.source, m.lastUpdate, m.hasOT ? 1 : 0, m.hasNT ? 1 : 0,
          m.hasApocrypha ? 1 : 0, m.hasWordsOfChrist ? 1 : 0, m.protected ? 1 : 0,
          m.verseMapping, m.filePath || '', isDefault ? 1 : 0
        ]
      )
      const stmt = this.db.prepare(
        'INSERT OR REPLACE INTO verses (version, book, chapter, verse, text) VALUES (?,?,?,?,?)'
      )
      for (const b of bible.books) {
        for (let ci = 0; ci < b.chapters.length; ci++) {
          const ch = b.chapters[ci] || []
          for (let vi = 0; vi < ch.length; vi++) {
            const txt = String(ch[vi] ?? '').trim()
            if (txt) stmt.run([m.id, b.id, ci + 1, vi + 1, txt])
          }
        }
      }
      stmt.free()
      this.db.run('COMMIT')
    } catch (err) {
      this.db.run('ROLLBACK')
      throw err
    }
    this.searchers.delete(m.id)
    this.chapterCache.clear()
    this.refreshMetas()
    this.persist()
    return m
  }

  public importFile(filePath: string): BibleMeta {
    const ext = path.extname(filePath).toLowerCase()
    const bible = ext === '.bib' ? importLegacyBib(filePath) : importBibleFromFile(filePath)
    return this.upsertBible(bible, false)
  }

  public importVdbFile(filePath: string): number {
    const entries = importLegacyVdb(filePath)
    if (!entries.length) return 0
    const stmt = this.db.prepare(
      'INSERT INTO versedb (db_name, topic, book, chapter, verse, end_verse) VALUES (?,?,?,?,?,?)'
    )
    this.db.run('BEGIN TRANSACTION')
    for (const e of entries) {
      stmt.run([e.databaseName, e.topic, e.ref.book, e.ref.chapter, e.ref.verse, e.ref.endVerse ?? null])
    }
    stmt.free()
    this.db.run('COMMIT')
    this.persist()
    return entries.length
  }

  public removeBible(id: string): void {
    if (this.metas.size <= 1) throw new Error('Last Bible module cannot be removed.')
    this.backupDb()
    this.db.run('DELETE FROM verses WHERE version = ?', [id])
    this.db.run('DELETE FROM bibles WHERE id = ?', [id])
    this.searchers.delete(id)
    this.chapterCache.clear()
    this.refreshMetas()
    this.persist()
  }

  private backupDb(): void {
    try {
      if (fs.existsSync(this.dbPath)) {
        fs.copyFileSync(this.dbPath, `${this.dbPath}.bak`)
      }
    } catch {
      // ignore backup failure (never block explicit removal)
    }
  }

  public renameBible(id: string, fullName: string, shortName: string): void {
    this.db.run('UPDATE bibles SET full_name = ?, short_name = ? WHERE id = ?', [fullName, shortName, id])
    this.refreshMetas()
    this.persist()
  }

  public listBibles(): BibleMeta[] {
    return [...this.metas.values()]
  }

  public getMeta(id: string): BibleMeta | undefined {
    return this.metas.get(id)
  }

  public getChapter(version: string, book: number, chapter: number): VerseRecord[] {
    const key = `${version}|${book}|${chapter}`
    const cached = this.chapterCache.get(key)
    if (cached) {
      // Refresh LRU position
      this.chapterCache.delete(key)
      this.chapterCache.set(key, cached)
      return cached
    }
    const stmt = this.db.prepare(
      'SELECT version, book, chapter, verse, text FROM verses WHERE version = ? AND book = ? AND chapter = ? ORDER BY verse ASC'
    )
    stmt.bind([version, book, chapter])
    const rows: VerseRecord[] = []
    while (stmt.step()) {
      const r = stmt.getAsObject()
      rows.push({
        version: String(r.version),
        book: Number(r.book),
        chapter: Number(r.chapter),
        verse: Number(r.verse),
        text: String(r.text)
      })
    }
    stmt.free()
    if (this.chapterCache.size >= MAX_CHAPTER_CACHE) {
      const oldest = this.chapterCache.keys().next().value
      if (oldest !== undefined) this.chapterCache.delete(oldest)
    }
    this.chapterCache.set(key, rows)
    return rows
  }

  public getChapterCacheSize(): number {
    return this.chapterCache.size
  }

  public getVerses(version: string, book: number, chapter: number, startVerse: number, endVerse?: number): VerseRecord[] {
    const ch = this.getChapter(version, book, chapter)
    const end = endVerse && endVerse >= startVerse ? endVerse : startVerse
    return ch.filter((v) => v.verse >= startVerse && v.verse <= end)
  }

  public listVerseDbs(): string[] {
    const stmt = this.db.prepare('SELECT DISTINCT db_name FROM versedb ORDER BY db_name ASC')
    const out: string[] = []
    while (stmt.step()) out.push(String(stmt.get()[0]))
    stmt.free()
    return out
  }

  public listTopics(dbName: string): string[] {
    const stmt = this.db.prepare('SELECT DISTINCT topic FROM versedb WHERE db_name = ? ORDER BY topic ASC')
    stmt.bind([dbName])
    const out: string[] = []
    while (stmt.step()) out.push(String(stmt.get()[0]))
    stmt.free()
    return out
  }

  public queryVerseDb(dbName: string, topic = ''): VerseDbEntry[] {
    const sql = topic
      ? 'SELECT id, db_name, topic, book, chapter, verse, end_verse, note FROM versedb WHERE db_name = ? AND topic = ? ORDER BY id ASC'
      : 'SELECT id, db_name, topic, book, chapter, verse, end_verse, note FROM versedb WHERE db_name = ? ORDER BY id ASC'
    const stmt = this.db.prepare(sql)
    stmt.bind(topic ? [dbName, topic] : [dbName])
    const out: VerseDbEntry[] = []
    while (stmt.step()) {
      const r = stmt.getAsObject()
      out.push({
        id: Number(r.id),
        databaseName: String(r.db_name),
        topic: String(r.topic),
        ref: {
          book: Number(r.book),
          chapter: Number(r.chapter),
          verse: Number(r.verse),
          ...(r.end_verse ? { endVerse: Number(r.end_verse) } : {})
        },
        note: r.note ? String(r.note) : undefined
      })
    }
    stmt.free()
    return out
  }

  public search(opts: SearchOptions): SearchResponse {
    const q = opts.query.trim()
    if (!q) return { results: [], totalCount: 0, truncated: false }
    const limit = opts.limit ?? 2000

    // Fast path for wildcard or whole-word or accent-sensitive scans directly over version rows
    if (opts.wildcards || opts.wholeWords || opts.accentSensitive) {
      return this.exactScanSearch(opts, limit)
    }

    // Ultra-fast MiniSearch inverted index (prefix + fuzzy!)
    const ms = this.getOrBuildSearcher(opts.version)
    const rawHits = ms.search(stripDiacritics(q), {
      prefix: true,
      fuzzy: 0.15,
      combineWith: 'AND'
    })

    const results: SearchResult[] = []
    let total = 0
    for (const h of rawHits) {
      if (!matchesRange(h.book as number, h.chapter as number, opts.range, opts.currentBook, opts.currentChapter)) continue
      total++
      if (results.length < limit) {
        results.push({
          version: opts.version,
          book: h.book as number,
          chapter: h.chapter as number,
          verse: h.verse as number,
          text: h.text as string,
          matchedTerms: h.terms || q.split(/\s+/)
        })
      }
    }
    return { results, totalCount: total, truncated: total > limit }
  }

  /**
   * Mispronunciation-tolerant quote fallback across active + loaded Tamil/English versions.
   * Uses weighted OR matching + Tamil phonetic token overlap so 1-2 mispronounced words still surface the verse.
   */
  public searchQuoteFallback(query: string, versions: string[], limit = 3): SearchResult[] {
    const raw = query.trim()
    if (!raw) return []
    const isTa = hasTamilScript(raw)
    const tokens = raw
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .map((t) => stripDiacritics(t))
      .filter((t) => t.length >= (isTa ? 2 : 3))
      .filter((t) => !(isTa ? TAMIL_QUOTE_STOPWORDS.has(t) : ENGLISH_QUOTE_STOPWORDS.has(t)))
      .slice(0, 12)
    if (tokens.length < 2) return []

    const queryPhono = isTa
      ? tokens.map((t) => tamilPhoneticSkeleton(t)).filter((s) => s.length >= 2)
      : []

    const uniqueVersions = [...new Set(versions.filter((v) => v && this.metas.has(v)))]
    if (!uniqueVersions.length) return []

    const scored = new Map<string, { score: number; result: SearchResult }>()
    const cleanedQuery = tokens.join(' ')

    for (let vi = 0; vi < uniqueVersions.length; vi++) {
      const ver = uniqueVersions[vi]
      const activeBoost = vi === 0 ? 0.5 : 0
      const ms = this.getOrBuildSearcher(ver)
      const hits = ms.search(cleanedQuery, {
        prefix: true,
        fuzzy: 0.25,
        combineWith: 'OR'
      }).slice(0, 15)

      for (const h of hits) {
        let score = h.score + activeBoost
        if (queryPhono.length > 0) {
          const verseText = String(h.text || '').replace(/<[^>]+>/g, '')
          const versePhono = tamilPhoneticSkeleton(verseText)
          let phonoHits = 0
          for (const qp of queryPhono) {
            if (versePhono.includes(qp)) phonoHits++
          }
          score += phonoHits * 2.5
        }
        const key = `${h.book}:${h.chapter}:${h.verse}`
        const prev = scored.get(key)
        if (!prev || score > prev.score) {
          scored.set(key, {
            score,
            result: {
              version: ver,
              book: h.book as number,
              chapter: h.chapter as number,
              verse: h.verse as number,
              text: String(h.text || ''),
              matchedTerms: h.terms || tokens
            }
          })
        }
      }
    }

    return [...scored.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.result)
  }

  private exactScanSearch(opts: SearchOptions, limit: number): SearchResponse {
    const rawQ = opts.accentSensitive ? opts.query.trim().toLowerCase() : stripDiacritics(opts.query.trim())
    const escaped = rawQ.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    const pattern = opts.wildcards
      ? escaped.replace(/\*/g, '.*').replace(/\?/g, '.').replace(/</g, '(?<![\\p{L}\\p{M}\\p{N}])').replace(/>/g, '(?![\\p{L}\\p{M}\\p{N}])')
      : escaped
    // Unicode-aware word boundaries so Tamil/non-ASCII whole-word search works accurately
    const rx = new RegExp(
      opts.wholeWords ? `(?<![\\p{L}\\p{M}\\p{N}])${pattern}(?![\\p{L}\\p{M}\\p{N}])` : pattern,
      'iu'
    )

    const stmt = this.db.prepare('SELECT book, chapter, verse, text FROM verses WHERE version = ? ORDER BY book, chapter, verse')
    stmt.bind([opts.version])
    const results: SearchResult[] = []
    let total = 0
    while (stmt.step()) {
      const b = Number(stmt.get()[0])
      const c = Number(stmt.get()[1])
      const v = Number(stmt.get()[2])
      if (!matchesRange(b, c, opts.range, opts.currentBook, opts.currentChapter)) continue
      const txt = String(stmt.get()[3])
      // Strip inline <red>...</red> tags before matching so searching "red" doesn't match Words of Christ
      const plain = txt.replace(/<[^>]+>/g, '')
      const cmp = opts.accentSensitive ? plain.toLowerCase() : stripDiacritics(plain)
      if (rx.test(cmp)) {
        total++
        if (results.length < limit) {
          results.push({
            version: opts.version,
            book: b,
            chapter: c,
            verse: v,
            text: txt,
            matchedTerms: [opts.query.trim()]
          })
        }
      }
    }
    stmt.free()
    return { results, totalCount: total, truncated: total > limit }
  }

  private getOrBuildSearcher(version: string): MiniSearch<IndexedVerse> {
    const existing = this.searchers.get(version)
    if (existing) return existing
    const ms = new MiniSearch<IndexedVerse>({
      fields: ['norm'],
      storeFields: ['version', 'book', 'chapter', 'verse', 'text'],
      tokenize: (text) => text.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
    })
    const stmt = this.db.prepare('SELECT book, chapter, verse, text FROM verses WHERE version = ?')
    stmt.bind([version])
    const docs: IndexedVerse[] = []
    while (stmt.step()) {
      const row = stmt.get()
      const book = Number(row[0])
      const chapter = Number(row[1])
      const verse = Number(row[2])
      const text = String(row[3])
      docs.push({
        id: `${version}|${book}|${chapter}|${verse}`,
        version,
        book,
        chapter,
        verse,
        text,
        norm: stripDiacritics(text.replace(/<[^>]+>/g, ''))
      })
    }
    stmt.free()
    ms.addAll(docs)
    this.searchers.set(version, ms)
    return ms
  }

  private refreshMetas(): void {
    this.metas.clear()
    const stmt = this.db.prepare('SELECT * FROM bibles ORDER BY is_default DESC, full_name ASC')
    while (stmt.step()) {
      const r = stmt.getAsObject()
      const id = String(r.id)
      this.metas.set(id, {
        id,
        shortName: String(r.short_name),
        fullName: String(r.full_name),
        description: String(r.description || ''),
        translator: String(r.translator || ''),
        url: String(r.url || ''),
        copyright: String(r.copyright || ''),
        language: String(r.language || 'English'),
        source: String(r.source || ''),
        lastUpdate: String(r.last_update || ''),
        hasOT: Boolean(r.has_ot),
        hasNT: Boolean(r.has_nt),
        hasApocrypha: Boolean(r.has_apocrypha),
        hasWordsOfChrist: Boolean(r.has_woc),
        protected: Boolean(r.protected),
        verseMapping: String(r.verse_mapping || 'KJV'),
        filePath: String(r.file_path || ''),
        isDefault: Boolean(r.is_default)
      })
    }
    stmt.free()
  }

  private queryScalar<T>(sql: string, params: (string | number | null)[] = []): T | undefined {
    const stmt = this.db.prepare(sql)
    if (params.length) stmt.bind(params)
    const val = stmt.step() ? (stmt.get()[0] as T) : undefined
    stmt.free()
    return val
  }

  private persist(): void {
    fs.mkdirSync(this.biblesDir, { recursive: true })
    const data = this.db.export()
    const tmp = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, Buffer.from(data))
    fs.renameSync(tmp, this.dbPath)
  }

  public close(): void {
    try {
      this.db?.close()
    } catch {
      // ignore
    }
  }
}
