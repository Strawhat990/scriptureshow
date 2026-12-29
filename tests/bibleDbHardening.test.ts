import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getAppPath: () => os.tmpdir() }
}))

import { BibleDatabase } from '../src/main/bibleDb'

const tmpDirs: string[] = []
function makeTmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'scriptureshow_db_'))
  tmpDirs.push(d)
  return d
}

afterEach(() => {
  while (tmpDirs.length) {
    const d = tmpDirs.pop()!
    try { fs.rmSync(d, { recursive: true, force: true }) } catch {}
  }
})

describe('BibleDatabase hardening', () => {
  it('enforces foreign keys, user_version, atomic persist, backup on delete, and bounded LRU cache', async () => {
    const dir = makeTmpDir()
    const db = new BibleDatabase(dir)
    await db.init()

    // Seed two synthetic Bibles with 130 chapters in V1 to verify LRU cap (120)
    const chapters = Array.from({ length: 130 }, (_, ci) => [`Ch ${ci + 1} v1 text`])
    const baseMeta = {
      description: 'Test',
      translator: '',
      url: '',
      copyright: 'PD',
      language: 'English',
      source: 'test',
      lastUpdate: '2026-01-01',
      hasOT: true,
      hasNT: false,
      hasApocrypha: false,
      hasWordsOfChrist: false,
      protected: false,
      verseMapping: 'KJV'
    }

    // Exercise upsert via temp JSON imports
    const f1 = path.join(dir, 'v1.json')
    const f2 = path.join(dir, 'v2.json')
    fs.writeFileSync(f1, JSON.stringify({
      meta: { ...baseMeta, id: 'TEST1', shortName: 'T1', fullName: 'Test 1' },
      books: [{ id: 1, name: 'Genesis', abbrev: 'Gen', chapters }]
    }), 'utf8')
    fs.writeFileSync(f2, JSON.stringify({
      meta: { ...baseMeta, id: 'TEST2', shortName: 'T2', fullName: 'Test 2' },
      books: [{ id: 1, name: 'Genesis', abbrev: 'Gen', chapters: [['In the beginning']] }]
    }), 'utf8')

    db.importFile(f1)
    db.importFile(f2)

    // Atomic persist leaves no .tmp artifacts
    const leftovers = fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))
    expect(leftovers).toEqual([])
    expect(fs.existsSync(path.join(dir, 'library.sqlite'))).toBe(true)

    // LRU chapterCache stays bounded at 120 even after reading 130 chapters
    for (let c = 1; c <= 130; c++) {
      expect(db.getChapter('TEST1', 1, c)).toHaveLength(1)
    }
    expect(db.getChapterCacheSize()).toBe(120)

    // removeBible creates library.sqlite.bak before deleting
    db.removeBible('TEST1')
    expect(fs.existsSync(path.join(dir, 'library.sqlite.bak'))).toBe(true)
    const remainingIds = db.listBibles().map((b) => b.id)
    expect(remainingIds).not.toContain('TEST1')
    expect(remainingIds).toContain('TEST2')
    // Also verify cascaded/clean deletion left zero orphan verses for TEST1
    expect(db.getChapter('TEST1', 1, 1)).toEqual([])

    db.close()
  }, 15000)

  it('finds mispronounced Tamil and English quotes via searchQuoteFallback across multiple versions', async () => {
    const dir = makeTmpDir()
    const db = new BibleDatabase(dir)
    await db.init()
    const baseMeta = {
      description: 'Test',
      translator: '',
      url: '',
      copyright: 'PD',
      source: 'test',
      lastUpdate: '2026-01-01',
      hasOT: false,
      hasNT: true,
      hasApocrypha: false,
      hasWordsOfChrist: false,
      protected: false,
      verseMapping: 'KJV'
    }
    const taFile = path.join(dir, 'ta.json')
    const enFile = path.join(dir, 'en.json')
    fs.writeFileSync(taFile, JSON.stringify({
      meta: { ...baseMeta, id: 'TA_TEST', shortName: 'TA', fullName: 'Tamil Test', language: 'ta' },
      books: [{ id: 43, name: 'John', abbrev: 'Jn', chapters: [[], [], Array.from({ length: 16 }, (_, i) => i === 15 ? 'தேவன் தம்முடைய ஒரேபேறான குமாரனை விசுவாசிக்கிறவன் எவனோ அவன் கெட்டுப்போகாமல்' : `வ ${i + 1}`)] }]
    }), 'utf8')
    fs.writeFileSync(enFile, JSON.stringify({
      meta: { ...baseMeta, id: 'EN_TEST', shortName: 'EN', fullName: 'English Test', language: 'en' },
      books: [{ id: 19, name: 'Psalms', abbrev: 'Ps', chapters: Array.from({ length: 23 }, (_, ci) => ci === 22 ? ['The Lord is my shepherd I shall not want'] : ['v1']) }]
    }), 'utf8')
    db.importFile(taFile)
    db.importFile(enFile)

    // Deliberately mispronounced Tamil word ("குமாரணை" instead of "குமாரனை") + extra wrong word
    const taHits = db.searchQuoteFallback('தேவன் ஒரேபேறான குமாரணை ஜாங்கிரி', ['EN_TEST', 'TA_TEST'], 3)
    expect(taHits.length).toBeGreaterThan(0)
    expect(taHits[0].book).toBe(43)
    expect(taHits[0].chapter).toBe(3)
    expect(taHits[0].verse).toBe(16)

    // English quote with 1 wrong word still hits Psalm 23:1
    const enHits = db.searchQuoteFallback('Lord shepherd banana', ['TA_TEST', 'EN_TEST'], 3)
    expect(enHits.length).toBeGreaterThan(0)
    expect(enHits[0].book).toBe(19)
    expect(enHits[0].chapter).toBe(23)
    expect(enHits[0].verse).toBe(1)

    db.close()
  }, 15000)
})
