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

  // 2b. Hindi IRV Bible (Bridge Connectivity Solutions, CC-BY-SA 4.0)
  const hiDest = path.join(DATA_DIR, 'hi.json')
  if (!fs.existsSync(hiDest)) {
    console.log('Downloading Hindi IRV Bible...')
    let saved = false
    for (const candidate of [
      {
        name: 'thiagobodruk hi_irvhin',
        url: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/hi_irvhin.json',
        meta: {
          id: 'HIIRV',
          shortName: 'HI',
          fullName: 'Hindi Indian Revised Version (IRV)',
          description: 'Hindi Bible — Indian Revised Version 2019 (Bridge Connectivity Solutions)',
          translator: 'Bridge Connectivity Solutions',
          url: 'https://github.com/thiagobodruk/bible',
          copyright: 'CC-BY-SA 4.0',
          language: 'Hindi',
          source: 'thiagobodruk/bible (hi_irvhin.json)',
          lastUpdate: '2019',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        }
      },
      {
        name: 'thiagobodruk hi_wbt',
        url: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/hi_hin.json',
        meta: {
          id: 'HIIRV',
          shortName: 'HI',
          fullName: 'Hindi Indian Revised Version (IRV)',
          description: 'Hindi Bible — Indian Revised Version (Bridge Connectivity Solutions)',
          translator: 'Bridge Connectivity Solutions',
          url: 'https://github.com/thiagobodruk/bible',
          copyright: 'CC-BY-SA 4.0',
          language: 'Hindi',
          source: 'thiagobodruk/bible (hi_hin.json)',
          lastUpdate: '2019',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        }
      }
    ]) {
      try {
        const raw = await fetchJson(candidate.url)
        const norm = normalizeThiagobodruk(raw, candidate.meta)
        const hasKeyVerses =
          norm.books.length === 66 &&
          Boolean(norm.books[0]?.chapters?.[0]?.[0]) &&
          Boolean(norm.books[42]?.chapters?.[2]?.[15]) &&
          Boolean(norm.books[42]?.chapters?.[10]?.[34]) &&
          Boolean(norm.books[16]?.chapters?.[7]?.[8])
        if (hasKeyVerses) {
          fs.writeFileSync(hiDest, JSON.stringify(norm), 'utf8')
          console.log(`Saved hi.json from ${candidate.name} (${norm.books.length} books)`)
          saved = true
          break
        }
        console.warn(`${candidate.name} did not pass 66-book key-verse check (books=${norm.books.length})`)
      } catch (err) {
        console.warn(`${candidate.name} failed:`, err.message)
      }
    }
    if (!saved) console.warn('Could not download Hindi Bible automatically — import one via Bibles tab.')
  } else {
    console.log('hi.json already present, skipping.')
  }

  // 2c. World English Bible (WEB, Public Domain modern English — clean getbible v2 JSON first!)
  const webDest = path.join(DATA_DIR, 'web.json')
  if (!fs.existsSync(webDest)) {
    console.log('Downloading World English Bible (WEB)...')
    let saved = false
    for (const candidate of [
      {
        name: 'getbible v2 web',
        url: 'https://api.getbible.net/v2/web.json',
        meta: {
          id: 'WEB',
          shortName: 'WEB',
          fullName: 'World English Bible (WEB)',
          description: 'Modern English Public Domain translation (American Edition)',
          translator: 'Michael Paul Johnson & volunteers',
          url: 'https://worldenglish.bible/',
          copyright: 'Public Domain',
          language: 'English',
          source: 'getbible.net v2 (web.json)',
          lastUpdate: '2020',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        },
        convert: (raw, meta) => {
          const books = (raw.books || []).map((b, i) => ({
            id: Number(b.nr || i + 1),
            name: b.name || `Book ${i + 1}`,
            abbrev: '',
            chapters: (b.chapters || []).map((ch) => {
              const vs = []
              for (const v of ch.verses || []) {
                const idx = Number(v.verse) - 1
                if (idx >= 0) vs[idx] = String(v.text ?? '').replace(/\s+/g, ' ').trim()
              }
              return Array.from({ length: vs.length }, (_, k) => vs[k] ?? '')
            })
          }))
          return { meta, books }
        }
      },
      {
        name: 'thiagobodruk en_asv',
        url: 'https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_asv.json',
        meta: {
          id: 'ASV',
          shortName: 'ASV',
          fullName: 'American Standard Version (1901)',
          description: 'Classic English translation (Public Domain)',
          translator: 'American Revision Committee',
          url: 'https://github.com/thiagobodruk/bible',
          copyright: 'Public Domain',
          language: 'English',
          source: 'thiagobodruk/bible (en_asv.json)',
          lastUpdate: '1901',
          hasOT: true,
          hasNT: true,
          hasApocrypha: false,
          hasWordsOfChrist: false,
          protected: false,
          verseMapping: 'KJV'
        },
        convert: (raw, meta) => normalizeThiagobodruk(raw, meta)
      }
    ]) {
      try {
        const raw = await fetchJson(candidate.url)
        const norm = candidate.convert(raw, candidate.meta)
        const hasKeyVerses =
          norm.books.length === 66 &&
          Boolean(norm.books[0]?.chapters?.[0]?.[0]) &&
          Boolean(norm.books[42]?.chapters?.[2]?.[15]) &&
          Boolean(norm.books[42]?.chapters?.[10]?.[34]) &&
          Boolean(norm.books[16]?.chapters?.[7]?.[8])
        if (hasKeyVerses) {
          fs.writeFileSync(webDest, JSON.stringify(norm), 'utf8')
          console.log(`Saved web.json from ${candidate.name} (${norm.books.length} books)`)
          saved = true
          break
        }
        console.warn(`${candidate.name} did not pass 66-book key-verse check (books=${norm.books.length})`)
      } catch (err) {
        console.warn(`${candidate.name} failed:`, err.message)
      }
    }
    if (!saved) console.warn('Could not download WEB Bible automatically — import one via Bibles tab.')
  } else {
    console.log('web.json already present, skipping.')
  }

  // 3. Noto Sans Tamil, Noto Serif Tamil & Noto Sans Devanagari (SIL OFL)
  const fonts = [
    {
      name: 'NotoSansTamil.ttf',
      url: 'https://github.com/google/fonts/raw/main/ofl/notosanstamil/NotoSansTamil%5Bwdth%2Cwght%5D.ttf'
    },
    {
      name: 'NotoSerifTamil.ttf',
      url: 'https://github.com/google/fonts/raw/main/ofl/notoseriftamil/NotoSerifTamil%5Bwdth%2Cwght%5D.ttf'
    },
    {
      name: 'NotoSansDevanagari.ttf',
      url: 'https://github.com/google/fonts/raw/main/ofl/notosansdevanagari/NotoSansDevanagari%5Bwdth%2Cwght%5D.ttf'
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
