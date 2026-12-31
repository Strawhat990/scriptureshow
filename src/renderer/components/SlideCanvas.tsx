import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { BoxPlateStyle, BoxRect, SlidePayload, TextStyle, ThemeConfig } from '@shared/types'
import { argbToCss, computeThemeBoxes } from '@shared/defaults'
import { computeCanvasScale } from '@shared/displayUtils'
import {
  binarySearchFontSize,
  boostSecondaryIntoSlack,
  computeJointFontSizes,
  formatTagPrefix
} from '@shared/slideFit'
import { parseWordsOfChrist } from '@shared/textFormatter'
import { normalizeVideoTrim, shouldLoopVideoTime } from '@shared/videoTrim'

interface SlideCanvasProps {
  slide: SlidePayload
  editableLayout?: boolean
  onChangeBoxes?: (refBox: BoxRect, verseBox: BoxRect) => void
  ndiFrameDataUrl?: string | null
  scaleToFit?: boolean
}

export function textStyleCss(st: TextStyle, scale = 1, lineHeight = 1.3): React.CSSProperties {
  const rad = ((st.shadowAngle || 135) * Math.PI) / 180
  const sx = Math.cos(rad) * (st.shadowDepth || 0) * scale
  const sy = Math.sin(rad) * (st.shadowDepth || 0) * scale
  const shadows: string[] = []
  if (st.shadowDepth > 0) {
    shadows.push(`${sx.toFixed(1)}px ${sy.toFixed(1)}px ${(st.shadowDepth * 1.2 * scale).toFixed(1)}px ${argbToCss(st.shadowColor)}`)
  }
  if (st.glowRadius > 0) {
    shadows.push(`0 0 ${(st.glowRadius * scale).toFixed(1)}px ${argbToCss(st.glowColor)}`)
  }
  const wLower = (st.fontWeight || 'Bold').toLowerCase()
  const weight =
    wLower === 'normal' ? 400 : wLower === 'medium' ? 500 : wLower === 'semibold' ? 600 : wLower === 'extrabold' ? 800 : wLower === 'black' ? 900 : 700
  return {
    fontFamily: st.fontFamily || '"Noto Sans Tamil", "Segoe UI", sans-serif',
    fontWeight: weight,
    fontStyle: st.fontStyle === 'Normal' ? 'normal' : (st.fontStyle.toLowerCase() as 'italic' | 'oblique'),
    fontStretch: (st.fontStretch || 'Normal').toLowerCase(),
    color: argbToCss(st.color),
    textAlign: (st.alignH || 'Center').toLowerCase() as React.CSSProperties['textAlign'],
    textDecoration: st.decoration === 'None' ? 'none' : st.decoration === 'LineThrough' ? 'line-through' : st.decoration.toLowerCase(),
    textShadow: shadows.join(', ') || undefined,
    WebkitTextStroke: st.outlineThick > 0 ? `${(st.outlineThick * scale).toFixed(2)}px ${argbToCss(st.outlineColor)}` : undefined,
    paintOrder: 'stroke fill',
    lineHeight,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    textWrap: 'pretty'
  }
}

function buildFilterCss(theme: ThemeConfig): string {
  const e = theme.enhance
  const fx = theme.effects
  const parts: string[] = []
  const b = 1 + e.brightness / 100
  const c = 1 + e.contrast / 100
  const s = 1 + e.saturation / 100
  if (e.brightness !== 0) parts.push(`brightness(${Math.max(0, b).toFixed(2)})`)
  if (e.contrast !== 0) parts.push(`contrast(${Math.max(0, c).toFixed(2)})`)
  if (e.saturation !== 0) parts.push(`saturate(${Math.max(0, s).toFixed(2)})`)
  if (e.gamma !== 0) parts.push(`brightness(${Math.max(0.2, 1 + e.gamma / 200).toFixed(2)})`)
  if (fx.blur > 0) parts.push(`blur(${(fx.blur * 0.25).toFixed(1)}px)`)
  if (fx.sketch > 0) parts.push(`grayscale(${Math.min(1, fx.sketch / 100).toFixed(2)}) contrast(${(1 + fx.sketch / 50).toFixed(2)})`)
  return parts.join(' ') || 'none'
}

