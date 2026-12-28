import type { DisplayAspectMode, DisplayConfig, DisplayCoverage, ScreenInfo } from './types'

export interface DisplayLike {
  id: number
  label?: string
  bounds: { x: number; y: number; width: number; height: number }
  workArea?: { x: number; y: number; width: number; height: number }
  scaleFactor?: number
  internal?: boolean
  displayFrequency?: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type OutputResolutionMode = 'auto' | '1080p' | '1440p'

export const ASPECT_MODE_OPTIONS: Array<{ value: DisplayAspectMode; label: string }> = [
  { value: 'auto', label: 'Auto (Match Screen)' },
  { value: '16:9', label: '16:9 (Widescreen)' },
  { value: '16:10', label: '16:10' },
  { value: '4:3', label: '4:3 (Standard)' },
  { value: '5:4', label: '5:4' },
  { value: '21:9', label: '21:9 (Ultrawide)' },
  { value: '9:16', label: '9:16 (Portrait)' }
]

export const OUTPUT_RESOLUTION_OPTIONS: Array<{ value: OutputResolutionMode; label: string }> = [
  { value: 'auto', label: 'Auto (1080p / 1440p)' },
  { value: '1080p', label: '1080p (Full HD)' },
  { value: '1440p', label: '1440p (2K QHD)' }
]

export const UI_SCALE_OPTIONS: Array<{ label: string; mode: 'auto' | 'manual'; pct: number }> = [
  { label: 'Auto (Match Screen)', mode: 'auto', pct: 100 },
  { label: '90%', mode: 'manual', pct: 90 },
  { label: '100%', mode: 'manual', pct: 100 },
  { label: '110%', mode: 'manual', pct: 110 },
  { label: '120%', mode: 'manual', pct: 120 },
  { label: '135%', mode: 'manual', pct: 135 },
  { label: '150%', mode: 'manual', pct: 150 }
]

const PRESET_RATIO: Record<Exclude<DisplayAspectMode, 'auto'>, number> = {
  '16:9': 16 / 9,
  '16:10': 16 / 10,
  '4:3': 4 / 3,
  '5:4': 5 / 4,
  '21:9': 2560 / 1080,
  '9:16': 9 / 16
}

const KNOWN_RATIOS: Array<{ ratio: number; label: string }> = [
  { ratio: 16 / 9, label: '16:9' },
  { ratio: 16 / 10, label: '16:10' },
  { ratio: 4 / 3, label: '4:3' },
  { ratio: 5 / 4, label: '5:4' },
  { ratio: 3 / 2, label: '3:2' },
  { ratio: 21 / 9, label: '21:9' },
  { ratio: 64 / 27, label: '21:9' },
  { ratio: 32 / 9, label: '32:9' },
  { ratio: 9 / 16, label: '9:16' },
  { ratio: 10 / 16, label: '10:16' },
  { ratio: 3 / 4, label: '3:4' },
  { ratio: 1, label: '1:1' }
]

function evenInt(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a))
  let y = Math.abs(Math.round(b))
  while (y !== 0) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

/**
 * Formats a width × height pair into a human-friendly aspect ratio label (e.g. "16:9", "4:3").
 */
export function formatAspectLabel(w: number, h: number): string {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return '16:9'
  const r = w / h
  for (const known of KNOWN_RATIOS) {
    if (Math.abs(r - known.ratio) / known.ratio <= 0.03) {
      return known.label
    }
  }
  const d = gcd(w, h)
  const rw = Math.round(w / d)
  const rh = Math.round(h / d)
  if (rw <= 40 && rh <= 40) return `${rw}:${rh}`
  return `${r.toFixed(2)}:1`
}

/**
 * Builds an enriched ScreenInfo with native physical pixels, DPI %, aspect ratio, and unique label.
 */
export function buildScreenInfo(d: DisplayLike, index: number, primaryId: number): ScreenInfo {
  const sf = Number.isFinite(d.scaleFactor) && (d.scaleFactor ?? 0) > 0 ? d.scaleFactor! : 1
  const physW = Math.round(d.bounds.width * sf)
  const physH = Math.round(d.bounds.height * sf)
  const aspectLabel = formatAspectLabel(physW, physH)
  const primary = d.id === primaryId
  const scalePct = Math.round(sf * 100)
  const hwLabel = (d.label || '').trim()
  let label = `Monitor ${index + 1}${primary ? ' (Primary)' : ''} — ${physW}×${physH} (${aspectLabel})${scalePct !== 100 ? ` @ ${scalePct}%` : ''}`
  if (hwLabel && !hwLabel.toLowerCase().startsWith(`monitor ${index + 1}`)) {
    label += ` · ${hwLabel}`
  }
  return {
    index,
    id: d.id,
    label,
    bounds: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height },
    primary,
    physicalSize: { width: physW, height: physH },
    scaleFactor: sf,
    aspectLabel,
    internal: Boolean(d.internal),
    frequency: d.displayFrequency
  }
}

