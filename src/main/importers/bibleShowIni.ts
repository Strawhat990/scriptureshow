import fs from 'node:fs'
import type { AutoPlayConfig, ProgramItem, ThemeConfig, TransitionEffect, VerseRef } from '@shared/types'
import { DEFAULT_EFFECTS, DEFAULT_ENHANCE, DEFAULT_REF_STYLE, DEFAULT_VERSE_STYLE } from '@shared/defaults'

export type IniMap = Record<string, Record<string, string>>

export function decodeTextBuffer(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2)
    for (let i = 2; i < buf.length - 1; i += 2) {
      swapped[i - 2] = buf[i + 1]
      swapped[i - 1] = buf[i]
    }
    return swapped.toString('utf16le')
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '')
}

export function encodeUtf16LeBom(text: string): Buffer {
  const bom = Buffer.from([0xff, 0xfe])
  return Buffer.concat([bom, Buffer.from(text, 'utf16le')])
}

export function parseIni(text: string): IniMap {
  const map: IniMap = {}
  let section = 'Default'
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith(';') || line.startsWith('#')) continue
    const secMatch = /^\[([^\]]+)\]$/.exec(line)
    if (secMatch) {
      section = secMatch[1].trim()
      if (!map[section]) map[section] = {}
      continue
    }
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    const val = line.slice(eq + 1).trim()
    if (!map[section]) map[section] = {}
    map[section][key] = val
  }
  return map
}

export function serializeIni(map: IniMap): string {
  const lines: string[] = []
  for (const [sec, kv] of Object.entries(map)) {
    lines.push(`[${sec}]`)
    for (const [k, v] of Object.entries(kv)) {
      lines.push(`${k}=${v}`)
    }
    lines.push('')
  }
  return lines.join('\r\n')
}

function num(v: string | undefined, fallback: number): number {
  if (v === undefined || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === '') return fallback
  return v === '-1' || v === '1' || v.toLowerCase() === 'true'
}

export function parseRefToken(token: string): VerseRef | null {
  const clean = token.trim()
  if (!clean) return null
  const parts = clean.split(':')
  // Format A: Version:Book:Chapter:Verse[:EndVerse]
  if (parts.length >= 4 && isNaN(Number(parts[0]))) {
    const book = Number(parts[1])
    const chapter = Number(parts[2])
    const verse = Number(parts[3])
    const endVerse = parts[4] ? Number(parts[4]) : undefined
    if (book > 0 && chapter > 0 && verse > 0) {
      return { version: parts[0], book, chapter, verse, ...(endVerse && endVerse > verse ? { endVerse } : {}) }
    }
    return null
  }
  // Format B: Book:Chapter:Verse[:EndVerse]
  if (parts.length >= 3) {
    const book = Number(parts[0])
    const chapter = Number(parts[1])
    const verse = Number(parts[2])
    const endVerse = parts[3] ? Number(parts[3]) : undefined
    if (book > 0 && chapter > 0 && verse > 0) {
      return { book, chapter, verse, ...(endVerse && endVerse > verse ? { endVerse } : {}) }
    }
  }
  return null
}

export function formatPrgToken(ref: VerseRef, defaultVersion = 'KJV'): string {
  const ver = ref.version || defaultVersion
  const base = `${ver}:${ref.book}:${ref.chapter}:${ref.verse}`
  return ref.endVerse && ref.endVerse > ref.verse ? `${base}:${ref.endVerse}` : base
}

export function formatVlsToken(ref: VerseRef): string {
  const base = `${ref.book}:${ref.chapter}:${ref.verse}`
  return ref.endVerse && ref.endVerse > ref.verse ? `${base}:${ref.endVerse}` : base
}

// ── .prg (Program / Bookmarks) ───────────────────────────────────────────────
export function parsePrg(text: string): ProgramItem[] {
  const ini = parseIni(text)
  const sec = ini.Programs || ini.Default || {}
  const items: ProgramItem[] = []
  for (const [k, v] of Object.entries(sec)) {
    if (!/^Bm\d+$/i.test(k) || !v.trim()) continue
    const ref = parseRefToken(v)
    if (ref) items.push({ id: `prg_${items.length}_${Date.now()}`, ref })
  }
  return items
}