function plateCss(plate?: BoxPlateStyle, fallbackPadX = 20, fallbackPadY = 0, resScale = 1): React.CSSProperties {
  if (!plate) {
    return { padding: `${Math.round(fallbackPadY * resScale)}px ${Math.round(fallbackPadX * resScale)}px` }
  }
  return {
    background: plate.background || undefined,
    borderRadius: plate.borderRadius > 0 ? `${Math.round(plate.borderRadius * resScale)}px` : undefined,
    border: plate.borderThick > 0 ? `${Number((plate.borderThick * resScale).toFixed(2))}px solid ${argbToCss(plate.borderColor)}` : undefined,
    padding: `${Math.round(plate.paddingY * resScale)}px ${Math.round(plate.paddingX * resScale)}px`
  }
}

function toMediaSrc(url?: string, fallbackPath?: string): string {
  if (url) return url
  if (!fallbackPath) return ''
  if (fallbackPath.startsWith('http://') || fallbackPath.startsWith('https://')) return fallbackPath
  return ''
}

function highlightMatches(text: string, highlight: string, highlightCss: string): React.ReactNode {
  if (!highlight || !highlight.trim()) return text
  const escaped = highlight.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.map((p, i) =>
    p.toLowerCase() === highlight.trim().toLowerCase() ? (
      <span key={i} style={{ background: highlightCss, borderRadius: 4, padding: '0 4px' }}>{p}</span>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    )
  )
}

function renderStyledText(
  text: string,
  showWoC: boolean | undefined,
  wocStyle: ThemeConfig['wocStyle'] | undefined,
  highlightText: string | undefined,
  highlightColor: string | undefined
): React.ReactNode {
  const hlCss = argbToCss(highlightColor || '#5500FF00')
  const segments = showWoC ? parseWordsOfChrist(text) : [{ text, isWoC: false }]
  return segments.map((seg, idx) =>
    seg.isWoC && wocStyle ? (
      <span
        key={idx}
        style={{
          fontWeight: wocStyle.fontWeight.toLowerCase(),
          fontStyle: wocStyle.fontStyle === 'Normal' ? 'normal' : (wocStyle.fontStyle.toLowerCase() as 'italic' | 'oblique'),
          textDecoration: wocStyle.decoration === 'None' ? undefined : wocStyle.decoration.toLowerCase(),
          color: wocStyle.color ? argbToCss(wocStyle.color) : '#ff9999'
        }}
      >
        {highlightMatches(seg.text, highlightText || '', hlCss)}
      </span>
    ) : (
      <React.Fragment key={idx}>{highlightMatches(seg.text, highlightText || '', hlCss)}</React.Fragment>
    )
  )
}

function fitDomBox(box: HTMLDivElement, inner: HTMLDivElement, minSize: number, maxSize: number): number {
  const cs = getComputedStyle(box)
  const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
  const safeW = Math.max(1, box.clientWidth - padX) + 1
  const safeH = Math.max(1, box.clientHeight - padY)
  if (safeW <= 2 || safeH <= 1) return Math.max(10, Math.floor(minSize))
  const best = binarySearchFontSize(minSize, maxSize, (sz) => {
    inner.style.fontSize = `${sz}px`
    return inner.scrollHeight <= safeH && inner.scrollWidth <= safeW
  })
  inner.style.fontSize = `${best}px`
  return best
}

