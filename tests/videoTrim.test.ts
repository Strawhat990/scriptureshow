import { describe, expect, it } from 'vitest'
import { formatMediaTime, normalizeVideoTrim, shouldLoopVideoTime } from '../src/shared/videoTrim'

describe('videoTrim helpers', () => {
  it('formats media timestamps cleanly including hours and invalid input', () => {
    expect(formatMediaTime(0)).toBe('0:00')
    expect(formatMediaTime(5)).toBe('0:05')
    expect(formatMediaTime(15.9)).toBe('0:15')
    expect(formatMediaTime(75)).toBe('1:15')
    expect(formatMediaTime(3661)).toBe('1:01:01')
    expect(formatMediaTime(-5)).toBe('0:00')
    expect(formatMediaTime(Number.NaN)).toBe('0:00')
  })

  it('normalizes [start, end] bounds and prevents start passing end', () => {
    expect(normalizeVideoTrim(undefined, undefined, 30)).toEqual({
      start: 0,
      end: 30,
      clipDuration: 30
    })
    expect(normalizeVideoTrim(5, 15, 30)).toEqual({
      start: 5,
      end: 15,
      clipDuration: 10
    })
    // Start beyond end gets clamped safely behind end (respecting minGap=0.5)
    expect(normalizeVideoTrim(20, 15, 30)).toEqual({
      start: 20,
      end: 20.5,
      clipDuration: 0.5
    })
    // End beyond duration clamped to duration
    expect(normalizeVideoTrim(5, 99, 30)).toEqual({
      start: 5,
      end: 30,
      clipDuration: 25
    })
    // Start past duration clamped to duration - minGap
    expect(normalizeVideoTrim(40, 50, 30)).toEqual({
      start: 29.5,
      end: 30,
      clipDuration: 0.5
    })
    // Short video (< 1s) scales minGap cleanly
    const tiny = normalizeVideoTrim(0, 0.8, 0.8)
    expect(tiny.start).toBe(0)
    expect(tiny.end).toBe(0.8)
    expect(tiny.clipDuration).toBe(0.8)
  })

  it('detects bounded loop boundaries accurately', () => {
    expect(shouldLoopVideoTime(4.9, 5, 15, 30)).toBe(false)
    expect(shouldLoopVideoTime(5.0, 5, 15, 30)).toBe(false)
    expect(shouldLoopVideoTime(10.0, 5, 15, 30)).toBe(false)
    expect(shouldLoopVideoTime(14.97, 5, 15, 30)).toBe(true)
    expect(shouldLoopVideoTime(15.2, 5, 15, 30)).toBe(true)
    // Before start (e.g., fresh load/rewind)
    expect(shouldLoopVideoTime(0.0, 5, 15, 30)).toBe(true)
    // Invalid duration never loops
    expect(shouldLoopVideoTime(15.0, 5, 15, 0)).toBe(false)
  })
})
