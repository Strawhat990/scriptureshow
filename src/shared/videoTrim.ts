/**
 * Pure helpers for non-destructive background video timeframe trimming & bounded looping.
 */

export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const ss = String(secs).padStart(2, '0')
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${ss}`
  }
  return `${mins}:${ss}`
}

export interface VideoTrimBounds {
  start: number
  end: number
  clipDuration: number
}

/**
 * Safely clamps [start, end] inside [0, duration] and guarantees start < end whenever duration allows.
 */
export function normalizeVideoTrim(
  rawStart: number | undefined,
  rawEnd: number | undefined,
  duration: number,
  minGap = 0.5
): VideoTrimBounds {
  const dur = Number.isFinite(duration) && duration > 0 ? duration : 0
  if (dur <= 0) {
    const s = Math.max(0, Number.isFinite(rawStart) ? (rawStart as number) : 0)
    const e = rawEnd !== undefined && Number.isFinite(rawEnd) && rawEnd > s ? rawEnd : s
    return { start: Number(s.toFixed(2)), end: Number(e.toFixed(2)), clipDuration: Number(Math.max(0, e - s).toFixed(2)) }
  }
  const gap = Math.min(minGap, dur * 0.5)
  const maxStart = Math.max(0, dur - gap)
  const s = Math.max(0, Math.min(maxStart, Number.isFinite(rawStart) ? (rawStart as number) : 0))
  const defaultEnd = dur
  const rawE = rawEnd !== undefined && Number.isFinite(rawEnd) && rawEnd > 0 ? rawEnd : defaultEnd
  const e = Math.max(Math.min(dur, s + gap), Math.min(dur, rawE))
  return {
    start: Number(s.toFixed(2)),
    end: Number(e.toFixed(2)),
    clipDuration: Number(Math.max(0, e - s).toFixed(2))
  }
}

/**
 * Returns true when a playing video should seek back to `start` to remain strictly inside [start, end].
 */
export function shouldLoopVideoTime(
  currentTime: number,
  start: number,
  end: number,
  duration: number
): boolean {
  if (!Number.isFinite(currentTime) || duration <= 0) return false
  if (end <= start) return false
  if (currentTime >= end - 0.04) return true
  if (currentTime < start - 0.25) return true
  return false
}