function AutoFitText({
  text,
  minSize = 16,
  maxSize,
  style,
  resScale = 1,
  lineHeight = 1.2,
  endHyphen,
  dataRole
}: {
  text: string
  minSize?: number
  maxSize: number
  style: TextStyle
  resScale?: number
  lineHeight?: number
  endHyphen?: boolean
  dataRole?: string
}): React.JSX.Element {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [fontSize, setFontSize] = useState(maxSize)
  const [boxVersion, setBoxVersion] = useState(0)

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    let raf = 0
    let alive = true
    const ro = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (alive) setBoxVersion((v) => v + 1)
      })
    })
    ro.observe(box)
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => { if (alive) setBoxVersion((v) => v + 1) })
    }
    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  useLayoutEffect(() => {
    const box = boxRef.current
    const inner = innerRef.current
    if (!box || !inner || box.clientWidth <= 0 || box.clientHeight <= 0) return
    const best = fitDomBox(box, inner, minSize, Math.max(minSize, maxSize))
    setFontSize(best)
  }, [
    text,
    minSize,
    maxSize,
    lineHeight,
    style.fontFamily,
    style.fontWeight,
    style.fontStyle,
    style.fontStretch,
    style.outlineThick,
    style.decoration,
    style.alignH,
    style.alignV,
    endHyphen,
    boxVersion
  ])

  const justify = style.alignH === 'Left' ? 'flex-start' : style.alignH === 'Right' ? 'flex-end' : 'center'
  const align = style.alignV === 'Top' ? 'flex-start' : style.alignV === 'Bottom' ? 'flex-end' : 'center'

  return (
    <div
      ref={boxRef}
      data-role={dataRole}
      data-font-size={fontSize}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        justifyContent: justify,
        alignItems: align,
        overflow: 'hidden',
        boxSizing: 'border-box',
        padding: '0.06em 0.04em 0.1em'
      }}
    >
      <div
        ref={innerRef}
        style={{
          ...textStyleCss(style, resScale, lineHeight),
          fontSize: `${fontSize}px`,
          width: '100%',
          maxWidth: '100%',
          hyphens: endHyphen ? 'none' : 'manual'
        }}
      >
        {text}
      </div>
    </div>
  )
}