/**
 * Resolves the target display stably:
 * 1. Matches explicit screenId (survives Windows display reordering / hot-plug)
 * 2. Else clamps explicit screenIndex (never treats index 0 as falsy!)
 * 3. Else falls back to primary (or index 0).
 */
export function resolveTargetDisplay<T extends { id: number }>(
  cfg: Pick<DisplayConfig, 'screenId' | 'screenIndex'>,
  displays: T[],
  primaryId?: number
): { display: T | undefined; index: number } {
  if (!displays.length) return { display: undefined, index: 0 }
  if (typeof cfg.screenId === 'number') {
    const byIdIdx = displays.findIndex((d) => d.id === cfg.screenId)
    if (byIdIdx >= 0) return { display: displays[byIdIdx], index: byIdIdx }
  }
  if (typeof cfg.screenIndex === 'number' && Number.isFinite(cfg.screenIndex) && cfg.screenIndex >= 0) {
    if (cfg.screenIndex < displays.length) {
      return { display: displays[cfg.screenIndex], index: cfg.screenIndex }
    }
    return { display: displays[displays.length - 1], index: displays.length - 1 }
  }
  if (typeof primaryId === 'number') {
    const pIdx = displays.findIndex((d) => d.id === primaryId)
    if (pIdx >= 0) return { display: displays[pIdx], index: pIdx }
  }
  return { display: displays[0], index: 0 }
}

/**
 * Determines base short-edge resolution (1080 or 1440) for crisp output without overloading GPU on 4K/8K.
 */
function pickBaseEdge(
  srcW: number,
  srcH: number,
  outputResolution?: OutputResolutionMode
): 1080 | 1440 {
  if (outputResolution === '1080p') return 1080
  if (outputResolution === '1440p') return 1440
  const shortEdge = Math.min(srcW, srcH)
  return shortEdge >= 1300 ? 1440 : 1080
}

/**
 * Computes effective slide canvas dimensions with native 1080p/1440p sharpness and auto-detected aspect ratio.
 * - Uses targetPhysicalSize (when provided) so 2560×1440 screens at 125%/150% DPI still output crisp 1440p.
 * - Explicit presets respect outputResolution (1080p vs 1440p).
 * - 'auto' matches target display/sub-window native aspect ratio across physical, NDI, OBS, and Data PNG outputs.
 * - Always returns even integer dimensions for video/NDI encoder compatibility.
 */
export function computeCanvasSize(
  aspectMode: DisplayAspectMode | undefined,
  targetBounds: { width: number; height: number } | undefined,
  coverage: DisplayCoverage | undefined,
  opts?: {
    forBroadcast?: boolean
    lockBroadcast16x9?: boolean
    isLowerThirdTheme?: boolean
    customSize?: { width: number; height: number }
    targetPhysicalSize?: { width: number; height: number }
    outputResolution?: OutputResolutionMode
  }
): { width: number; height: number } {
  const srcW =
    opts?.targetPhysicalSize && opts.targetPhysicalSize.width > 0
      ? opts.targetPhysicalSize.width
      : targetBounds?.width || 1920
  const srcH =
    opts?.targetPhysicalSize && opts.targetPhysicalSize.height > 0
      ? opts.targetPhysicalSize.height
      : targetBounds?.height || 1080

  const baseEdge = pickBaseEdge(srcW, srcH, opts?.outputResolution)

  if (aspectMode && aspectMode !== 'auto') {
    const pRatio = PRESET_RATIO[aspectMode]
    if (pRatio >= 1) {
      return { width: evenInt(baseEdge * pRatio), height: baseEdge }
    }
    return { width: baseEdge, height: evenInt(baseEdge / pRatio) }
  }

  if (opts?.forBroadcast && opts?.lockBroadcast16x9) {
    return { width: evenInt((baseEdge * 16) / 9), height: baseEdge }
  }

  let w = srcW
  let h = srcH

  if (coverage === 'Left Half' || coverage === 'Right Half') {
    w = Math.max(1, Math.round(w * 0.5))
  } else if (coverage === 'Custom' && opts?.customSize && opts.customSize.width > 0 && opts.customSize.height > 0) {
    w = opts.customSize.width
    h = opts.customSize.height
  } else if ((coverage === 'Lower Third' || coverage === 'Upper Third') && !opts?.isLowerThirdTheme) {
    h = Math.max(1, Math.round(h * 0.34))
  }

  if (w <= 0 || h <= 0) return { width: evenInt((baseEdge * 16) / 9), height: baseEdge }
  const ratio = w / h
  // Snap near-16:9 screens (e.g. 1536×864, 1366×768, 2560×1440) to exact 1920×1080 or 2560×1440
  if (Math.abs(ratio - 16 / 9) / (16 / 9) <= 0.025) {
    return baseEdge === 1440 ? { width: 2560, height: 1440 } : { width: 1920, height: 1080 }
  }
  if (ratio >= 1) {
    return { width: Math.max(320, evenInt(baseEdge * ratio)), height: baseEdge }
  }
  return { width: baseEdge, height: Math.max(320, evenInt(baseEdge / ratio)) }
}