export function serializePrg(items: ProgramItem[], defaultVersion = 'KJV'): string {
  const sec: Record<string, string> = {}
  items.forEach((it, i) => {
    sec[`Bm${i}`] = formatPrgToken(it.ref, defaultVersion)
  })
  sec[`Bm${items.length}`] = ''
  return serializeIni({ Programs: sec })
}

// ── .vls (Verse List) ────────────────────────────────────────────────────────
export function parseVls(text: string): VerseRef[] {
  const ini = parseIni(text)
  const sec = ini.References || ini.Default || {}
  const refs: VerseRef[] = []
  for (const [k, v] of Object.entries(sec)) {
    if (!/^Ref\d+$/i.test(k) || !v.trim()) continue
    const ref = parseRefToken(v)
    if (ref) refs.push(ref)
  }
  return refs
}

export function serializeVls(refs: VerseRef[]): string {
  const sec: Record<string, string> = {}
  refs.forEach((r, i) => {
    sec[`Ref${i}`] = formatVlsToken(r)
  })
  sec[`Ref${refs.length}`] = ''
  return serializeIni({ References: sec })
}

// ── .pls (AutoPlay Playlist) ─────────────────────────────────────────────────
export function parsePls(text: string): { refs: VerseRef[]; settings: Partial<AutoPlayConfig> } {
  const ini = parseIni(text)
  const refs = parseVls(text)
  const s = ini.Settings || {}
  const settings: Partial<AutoPlayConfig> = {}
  if (s.PlyTime) settings.timeSeconds = num(s.PlyTime, 10)
  if (s.PlyLoop !== undefined) settings.loop = bool(s.PlyLoop, true)
  if (s.PlyShuffle !== undefined) settings.shuffle = bool(s.PlyShuffle, false)
  if (s.PlyTrnEffect) {
    const eff = s.PlyTrnEffect.toUpperCase() === 'RANDOM' ? 'Random' : (s.PlyTrnEffect as TransitionEffect)
    settings.transitionEffect = eff
  }
  if (s.PlyTrnDuration) settings.transitionDuration = num(s.PlyTrnDuration, 0.5)
  if (s.PlyTheme) settings.themeId = s.PlyTheme
  if (s.PlyTextForm) settings.textForm = s.PlyTextForm
  if (s.PlyLowerThird !== undefined) settings.lowerThirdOnly = bool(s.PlyLowerThird, false)
  if (s.PlyMergeRef !== undefined) settings.mergeRef = bool(s.PlyMergeRef, false)
  if (s.PlyBlankSlide !== undefined) settings.blankSlideBetweenChapters = bool(s.PlyBlankSlide, false)
  if (s.PlyLineWidth) settings.lineWidth = num(s.PlyLineWidth, 5)
  if (s.PlyLineColor) settings.lineColor = s.PlyLineColor
  const versions = [s.BibleVersion, s.BibleVersion1, s.BibleVersion2, s.BibleVersion3, s.BibleVersion4].filter(
    (v): v is string => Boolean(v && v.trim())
  )
  if (versions.length) settings.versions = versions
  return { refs, settings }
}

export function serializePls(refs: VerseRef[], cfg: AutoPlayConfig): string {
  const refSec: Record<string, string> = {}
  refs.forEach((r, i) => {
    refSec[`Ref${i}`] = formatVlsToken(r)
  })
  refSec[`Ref${refs.length}`] = ''
  const setSec: Record<string, string> = {
    PlyTime: String(cfg.timeSeconds),
    PlyLoop: cfg.loop ? '-1' : '0',
    PlyShuffle: cfg.shuffle ? '-1' : '0',
    PlyTrnEffect: cfg.transitionEffect === 'Random' ? 'RANDOM' : cfg.transitionEffect,
    PlyTrnDuration: String(cfg.transitionDuration),
    PlyTheme: cfg.themeId || 'RANDOM',
    PlyTextForm: cfg.textForm || '',
    PlyLowerThird: cfg.lowerThirdOnly ? '-1' : '0',
    PlyMergeRef: cfg.mergeRef ? '-1' : '0',
    PlyBlankSlide: cfg.blankSlideBetweenChapters ? '-1' : '0',
    PlyLineWidth: String(cfg.lineWidth),
    PlyLineColor: cfg.lineColor,
    BibleVersion: cfg.versions[0] || '',
    BibleVersion1: cfg.versions[1] || '',
    BibleVersion2: cfg.versions[2] || '',
    BibleVersion3: cfg.versions[3] || '',
    BibleVersion4: cfg.versions[4] || ''
  }
  return serializeIni({ References: refSec, Settings: setSec })
}