function VerseStackAutoFit({
  lines,
  style,
  wocStyle,
  showWoC,
  showVersionTag,
  dualGapPct,
  secondaryScalePct,
  lineHeight,
  resScale = 1,
  isCompactLowerThird,
  highlightText,
  highlightColor,
  endHyphen
}: {
  lines: Array<{ version: string; label: string; text: string }>
  style: TextStyle
  wocStyle: ThemeConfig['wocStyle']
  showWoC: boolean
  showVersionTag: boolean
  dualGapPct: number
  secondaryScalePct: number
  lineHeight: number
  resScale?: number
  isCompactLowerThird: boolean
  highlightText: string
  highlightColor: string
  endHyphen: boolean
}): React.JSX.Element {
  const zoneRef = useRef<HTMLDivElement | null>(null)
  const innerRefs = useRef<Array<HTMLDivElement | null>>([])
  const [sizes, setSizes] = useState<number[]>([])
  const [measuredGapPx, setMeasuredGapPx] = useState(0)
  const [zoneVersion, setZoneVersion] = useState(0)

  const gapPct = useMemo(() => {
    if (lines.length <= 1) return 0
    return isCompactLowerThird
      ? Math.max(0, Math.min(8, dualGapPct * 0.6))
      : Math.max(0, Math.min(18, dualGapPct))
  }, [lines.length, dualGapPct, isCompactLowerThird])

  const renderedContents = useMemo(
    () =>
      lines.map((l) => {
        const prefix = formatTagPrefix(l.label, showVersionTag)
        const fullText = `${prefix}${l.text}`
        return {
          key: `${l.version}:${l.label}`,
          fullText,
          node: renderStyledText(fullText, showWoC, wocStyle, highlightText, highlightColor)
        }
      }),
    [lines, showVersionTag, showWoC, wocStyle, highlightText, highlightColor]
  )

  const sigKey = useMemo(
    () => renderedContents.map((c) => `${c.key}=${c.fullText}`).join('|'),
    [renderedContents]
  )

  useEffect(() => {
    const el = zoneRef.current
    if (!el) return
    let raf = 0
    let alive = true
    const ro = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (alive) setZoneVersion((v) => v + 1)
      })
    })
    ro.observe(el)
    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(() => { if (alive) setZoneVersion((v) => v + 1) })
    }
    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  // Joint-fit binary-search balancer: maximizes Primary & Secondary together inside the full verse zone
  // with exact tight spacing (eliminates dead vertical bands between languages!)
  useLayoutEffect(() => {
    const zone = zoneRef.current
    if (!lines.length || !zone || zone.clientWidth <= 0 || zone.clientHeight <= 0) {
      if (!lines.length) setSizes([])
      return
    }
    const maxCap = Math.max(24, Math.round((style.maxSize || 180) * resScale))
    const minPrimary = Math.round((isCompactLowerThird ? 16 : 20) * resScale)
    const minSecondary = Math.round((isCompactLowerThird ? 14 : 18) * resScale)
    const gapPx = lines.length > 1 ? Math.round((gapPct / 100) * zone.clientHeight) : 0
    const safeW = Math.max(1, zone.clientWidth) + 1
    const safeH = Math.max(1, zone.clientHeight - Math.round(6 * resScale))

    const els = lines.map((_, i) => innerRefs.current[i]).filter((el): el is HTMLDivElement => Boolean(el))
    if (els.length !== lines.length) return

    const fitsAll = (candSizes: number[]) => {
      let totalH = gapPx * (lines.length - 1)
      for (let i = 0; i < els.length; i++) {
        const el = els[i]
        el.style.fontSize = `${candSizes[i]}px`
        totalH += el.scrollHeight
        if (el.scrollWidth > safeW) return false
      }
      return totalH <= safeH
    }

    const baseSizes = computeJointFontSizes(
      lines.length,
      minPrimary,
      minSecondary,
      maxCap,
      secondaryScalePct,
      fitsAll
    )
    const nextSizes = boostSecondaryIntoSlack(baseSizes, maxCap, fitsAll, 1.1)
    for (let i = 0; i < els.length; i++) {
      els[i].style.fontSize = `${nextSizes[i]}px`
    }
    setMeasuredGapPx(gapPx)
    setSizes(nextSizes)
  }, [
    sigKey,
    lines.length,
    gapPct,
    secondaryScalePct,
    lineHeight,
    resScale,
    isCompactLowerThird,
    style.maxSize,
    style.fontFamily,
    style.fontWeight,
    style.fontStyle,
    style.fontStretch,
    style.outlineThick,
    style.decoration,
    style.alignH,
    style.alignV,
    endHyphen,
    zoneVersion
  ])

  const justify = style.alignV === 'Top' ? 'flex-start' : style.alignV === 'Bottom' ? 'flex-end' : 'center'
  const align = style.alignH === 'Left' ? 'flex-start' : style.alignH === 'Right' ? 'flex-end' : 'center'

  return (
    <div
      ref={zoneRef}
      data-role="verse-zone"
      data-gap-pct={gapPct}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: justify,
        alignItems: align,
        gap: `${measuredGapPx}px`
      }}
    >
      {lines.map((l, i) => {
        const fs = sizes[i] ?? (i === 0 ? Math.min(style.maxSize || 180, 96) : Math.min(style.maxSize || 180, 88))
        const role = i === 0 ? 'primary' : i === 1 ? 'secondary' : `extra-${i + 1}`
        return (
          <div
            key={`${l.version}_${i}`}
            ref={(el) => { innerRefs.current[i] = el }}
            data-role="verse-block"
            data-slot={role}
            data-version={l.version}
            data-font-size={fs}
            style={{
              ...textStyleCss(style, resScale, lineHeight),
              fontSize: `${fs}px`,
              width: '100%',
              maxWidth: '100%',
              flexShrink: 0,
              boxSizing: 'border-box',
              padding: '0.06em 0 0.1em',
              hyphens: endHyphen ? 'none' : 'manual'
            }}
          >
            {renderedContents[i]?.node}
          </div>
        )
      })}
    </div>
  )
}

