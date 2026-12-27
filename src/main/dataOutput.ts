import fs from 'node:fs'
import path from 'node:path'
import type { SlidePayload } from '@shared/types'
import { getBookDisplayName } from '@shared/books'

function escXml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/**
 * Writes live data{1..4}.xml + optional data{1..4}.png compatible with
 * vMix / OBS XML Data Source workflows.
 */
export function writeDataXml(folder: string, slide: SlidePayload): string {
  fs.mkdirSync(folder, { recursive: true })
  const ref = slide.rawRef
  const primary = slide.scriptureLines[0]
  const bookName = ref ? getBookDisplayName(ref.book, 'en') : ''
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<BibleShow>',
    `  <Display>${slide.displayId}</Display>`,
    `  <Visible>${slide.visible ? 'true' : 'false'}</Visible>`,
    `  <Frozen>${slide.frozen ? 'true' : 'false'}</Frozen>`,
    `  <Version>${escXml(primary?.version || '')}</Version>`,
    `  <Book>${escXml(bookName)}</Book>`,
    `  <Chapter>${ref?.chapter ?? ''}</Chapter>`,
    `  <Verse>${ref ? (ref.endVerse && ref.endVerse > ref.verse ? `${ref.verse}-${ref.endVerse}` : ref.verse) : ''}</Verse>`,
    `  <Reference>${escXml(slide.visible ? slide.referenceText : '')}</Reference>`,
    `  <Text>${escXml(slide.visible ? slide.scriptureLines.map((l) => l.text).join('\n') : '')}</Text>`,
    `  <Part>${slide.partIndex + 1}/${slide.partCount}</Part>`,
    `  <Timestamp>${slide.timestamp}</Timestamp>`,
    '</BibleShow>',
    ''
  ].join('\r\n')
  const filePath = path.join(folder, `data${slide.displayId}.xml`)
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, xml, 'utf8')
  fs.renameSync(tmp, filePath)
  return filePath
}

export function writeDataPng(folder: string, displayId: number, pngBuffer: Buffer): string {
  fs.mkdirSync(folder, { recursive: true })
  const filePath = path.join(folder, `data${displayId}.png`)
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, pngBuffer)
  fs.renameSync(tmp, filePath)
  return filePath
}