/**
 * Resolution multiplier relative to 1080p baseline so text, outlines, shadows, borders, and paddings
 * keep identical visual proportions on 1080p, 1440p, 4:3, 16:10, 21:9, and portrait 9:16 canvases.
 */
export function computeCanvasScale(canvasWidth: number, canvasHeight: number): number {
  if (!Number.isFinite(canvasWidth) || !Number.isFinite(canvasHeight) || canvasWidth <= 0 || canvasHeight <= 0) {
    return 1
  }
  const ratio = canvasWidth / canvasHeight
  const raw = ratio >= 1 ? canvasHeight / 1080 : canvasWidth / 1080
  return Math.max(0.5, Math.min(2.5, Number(raw.toFixed(4))))
}

/**
 * Computes comfortable operator UI zoom factor from the active monitor's logical workArea dimensions.
 * - 1280×720 / 1366×768 laptops -> 0.95 (extra vertical breathing room)
 * - 1920×1080 @ 100%/125%, 2560×1440 @ 125%-150% -> 1.0
 * - 2560×1440 @ 100% -> 1.15 (crisp, legible controls without tiny 10px text)
 * - 4K @ 100% -> 1.3
 */
export function computeAutoUiScale(workAreaWidth: number, workAreaHeight: number): number {
  if (!Number.isFinite(workAreaWidth) || !Number.isFinite(workAreaHeight)) return 1
  if (workAreaWidth <= 1366 || workAreaHeight <= 740) return 0.95
  if (workAreaWidth <= 2050) return 1.0
  if (workAreaWidth <= 2800) return 1.15
  return 1.3
}

function overlapArea(a: Rect, b: Rect): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return xOverlap * yOverlap
}

/**
 * Clamps saved main-window bounds safely into the nearest connected display's workArea
 * (handles unplugged 2560×1440 monitors, resolution changes, and smart first-launch sizing).
 */
export function clampWindowBoundsToDisplays(
  saved: { width?: number; height?: number; x?: number; y?: number; isMaximized?: boolean } | undefined,
  displays: Array<{ id: number; workArea: Rect }>,
  primaryWorkArea: Rect
): { x: number; y: number; width: number; height: number; isMaximized: boolean } {
  const pickWa = (): Rect => {
    if (!displays.length || saved?.x === undefined || saved?.y === undefined) return primaryWorkArea
    const probe: Rect = {
      x: saved.x,
      y: saved.y,
      width: Math.max(320, saved.width || 1400),
      height: Math.max(240, saved.height || 780)
    }
    let best = primaryWorkArea
    let bestArea = 0
    for (const d of displays) {
      const area = overlapArea(probe, d.workArea)
      if (area > bestArea) {
        bestArea = area
        best = d.workArea
      }
    }
    return best
  }

  const wa = pickWa()
  const isFirstLaunch = saved?.x === undefined || saved?.y === undefined
  const minW = Math.min(1024, wa.width)
  const minH = Math.min(640, wa.height)

  if (isFirstLaunch) {
    const targetW = wa.width >= 1900 ? Math.round(wa.width * 0.92) : Math.min(1400, wa.width)
    const targetH = wa.height >= 1000 ? Math.round(wa.height * 0.92) : Math.min(780, wa.height)
    const w = Math.max(minW, Math.min(wa.width, targetW))
    const h = Math.max(minH, Math.min(wa.height, targetH))
    const x = wa.x + Math.max(0, Math.round((wa.width - w) / 2))
    const y = wa.y + Math.max(0, Math.round((wa.height - h) / 2))
    const isMax = saved?.isMaximized ?? wa.width >= 1900
    return { x, y, width: w, height: h, isMaximized: Boolean(isMax) }
  }

  const w = Math.max(minW, Math.min(wa.width, saved?.width || 1400))
  const h = Math.max(minH, Math.min(wa.height, saved?.height || 780))
  const x = Math.max(wa.x, Math.min(wa.x + wa.width - w, saved!.x!))
  const y = Math.max(wa.y, Math.min(wa.y + wa.height - h, saved!.y!))
  return { x, y, width: w, height: h, isMaximized: Boolean(saved?.isMaximized) }
}

/**
 * Fits a canvas rectangle (canvasW × canvasH) cleanly inside a container (containerW × containerH)
 * preserving exact aspect ratio without overflowing width or height.
 */
export function fitRectInContainer(
  containerW: number,
  containerH: number,
  canvasW: number,
  canvasH: number
): { width: number; height: number } {
  if (containerW <= 0 || containerH <= 0 || canvasW <= 0 || canvasH <= 0) {
    return { width: 0, height: 0 }
  }
  const scale = Math.min(containerW / canvasW, containerH / canvasH)
  return {
    width: Math.max(1, Math.floor(canvasW * scale)),
    height: Math.max(1, Math.floor(canvasH * scale))
  }
}