export function SlideCanvas({ slide, editableLayout, onChangeBoxes, ndiFrameDataUrl, scaleToFit = true }: SlideCanvasProps): React.JSX.Element {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [scale, setScale] = useState(0.18)
  const [animClass, setAnimClass] = useState('entered')
  const [mediaErr, setMediaErr] = useState<string | null>(null)
  const [draftBoxes, setDraftBoxes] = useState<{ refBox: BoxRect; verseBox: BoxRect } | null>(null)
  const draftRef = useRef<{ refBox: BoxRect; verseBox: BoxRect } | null>(null)
  const [drag, setDrag] = useState<{
    target: 'ref' | 'verse'
    mode: 'move' | 'resize'
    startX: number
    startY: number
    orig: BoxRect
    baseBoxes: { refBox: BoxRect; verseBox: BoxRect }
  } | null>(null)

  const th = slide.theme
  const canvasW = slide.canvasWidth || 1920
  const canvasH = slide.canvasHeight || 1080
  const resScale = computeCanvasScale(canvasW, canvasH)
  const computedBoxes = computeThemeBoxes(th)
  const boxes = draftBoxes ?? computedBoxes
  const picSrc = toMediaSrc(th.bgPicUrl, th.bgPicPath)
  const vidSrc = toMediaSrc(th.bgVidUrl, th.bgVidPath)

  const lineHeight = slide.aspect.lineHeight || 1.14
  const dualGapPct = typeof slide.aspect.dualGapPct === 'number' ? slide.aspect.dualGapPct : 3.5
  const secondaryScalePct = typeof slide.aspect.secondaryScalePct === 'number' ? slide.aspect.secondaryScalePct : 95
  const showVersionTag = slide.aspect.showVersionTag !== false && !slide.aspect.mergeRefVer

  useEffect(() => {
    setMediaErr(null)
  }, [th.background, picSrc, vidSrc])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.playbackRate = Math.max(0.25, Math.min(4, th.bgVidSpeed || 1))
    if (th.bgVidPaused) {
      el.pause()
      return
    }
    if (el.readyState >= 1 && !el.seeking) {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
      if (dur > 0) {
        const norm = normalizeVideoTrim(th.bgVidStart, th.bgVidEnd, dur)
        if (shouldLoopVideoTime(el.currentTime, norm.start, norm.end, dur)) {
          try { el.currentTime = norm.start } catch {}
        }
      }
    }
    void el.play().catch(() => {})
  }, [th.bgVidSpeed, th.bgVidStart, th.bgVidEnd, th.bgVidPaused, vidSrc])

  // Only run the 60fps trim loop when an explicit start/end trim is configured; untrimmed videos use native <video loop>
  const hasVideoTrim = (th.bgVidStart ?? 0) > 0 || (th.bgVidEnd ?? 0) > 0
  useEffect(() => {
    if (th.background !== 'Video' || !vidSrc || th.bgVidPaused || !hasVideoTrim) return
    let raf = 0
    const tick = () => {
      const el = videoRef.current
      if (el && !el.paused && !el.seeking && el.readyState >= 1) {
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
        if (dur > 0) {
          const norm = normalizeVideoTrim(th.bgVidStart, th.bgVidEnd, dur)
          if (shouldLoopVideoTime(el.currentTime, norm.start, norm.end, dur)) {
            try { el.currentTime = norm.start } catch {}
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [th.background, vidSrc, th.bgVidStart, th.bgVidEnd, th.bgVidPaused, hasVideoTrim])

  useLayoutEffect(() => {
    if (!scaleToFit) {
      setScale(1)
      return
    }
    const el = wrapRef.current
    if (!el) return
    let raf = 0
    const recalc = () => {
      if (el.clientWidth <= 0 || el.clientHeight <= 0) return
      const sx = el.clientWidth / canvasW
      const sy = el.clientHeight / canvasH
      setScale(Math.max(0.05, Math.min(sx, sy)))
    }
    recalc()
    const ro = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(recalc)
    })
    ro.observe(el)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [scaleToFit, canvasW, canvasH])

  const animKey = slide.seq ?? slide.timestamp
  useEffect(() => {
    if (slide.isPreview || !slide.visible || !slide.transitionEffect || slide.transitionEffect === 'None') {
      setAnimClass('entered')
      return
    }
    setAnimClass('entering')
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setAnimClass('entered'))
    })
    const safety = window.setTimeout(() => setAnimClass('entered'), 60)
    return () => {
      cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
      window.clearTimeout(safety)
    }
  }, [animKey, slide.visible, slide.isPreview, slide.transitionEffect])

  // Drag/resize uses local draft state during mousemove; commits once on mouseup (zero IPC/disk thrash)
  useEffect(() => {
    if (!drag) return
    const onMove = (e: MouseEvent) => {
      const dxPct = ((e.clientX - drag.startX) / (canvasW * scale)) * 100
      const dyPct = ((e.clientY - drag.startY) / (canvasH * scale)) * 100
      const updated: BoxRect =
        drag.mode === 'move'
          ? {
              ...drag.orig,
              left: Math.max(0, Math.min(100 - drag.orig.width, drag.orig.left + dxPct)),
              top: Math.max(0, Math.min(100 - drag.orig.height, drag.orig.top + dyPct))
            }
          : {
              ...drag.orig,
              width: Math.max(8, Math.min(100 - drag.orig.left, drag.orig.width + dxPct)),
              height: Math.max(5, Math.min(100 - drag.orig.top, drag.orig.height + dyPct))
            }
      const next = drag.target === 'ref'
        ? { refBox: updated, verseBox: drag.baseBoxes.verseBox }
        : { refBox: drag.baseBoxes.refBox, verseBox: updated }
      draftRef.current = next
      setDraftBoxes(next)
    }
    const onUp = () => {
      const committed = draftRef.current
      draftRef.current = null
      setDraftBoxes(null)
      setDrag(null)
      if (committed && onChangeBoxes) {
        onChangeBoxes(committed.refBox, committed.verseBox)
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [drag, scale, canvasW, canvasH, onChangeBoxes])

  const dur = Math.max(0.05, slide.transitionDuration || 0.35)
  const hidden = !slide.visible
  const bgOpacity = Math.max(0, Math.min(1, 1 - th.effects.transparency / 100))
  const tintOverlay = `rgba(${Math.max(0, th.enhance.red * 2.55)}, ${Math.max(0, th.enhance.green * 2.55)}, ${Math.max(0, th.enhance.blue * 2.55)}, ${Math.min(0.45, Math.max(Math.abs(th.enhance.red), Math.abs(th.enhance.green), Math.abs(th.enhance.blue)) / 220)})`

  // Transition transform & clip-path (incl. Wipe)
  let trTransform = 'none'
  let trFilter = 'none'
  let trClipPath = 'inset(0 0% 0 0)'
  if (animClass === 'entering') {
    switch (slide.transitionEffect) {
      case 'SlideLeft': trTransform = 'translateX(120px)'; break
      case 'SlideRight': trTransform = 'translateX(-120px)'; break
      case 'SlideUp': trTransform = 'translateY(80px)'; break
      case 'SlideDown': trTransform = 'translateY(-80px)'; break
      case 'Zoom': trTransform = 'scale(0.86)'; break
      case 'Stretch': trTransform = 'scaleX(0.65) scaleY(1.1)'; break
      case 'FlipX': trTransform = 'perspective(1200px) rotateX(60deg)'; break
      case 'FlipY': trTransform = 'perspective(1200px) rotateY(60deg)'; break
      case 'Ripple': trTransform = 'scale(1.08)'; break
      case 'Blur': trFilter = 'blur(14px)'; break
      case 'Wipe': trClipPath = 'inset(0 100% 0 0)'; break
      default: break
    }
  }

  const displayLines = slide.scriptureLines.length
    ? slide.scriptureLines
    : editableLayout
      ? [{ version: 'PREVIEW', label: 'KJV', text: 'Scripture Text' }]
      : []
  const refPlateStyle = plateCss(th.refBoxStyle, 8, 0, resScale)
  const versePlateStyle = plateCss(th.verseBoxStyle, 8, 0, resScale)

  return (
    <div
      ref={wrapRef}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'transparent'
      }}
    >
      <div
        style={{
          width: canvasW,
          height: canvasH,
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
          position: 'relative',
          overflow: 'hidden',
          border: th.bgBorderThick > 0 ? `${Number((th.bgBorderThick * resScale).toFixed(2))}px solid ${argbToCss(th.bgBorderColor)}` : undefined,
          borderRadius: th.bgBorderRadius > 0 ? `${Math.round(th.bgBorderRadius * resScale)}px` : undefined,
          // Never dip the background layer toward black during verse advances; only hide when !visible.
          opacity: hidden ? 0 : 1,
          transition: `opacity ${dur}s ease`,
          flexShrink: 0
        }}
      >
        {/* Background Layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: bgOpacity,
            filter: buildFilterCss(th),
            background:
              th.background === 'Color'
                ? argbToCss(th.bgColor)
                : th.background === 'Animation'
                  ? `linear-gradient(125deg, ${argbToCss(th.bgAniColor1)}, ${argbToCss(th.bgAniColor2)}, ${argbToCss(th.bgAniColor3)}, ${argbToCss(th.bgAniColor4)})`
                  : 'transparent',
            backgroundSize: th.background === 'Animation' ? '300% 300%' : undefined,
            animation: th.background === 'Animation' && th.bgAniSpeed > 0 ? `bs-grad-shift ${Math.max(3, 28 - th.bgAniSpeed)}s ease infinite` : undefined
          }}
        >
          {th.background === 'Picture' && picSrc && (
            <img
              src={picSrc}
              alt=""
              onError={() => setMediaErr('Image failed to load')}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          )}
          {th.background === 'Video' && vidSrc && (
            <video
              key={vidSrc}
              ref={videoRef}
              src={vidSrc}
              autoPlay={!th.bgVidPaused}
              loop={!hasVideoTrim}
              muted
              playsInline
              onLoadedMetadata={(e) => {
                const el = e.currentTarget
                el.playbackRate = Math.max(0.25, Math.min(4, th.bgVidSpeed || 1))
                const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
                if (dur > 0) {
                  const norm = normalizeVideoTrim(th.bgVidStart, th.bgVidEnd, dur)
                  try { el.currentTime = norm.start } catch {}
                }
                if (th.bgVidPaused) el.pause()
                else void el.play().catch(() => {})
              }}
              onTimeUpdate={(e) => {
                const el = e.currentTarget
                const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
                if (!dur || el.paused || el.seeking || th.bgVidPaused) return
                const norm = normalizeVideoTrim(th.bgVidStart, th.bgVidEnd, dur)
                if (shouldLoopVideoTime(el.currentTime, norm.start, norm.end, dur)) {
                  try { el.currentTime = norm.start } catch {}
                }
              }}
              onEnded={(e) => {
                if (th.bgVidPaused) return
                const el = e.currentTarget
                const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
                if (dur > 0) {
                  const norm = normalizeVideoTrim(th.bgVidStart, th.bgVidEnd, dur)
                  try { el.currentTime = norm.start } catch {}
                }
                void el.play().catch(() => {})
              }}
              onError={() => setMediaErr('Video failed to play (try re-uploading to auto-transcode)')}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          )}
          {th.background === 'NDI' && ndiFrameDataUrl && (
            <img src={ndiFrameDataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          )}
        </div>

        {/* Media error badge */}
        {mediaErr && (
          <div style={{ position: 'absolute', top: 20, right: 20, background: 'rgba(185,28,28,0.9)', color: '#fff', padding: '10px 18px', borderRadius: 10, fontSize: 24, fontWeight: 700, zIndex: 20 }}>
            {mediaErr}
          </div>
        )}

        {/* RGB Enhance Tint */}
        {(th.enhance.red !== 0 || th.enhance.green !== 0 || th.enhance.blue !== 0) && (
          <div style={{ position: 'absolute', inset: 0, background: tintOverlay, mixBlendMode: 'overlay', pointerEvents: 'none' }} />
        )}

        {/* Vignette Effect */}
        {th.effects.vignette > 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background: `radial-gradient(ellipse at center, transparent ${Math.max(15, 70 - th.effects.vignette * 0.5)}%, rgba(0,0,0,${(th.effects.vignette / 100).toFixed(2)}) 100%)`
            }}
          />
        )}

        {/* Text Layer */}
        {!slide.blankOnly && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              opacity: animClass === 'entering' && slide.transitionEffect === 'Fade' ? 0.2 : 1,
              transform: trTransform,
              filter: trFilter,
              clipPath: trClipPath,
              transition: `opacity ${dur}s ease, transform ${dur}s ease, filter ${dur}s ease, clip-path ${dur}s ease`
            }}
          >
            {/* Top Reference Header */}
            {(slide.referenceText || editableLayout) && (
              <div
                onMouseDown={(e) => {
                  if (!editableLayout) return
                  e.stopPropagation()
                  const base = { refBox: { ...boxes.refBox }, verseBox: { ...boxes.verseBox } }
                  draftRef.current = base
                  setDrag({ target: 'ref', mode: 'move', startX: e.clientX, startY: e.clientY, orig: { ...base.refBox }, baseBoxes: base })
                }}
                style={{
                  position: 'absolute',
                  left: `${boxes.refBox.left}%`,
                  top: `${boxes.refBox.top}%`,
                  width: `${boxes.refBox.width}%`,
                  height: `${boxes.refBox.height}%`,
                  boxSizing: 'border-box',
                  ...refPlateStyle,
                  border: editableLayout ? '3px dashed #38bdf8' : refPlateStyle.border,
                  cursor: editableLayout ? 'move' : undefined
                }}
              >
                <AutoFitText
                  text={slide.referenceText || 'Reference'}
                  minSize={Math.round(18 * resScale)}
                  maxSize={Math.round(th.refStyle.maxSize * resScale)}
                  style={th.refStyle}
                  resScale={resScale}
                  lineHeight={1.2}
                  endHyphen={slide.aspect.endHyphen}
                  dataRole="ref-header"
                />
                {editableLayout && (
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation()
                      const base = { refBox: { ...boxes.refBox }, verseBox: { ...boxes.verseBox } }
                      draftRef.current = base
                      setDrag({ target: 'ref', mode: 'resize', startX: e.clientX, startY: e.clientY, orig: { ...base.refBox }, baseBoxes: base })
                    }}
                    style={{ position: 'absolute', right: -6, bottom: -6, width: 22, height: 22, background: '#38bdf8', cursor: 'nwse-resize', borderRadius: 4 }}
                  />
                )}
              </div>
            )}

            {/* Verse Zone (Single expands 100%, Dual has Primary / Guaranteed Gap / Secondary) */}
            <div
              onMouseDown={(e) => {
                if (!editableLayout) return
                e.stopPropagation()
                const base = { refBox: { ...boxes.refBox }, verseBox: { ...boxes.verseBox } }
                draftRef.current = base
                setDrag({ target: 'verse', mode: 'move', startX: e.clientX, startY: e.clientY, orig: { ...base.verseBox }, baseBoxes: base })
              }}
              style={{
                position: 'absolute',
                left: `${boxes.verseBox.left}%`,
                top: `${boxes.verseBox.top}%`,
                width: `${boxes.verseBox.width}%`,
                height: `${boxes.verseBox.height}%`,
                boxSizing: 'border-box',
                ...versePlateStyle,
                border: editableLayout ? '3px dashed #fbbf24' : versePlateStyle.border,
                cursor: editableLayout ? 'move' : undefined
              }}
            >
              <VerseStackAutoFit
                lines={displayLines}
                style={th.verseStyle}
                wocStyle={th.wocStyle}
                showWoC={slide.aspect.wordsOfChrist}
                showVersionTag={showVersionTag}
                dualGapPct={dualGapPct}
                secondaryScalePct={secondaryScalePct}
                lineHeight={lineHeight}
                resScale={resScale}
                isCompactLowerThird={Boolean(th.isLowerThird)}
                highlightText={slide.highlightText}
                highlightColor={slide.aspect.highlightColor}
                endHyphen={slide.aspect.endHyphen}
              />
              {editableLayout && (
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    const base = { refBox: { ...boxes.refBox }, verseBox: { ...boxes.verseBox } }
                    draftRef.current = base
                    setDrag({ target: 'verse', mode: 'resize', startX: e.clientX, startY: e.clientY, orig: { ...base.verseBox }, baseBoxes: base })
                  }}
                  style={{ position: 'absolute', right: -6, bottom: -6, width: 22, height: 22, background: '#fbbf24', cursor: 'nwse-resize', borderRadius: 4 }}
                />
              )}
            </div>

            {/* Copyright Notice Overlay */}
            {slide.showCopyright && slide.copyright.duration > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: `${slide.copyright.box.left}%`,
                  top: `${slide.copyright.box.top}%`,
                  width: `${slide.copyright.box.width}%`,
                  height: `${slide.copyright.box.height}%`,
                  boxSizing: 'border-box'
                }}
              >
                <AutoFitText
                  text={slide.copyrightText || slide.scriptureLines[0]?.version || ''}
                  minSize={Math.round(10 * resScale)}
                  maxSize={Math.round(slide.copyright.style.maxSize * resScale)}
                  style={slide.copyright.style}
                  resScale={resScale}
                  lineHeight={1.2}
                  endHyphen={slide.aspect.endHyphen}
                  dataRole="copyright"
                />
              </div>
            )}
          </div>
        )}

        {/* AutoPlay Progress Line */}
        {slide.progressRatio !== undefined && (slide.progressLineWidth ?? 0) > 0 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              bottom: 0,
              height: `${slide.progressLineWidth}px`,
              width: `${Math.max(0, Math.min(100, slide.progressRatio * 100))}%`,
              background: argbToCss(slide.progressLineColor || '#8838BDF8')
            }}
          />
        )}
      </div>
    </div>
  )
}