// ── .thm (Theme) ─────────────────────────────────────────────────────────────
export function parseThm(text: string, id: string, name?: string): ThemeConfig {
  const ini = parseIni(text)
  const t = ini.Theme || ini.Default || {}
  const bg = (t.Background || 'Color') as ThemeConfig['background']
  const sym = bool(t.SymmetricalLayout, true)
  const margin = num(t.LayMargin, 2)
  const prop = num(t.LayProp, 12)
  const hasFreeform = Boolean(t.ReferenceWidth && t.VerseWidth)

  const parsePlate = (raw: string | undefined): ThemeConfig['refBoxStyle'] => {
    if (!raw) return undefined
    try { return JSON.parse(raw) } catch { return undefined }
  }

  return {
    id,
    name: name || id,
    isLowerThird: t.IsLowerThird !== undefined ? bool(t.IsLowerThird, false) : (id.toLowerCase().includes('lowerthird') || (hasFreeform && num(t.VerseTop, 0) > 60)),
    background: ['Color', 'Picture', 'Video', 'Animation', 'NDI'].includes(bg) ? bg : 'Color',
    bgColor: t.BgColor || '#FF000000',
    bgPicPath: t.BgPicPath || '',
    bgVidPath: t.BgVidPath || '',
    bgVidSpeed: num(t.BgVidSpeed, 1),
    bgAniColor1: t.BgAniColor1 || '#FF6495ED',
    bgAniColor2: t.BgAniColor2 || '#FF483D8B',
    bgAniColor3: t.BgAniColor3 || '#FF00008B',
    bgAniColor4: t.BgAniColor4 || '#FF0000FF',
    bgAniSpeed: num(t.BgAniSpeed, 10),
    bgNdiSource: t.BgNdiSource || '',
    bgBorderThick: num(t.BgBorderThick, 0),
    bgBorderRadius: num(t.BgBorderRadius, 0),
    bgBorderColor: t.BgBorderColor || '#FFB0C4DE',
    enhance: {
      brightness: num(t.BgEnhBrightness, DEFAULT_ENHANCE.brightness),
      contrast: num(t.BgEnhContrast, DEFAULT_ENHANCE.contrast),
      saturation: num(t.BgEnhSaturation, DEFAULT_ENHANCE.saturation),
      gamma: num(t.BgEnhGamma, DEFAULT_ENHANCE.gamma),
      red: num(t.BgEnhRed, DEFAULT_ENHANCE.red),
      green: num(t.BgEnhGreen, DEFAULT_ENHANCE.green),
      blue: num(t.BgEnhBlue, DEFAULT_ENHANCE.blue)
    },
    effects: {
      blur: num(t.BgEffBlur, DEFAULT_EFFECTS.blur),
      sketch: num(t.BgEffSketch, DEFAULT_EFFECTS.sketch),
      vignette: num(t.BgEffVignette, DEFAULT_EFFECTS.vignette),
      transparency: num(t.BgEffTransparency, DEFAULT_EFFECTS.transparency)
    },
    symmetricalLayout: sym,
    symRefUp: t.SymRefUp !== undefined ? bool(t.SymRefUp, true) : true,
    layMargin: margin,
    layProp: prop,
    refBox: {
      left: num(t.ReferenceLeft, margin),
      top: num(t.ReferenceTop, margin),
      width: num(t.ReferenceWidth, 100 - margin * 2),
      height: num(t.ReferenceHeight, prop)
    },
    verseBox: {
      left: num(t.VerseLeft, margin),
      top: num(t.VerseTop, margin + prop + 1),
      width: num(t.VerseWidth, 100 - margin * 2),
      height: num(t.VerseHeight, 100 - margin * 2 - prop - 1)
    },
    ...(t.RefBoxPlate ? { refBoxStyle: parsePlate(t.RefBoxPlate) } : {}),
    ...(t.VerseBoxPlate ? { verseBoxStyle: parsePlate(t.VerseBoxPlate) } : {}),
    refStyle: {
      ...DEFAULT_REF_STYLE,
      fontFamily: t.RefFntFamily || DEFAULT_REF_STYLE.fontFamily,
      fontWeight: t.RefFntWeight || DEFAULT_REF_STYLE.fontWeight,
      fontStyle: t.RefFntStyle || DEFAULT_REF_STYLE.fontStyle,
      fontStretch: t.RefFntStretch || DEFAULT_REF_STYLE.fontStretch,
      maxSize: num(t.RefFntMaxSize, DEFAULT_REF_STYLE.maxSize),
      color: t.RefFntColor || DEFAULT_REF_STYLE.color,
      alignH: (t.RefAlignHoriz || DEFAULT_REF_STYLE.alignH) as ThemeConfig['refStyle']['alignH'],
      alignV: (t.RefAlignVert || DEFAULT_REF_STYLE.alignV) as ThemeConfig['refStyle']['alignV'],
      outlineThick: num(t.RefOutlineThick, DEFAULT_REF_STYLE.outlineThick),
      outlineColor: t.RefOutlineColor || DEFAULT_REF_STYLE.outlineColor,
      shadowDepth: num(t.RefShadowDepth, DEFAULT_REF_STYLE.shadowDepth),
      shadowAngle: num(t.RefShadowAngle, DEFAULT_REF_STYLE.shadowAngle),
      shadowColor: t.RefShadowColor || DEFAULT_REF_STYLE.shadowColor,
      decoration: (t.RefDecoration || 'None') as ThemeConfig['refStyle']['decoration']
    },
    verseStyle: {
      ...DEFAULT_VERSE_STYLE,
      fontFamily: t.VerFntFamily || DEFAULT_VERSE_STYLE.fontFamily,
      fontWeight: t.VerFntWeight || DEFAULT_VERSE_STYLE.fontWeight,
      fontStyle: t.VerFntStyle || DEFAULT_VERSE_STYLE.fontStyle,
      fontStretch: t.VerFntStretch || DEFAULT_VERSE_STYLE.fontStretch,
      maxSize: num(t.VerFntMaxSize, DEFAULT_VERSE_STYLE.maxSize),
      color: t.VerFntColor || DEFAULT_VERSE_STYLE.color,
      alignH: (t.VerAlignHoriz || DEFAULT_VERSE_STYLE.alignH) as ThemeConfig['verseStyle']['alignH'],
      alignV: (t.VerAlignVert || DEFAULT_VERSE_STYLE.alignV) as ThemeConfig['verseStyle']['alignV'],
      outlineThick: num(t.VerOutlineThick, DEFAULT_VERSE_STYLE.outlineThick),
      outlineColor: t.VerOutlineColor || DEFAULT_VERSE_STYLE.outlineColor,
      shadowDepth: num(t.VerShadowDepth, DEFAULT_VERSE_STYLE.shadowDepth),
      shadowAngle: num(t.VerShadowAngle, DEFAULT_VERSE_STYLE.shadowAngle),
      shadowColor: t.VerShadowColor || DEFAULT_VERSE_STYLE.shadowColor,
      decoration: (t.VerDecoration || 'None') as ThemeConfig['verseStyle']['decoration'],
      glowRadius: num(t.VerGlowRadius, DEFAULT_VERSE_STYLE.glowRadius),
      glowColor: t.VerGlowColor || DEFAULT_VERSE_STYLE.glowColor
    },
    wocStyle: {
      fontWeight: t.WocFntWeight || 'Bold',
      fontStyle: t.WocFntStyle || 'Italic',
      decoration: (t.WocDecoration || 'None') as ThemeConfig['wocStyle']['decoration'],
      ...(t.WocColor ? { color: t.WocColor } : {})
    }
  }
}

