import type { DisplayAspectMode, DisplayConfig, DisplayCoverage, ScreenInfo } from './types'

export interface DisplayLike {
  id: number
  label?: string
  bounds: { x: number; y: number; width: number; height: number }
  scaleFactor?: number
  internal?: boolean
  displayFrequency?: number
}

export const ASPECT_MODE_OPTIONS: Array<{ value: DisplayAspectMode; label: string }> = [
  { value: 'auto', label: 'Auto (Match Screen)' },
  { value: '16:9', label: '16:9 (1920×1080)' },
  { value: '16:10', label: '16:10 (1920×1200)' },
  { value: '4:3', label: '4:3 (1440×1080)' },
  { value: '5:4', label: '5:4 (1350×1080)' },
  { value: '21:9', label: '21:9 (2560×1080)' },
  { value: '9:16', label: '9:16 (1080×1920 Portrait)' }
]

const PRESET_CANVAS: Record<Exclude<DisplayAspectMode, 'auto'>, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '16:10': { width: 1920, height: 1200 },
  '4:3': { width: 1440, height: 1080 },
  '5:4': { width: 1350, height: 1080 },
  '21:9': { width: 2560, height: 1080 },
  '9:16': { width: 1080, height: 1920 }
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
 * Computes effective slide canvas dimensions (preserving font maxSize proportionality via 1080 short-ish edge).
 * - Explicit preset overrides both physical and NDI/OBS outputs.
 * - 'auto' uses 1920×1080 for NDI/OBS broadcast compatibility.
 * - 'auto' for physical outputs matches target screen/sub-window native aspect ratio with zero letterboxing.
 */
export function computeCanvasSize(
  aspectMode: DisplayAspectMode | undefined,
  targetBounds: { width: number; height: number } | undefined,
  coverage: DisplayCoverage | undefined,
  opts?: { forBroadcast?: boolean; isLowerThirdTheme?: boolean; customSize?: { width: number; height: number } }
): { width: number; height: number } {
  if (aspectMode && aspectMode !== 'auto') {
    return { ...PRESET_CANVAS[aspectMode] }
  }
  if (opts?.forBroadcast) {
    return { width: 1920, height: 1080 }
  }

  let w = targetBounds?.width || 1920
  let h = targetBounds?.height || 1080

  if (coverage === 'Left Half' || coverage === 'Right Half') {
    w = Math.max(1, Math.round(w * 0.5))
  } else if (coverage === 'Custom' && opts?.customSize && opts.customSize.width > 0 && opts.customSize.height > 0) {
    w = opts.customSize.width
    h = opts.customSize.height
  } else if ((coverage === 'Lower Third' || coverage === 'Upper Third') && !opts?.isLowerThirdTheme) {
    h = Math.max(1, Math.round(h * 0.34))
  }

  if (w <= 0 || h <= 0) return { width: 1920, height: 1080 }
  const ratio = w / h
  // Snap near-16:9 screens (e.g. 1536×864, 1366×768) to exact 1920×1080
  if (Math.abs(ratio - 16 / 9) / (16 / 9) <= 0.025) {
    return { width: 1920, height: 1080 }
  }
  if (ratio >= 1) {
    return { width: Math.max(320, Math.round(1080 * ratio)), height: 1080 }
  }
  return { width: 1080, height: Math.max(320, Math.round(1080 / ratio)) }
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
