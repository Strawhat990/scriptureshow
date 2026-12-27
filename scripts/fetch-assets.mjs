import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const DATA_DIR = path.join(ROOT, 'resources', 'data', 'bibles')
const FONT_DIR = path.join(ROOT, 'src', 'renderer', 'assets', 'fonts')
const RES_FONT_DIR = path.join(ROOT, 'resources', 'fonts')

fs.mkdirSync(DATA_DIR, { recursive: true })
fs.mkdirSync(FONT_DIR, { recursive: true })
fs.mkdirSync(RES_FONT_DIR, { recursive: true })

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'ScriptureShow-Setup/1.0' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  const text = (await res.text()).replace(/^\uFEFF/, '')
  return JSON.parse(text)
}

async function fetchBinary(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'ScriptureShow-Setup/1.0' } })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(dest, buf)
  return buf.length
}

function normalizeThiagobodruk(raw, meta) {
  // Format: [{ abbrev, name, chapters: [[v1, v2, ...], ...] }, ...]
  const books = raw.map((b, i) => ({
    id: i + 1,
    name: b.name || meta.fallbackNames?.[i] || `Book ${i + 1}`,
    abbrev: b.abbrev || '',
    chapters: (b.chapters || []).map((ch) =>
      (ch || []).map((v) => String(v ?? '').trim())
    )
  }))
  return { meta, books }
}

async function run() {
  // 1. KJV 1769 (public domain)
  const kjvDest = path.join(DATA_DIR, 'kjv.json')
  if (!fs.existsSync(kjvDest)) {
    console.log('Downloading KJV 1769...')
    try {
      const raw = await fetchJson('https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json')
      const norm = normalizeThiagobodruk(raw, {
        id: 'KJV',
        shortName: 'KJV',
        fullName: 'King James Version (1769)',
        description: 'Classic English King James Version (1769 Authorized Edition)',
        translator: 'Authorized Committee (1611/1769)',
        url: 'https://github.com/thiagobodruk/bible',
        copyright: 'Public Domain',
        language: 'English',
        source: 'thiagobodruk/bible (en_kjv.json)',
        lastUpdate: '1769',
        hasOT: true,
        hasNT: true,
        hasApocrypha: false,
        hasWordsOfChrist: false,
        protected: false,
        verseMapping: 'KJV'
      })
      fs.writeFileSync(kjvDest, JSON.stringify(norm), 'utf8')
      console.log(`Saved kjv.json (${norm.books.length} books)`)
    } catch (err) {
      console.warn('KJV download failed:', err.message)
    }
  } else {
    console.log('kjv.json already present, skipping.')
  }

  // 2. Tamil Bible (try GodlyTalias Tamil JSON, then thiagobodruk ta_irvtam, then aruljohn/Bible-tamil)
  const taDest = path.join(DATA_DIR, 'ta.json')
  if (!fs.existsSync(taDest)) {
    console.log('Downloading Tamil Bible...')
    let saved = false
    for (const candidate of [
      {
        name: 'thiagobodruk ta_irvtam',
        url: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/ta_irvtam.json',
        meta: {
          id: 'TAIRV',
          shortName: 'TA',
          fullName: 'Tamil Indian Revised Version (IRV)',
          description: 'Tamil Bible — Indian Revised Version (Bridge Connectivity Solutions)',
          translator: 'Bridge Connectivity Solutions',
          url: 'https://github.com/thiagobodruk/bible',
          copyright: 'CC-BY-SA 4.0',
          language: 'Tamil',
          source: 'thiagobodruk/bible (ta_irvtam.json)',
          lastUpdate: '2019',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        },
        convert: (raw, meta) => normalizeThiagobodruk(raw, meta)
      },
      {
        name: 'godlytalias Tamil',
        url: 'https://raw.githubusercontent.com/godlytalias/Bible-Database/master/Tamil/bible.json',
        meta: {
          id: 'TAOV',
          shortName: 'TA',
          fullName: 'Tamil Bible (Old Version)',
          description: 'Tamil Holy Bible (Public Domain Historical Edition)',
          translator: 'Historical Tamil Translation',
          url: 'https://github.com/godlytalias/Bible-Database',
          copyright: 'Public Domain',
          language: 'Tamil',
          source: 'godlytalias/Bible-Database',
          lastUpdate: '1957',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        },
        convert: (raw, meta) => {
          const bookArr = raw.Book || raw.books || raw
          const books = bookArr.map((b, i) => ({
            id: i + 1,
            name: b.name || `Book ${i + 1}`,
            abbrev: '',
            chapters: (b.Chapter || b.chapters || []).map((ch) => {
              const vs = ch.Verse || ch.verses || ch
              return vs.map((v) => String(typeof v === 'string' ? v : v.Verse ?? v.text ?? '').trim())
            })
          }))
          return { meta, books }
        }
      }
    ]) {
      try {
        const raw = await fetchJson(candidate.url)
        const norm = candidate.convert(raw, candidate.meta)
        if (norm.books.length === 66) {
          fs.writeFileSync(taDest, JSON.stringify(norm), 'utf8')
          console.log(`Saved ta.json from ${candidate.name} (${norm.books.length} books)`)
          saved = true
          break
        }
      } catch (err) {
        console.warn(`${candidate.name} failed:`, err.message)
      }
    }
    if (!saved) console.warn('Could not download Tamil Bible automatically — import one via Bibles tab.')
  } else {
    console.log('ta.json already present, skipping.')
  }

  // 3. Noto Sans Tamil & Noto Serif Tamil (SIL OFL)
  const fonts = [
    {
      name: 'NotoSansTamil.ttf',
      url: 'https://github.com/google/fonts/raw/main/ofl/notosanstamil/NotoSansTamil%5Bwdth%2Cwght%5D.ttf'
    },
    {
      name: 'NotoSerifTamil.ttf',
      url: 'https://github.com/google/fonts/raw/main/ofl/notoseriftamil/NotoSerifTamil%5Bwdth%2Cwght%5D.ttf'
    }
  ]
  for (const f of fonts) {
    const d1 = path.join(FONT_DIR, f.name)
    const d2 = path.join(RES_FONT_DIR, f.name)
    if (!fs.existsSync(d1)) {
      try {
        const bytes = await fetchBinary(f.url, d1)
        fs.copyFileSync(d1, d2)
        console.log(`Downloaded ${f.name} (${bytes} bytes)`)
      } catch (err) {
        console.warn(`Font ${f.name} download failed:`, err.message)
      }
    } else {
      console.log(`${f.name} already present, skipping.`)
    }
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