export function serializeThm(theme: ThemeConfig): string {
  const t: Record<string, string> = {
    Background: theme.background,
    BgColor: theme.bgColor,
    BgPicPath: theme.bgPicPath,
    BgVidPath: theme.bgVidPath,
    BgVidSpeed: String(theme.bgVidSpeed),
    BgAniColor1: theme.bgAniColor1,
    BgAniColor2: theme.bgAniColor2,
    BgAniColor3: theme.bgAniColor3,
    BgAniColor4: theme.bgAniColor4,
    BgAniSpeed: String(theme.bgAniSpeed),
    BgNdiSource: theme.bgNdiSource,
    BgBorderThick: String(theme.bgBorderThick),
    BgBorderRadius: String(theme.bgBorderRadius),
    BgBorderColor: theme.bgBorderColor,
    BgEnhBrightness: String(theme.enhance.brightness),
    BgEnhContrast: String(theme.enhance.contrast),
    BgEnhSaturation: String(theme.enhance.saturation),
    BgEnhGamma: String(theme.enhance.gamma),
    BgEnhRed: String(theme.enhance.red),
    BgEnhGreen: String(theme.enhance.green),
    BgEnhBlue: String(theme.enhance.blue),
    BgEffBlur: String(theme.effects.blur),
    BgEffSketch: String(theme.effects.sketch),
    BgEffVignette: String(theme.effects.vignette),
    BgEffTransparency: String(theme.effects.transparency),
    SymmetricalLayout: theme.symmetricalLayout ? '-1' : '0',
    SymRefUp: theme.symRefUp ? '-1' : '0',
    IsLowerThird: theme.isLowerThird ? '-1' : '0',
    LayMargin: String(theme.layMargin),
    LayProp: String(theme.layProp),
    ...(theme.refBoxStyle ? { RefBoxPlate: JSON.stringify(theme.refBoxStyle) } : {}),
    ...(theme.verseBoxStyle ? { VerseBoxPlate: JSON.stringify(theme.verseBoxStyle) } : {}),
    ReferenceLeft: String(theme.refBox.left),
    ReferenceWidth: String(theme.refBox.width),
    ReferenceTop: String(theme.refBox.top),
    ReferenceHeight: String(theme.refBox.height),
    VerseLeft: String(theme.verseBox.left),
    VerseWidth: String(theme.verseBox.width),
    VerseTop: String(theme.verseBox.top),
    VerseHeight: String(theme.verseBox.height),
    RefFntFamily: theme.refStyle.fontFamily,
    RefFntWeight: theme.refStyle.fontWeight,
    RefFntStyle: theme.refStyle.fontStyle,
    RefFntStretch: theme.refStyle.fontStretch,
    RefFntMaxSize: String(theme.refStyle.maxSize),
    RefFntColor: theme.refStyle.color,
    RefAlignHoriz: theme.refStyle.alignH,
    RefAlignVert: theme.refStyle.alignV,
    RefOutlineThick: String(theme.refStyle.outlineThick),
    RefOutlineColor: theme.refStyle.outlineColor,
    RefShadowDepth: String(theme.refStyle.shadowDepth),
    RefShadowAngle: String(theme.refStyle.shadowAngle),
    RefShadowColor: theme.refStyle.shadowColor,
    RefDecoration: theme.refStyle.decoration,
    VerFntFamily: theme.verseStyle.fontFamily,
    VerFntWeight: theme.verseStyle.fontWeight,
    VerFntStyle: theme.verseStyle.fontStyle,
    VerFntStretch: theme.verseStyle.fontStretch,
    VerFntMaxSize: String(theme.verseStyle.maxSize),
    VerFntColor: theme.verseStyle.color,
    VerAlignHoriz: theme.verseStyle.alignH,
    VerAlignVert: theme.verseStyle.alignV,
    VerOutlineThick: String(theme.verseStyle.outlineThick),
    VerOutlineColor: theme.verseStyle.outlineColor,
    VerShadowDepth: String(theme.verseStyle.shadowDepth),
    VerShadowAngle: String(theme.verseStyle.shadowAngle),
    VerShadowColor: theme.verseStyle.shadowColor,
    VerDecoration: theme.verseStyle.decoration,
    VerGlowRadius: String(theme.verseStyle.glowRadius),
    VerGlowColor: theme.verseStyle.glowColor,
    WocFntWeight: theme.wocStyle.fontWeight,
    WocFntStyle: theme.wocStyle.fontStyle,
    WocDecoration: theme.wocStyle.decoration,
    ...(theme.wocStyle.color ? { WocColor: theme.wocStyle.color } : {})
  }
  return serializeIni({ Theme: t })
}

export function readIniFile(filePath: string): string {
  return decodeTextBuffer(fs.readFileSync(filePath))
}

export function writeUtf16File(filePath: string, content: string): void {
  fs.writeFileSync(filePath, encodeUtf16LeBom(content))
}
