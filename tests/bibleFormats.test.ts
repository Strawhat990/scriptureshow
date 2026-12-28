import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectBibleLanguage, importBibleFromFile } from '../src/main/importers/bibleFormats'

const tmpFiles: string[] = []
function writeTmp(name: string, content: string): string {
  const fp = path.join(os.tmpdir(), `scriptureshow_test_${Date.now()}_${name}`)
  fs.writeFileSync(fp, content, 'utf8')
  tmpFiles.push(fp)
  return fp
}

afterEach(() => {
  while (tmpFiles.length) {
    const f = tmpFiles.pop()!
    try { fs.unlinkSync(f) } catch {}
  }
})

describe('bibleFormats importer', () => {
  it('detects Tamil, Hindi (Devanagari), and English accurately', () => {
    expect(detectBibleLanguage('ஆதியிலே தேவன்')).toBe('Tamil')
    expect(detectBibleLanguage('आदि में परमेश्वर ने आकाश')).toBe('Hindi')
    expect(detectBibleLanguage('In the beginning God created')).toBe('English')
  })

  it('imports Zefania XML with Words of Christ and Hindi auto-detection', () => {
    const fp = writeTmp('hi_sample.xml', `<?xml version="1.0" encoding="utf-8"?>
      <XMLBIBLE>
        <BIBLEBOOK bnumber="1" bname="उत्पत्ति">
          <CHAPTER cnumber="1">
            <VERS vnumber="1">आदि में परमेश्वर ने आकाश और पृथ्वी की सृष्टि की।</VERS>
          </CHAPTER>
        </BIBLEBOOK>
        <BIBLEBOOK bnumber="43" bname="यूहन्ना">
          <CHAPTER cnumber="14">
            <VERS vnumber="6">यीशु ने कहा, <hi type="red">मार्ग और सच्चाई और जीवन मैं ही हूं।</hi></VERS>
          </CHAPTER>
        </BIBLEBOOK>
      </XMLBIBLE>`)
    const b = importBibleFromFile(fp)
    expect(b.meta.language).toBe('Hindi')
    expect(b.meta.hasWordsOfChrist).toBe(true)
    expect(b.books).toHaveLength(2)
    expect(b.books[0].chapters[0][0]).toContain('आदि में परमेश्वर')
    expect(b.books[1].chapters[13][5]).toContain('<red>मार्ग और सच्चाई')
  })

  it('imports OSIS XML (both wrapped and milestone sID/eID verses)', () => {
    const fp = writeTmp('niv_like.osis', `<?xml version="1.0" encoding="utf-8"?>
      <osis><osisText>
        <div type="book" osisID="Gen">
          <chapter osisID="Gen.1">
            <verse osisID="Gen.1.1">In the beginning God created the heavens and the earth.<note>Heb. note</note></verse>
          </chapter>
        </div>
        <div type="book" osisID="John">
          <chapter osisID="John.11">
            <verse sID="John.11.35" osisID="John.11.35"/>Jesus wept.<verse eID="John.11.35"/>
          </chapter>
        </div>
      </osisText></osis>`)
    const b = importBibleFromFile(fp)
    expect(b.meta.language).toBe('English')
    expect(b.books).toHaveLength(2)
    expect(b.books[0].id).toBe(1)
    expect(b.books[0].chapters[0][0]).toBe('In the beginning God created the heavens and the earth.')
    expect(b.books[1].id).toBe(43)
    expect(b.books[1].chapters[10][34]).toBe('Jesus wept.')
  })

  it('imports USFX XML cleanly', () => {
    const fp = writeTmp('sample.usfx', `<?xml version="1.0" encoding="utf-8"?>
      <usfx>
        <book id="GEN">
          <c id="1"/>
          <p><v id="1"/>In the beginning, God created the heavens and the earth.<ve/></p>
        </book>
        <book id="JHN">
          <c id="11"/>
          <p><v id="35"/>Jesus wept.<ve/></p>
        </book>
      </usfx>`)
    const b = importBibleFromFile(fp)
    expect(b.meta.language).toBe('English')
    expect(b.books).toHaveLength(2)
    expect(b.books[0].chapters[0][0]).toBe('In the beginning, God created the heavens and the earth.')
    expect(b.books[1].chapters[10][34]).toBe('Jesus wept.')
  })
})
