import { describe, expect, it } from 'vitest'
import {
  buildScreenInfo,
  computeCanvasSize,
  fitRectInContainer,
  formatAspectLabel,
  resolveTargetDisplay
} from '../src/shared/displayUtils'

describe('displayUtils', () => {
  it('formats common and custom aspect ratios accurately', () => {
    expect(formatAspectLabel(1920, 1080)).toBe('16:9')
    expect(formatAspectLabel(1536, 864)).toBe('16:9')
    expect(formatAspectLabel(1366, 768)).toBe('16:9')
    expect(formatAspectLabel(1920, 1200)).toBe('16:10')
    expect(formatAspectLabel(1024, 768)).toBe('4:3')
    expect(formatAspectLabel(1280, 1024)).toBe('5:4')
    expect(formatAspectLabel(2560, 1080)).toBe('21:9')
    expect(formatAspectLabel(3440, 1440)).toBe('21:9')
    expect(formatAspectLabel(1080, 1920)).toBe('9:16')
    expect(formatAspectLabel(800, 600)).toBe('4:3')
  })

  it('builds ScreenInfo with physical resolution, DPI %, and unique readable labels', () => {
    const s1 = buildScreenInfo(
      { id: 101, label: 'Built-in Display', bounds: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25, internal: true },
      0,
      101
    )
    expect(s1.primary).toBe(true)
    expect(s1.physicalSize).toEqual({ width: 1920, height: 1080 })
    expect(s1.aspectLabel).toBe('16:9')
    expect(s1.label).toContain('Monitor 1 (Primary)')
    expect(s1.label).toContain('1920×1080 (16:9) @ 125%')
    expect(s1.label).toContain('Built-in Display')

    const s2 = buildScreenInfo(
      { id: 202, label: 'EPSON PJ', bounds: { x: 1536, y: 0, width: 1024, height: 768 }, scaleFactor: 1 },
      1,
      101
    )
    expect(s2.primary).toBe(false)
    expect(s2.physicalSize).toEqual({ width: 1024, height: 768 })
    expect(s2.aspectLabel).toBe('4:3')
    expect(s2.label).toContain('Monitor 2 — 1024×768 (4:3) · EPSON PJ')
  })

  it('resolves display targets stably across reorder, disconnect, and index 0', () => {
    const displays = [
      { id: 202, name: 'External' },
      { id: 101, name: 'Primary' }
    ]
    // Explicit screenId beats reordered screenIndex
    expect(resolveTargetDisplay({ screenId: 101, screenIndex: 0 }, displays, 101)).toEqual({
      display: displays[1],
      index: 1
    })
    // Explicit index 0 must NOT be treated as falsy
    expect(resolveTargetDisplay({ screenIndex: 0 }, displays, 101)).toEqual({
      display: displays[0],
      index: 0
    })
    // Disconnected screenId falls back cleanly to clamped screenIndex
    expect(resolveTargetDisplay({ screenId: 999, screenIndex: 5 }, displays, 101)).toEqual({
      display: displays[1],
      index: 1
    })
    // Single-screen fallback when default Display 1 has screenIndex: 1
    expect(resolveTargetDisplay({ screenIndex: 1 }, [{ id: 101 }], 101)).toEqual({
      display: { id: 101 },
      index: 0
    })
  })

  it('computes canvas size cleanly for auto, broadcast, presets, and coverage', () => {
    // 16:9 physical & near-16:9 snap
    expect(computeCanvasSize('auto', { width: 1536, height: 864 }, 'Full Screen')).toEqual({ width: 1920, height: 1080 })
    // 4:3 projector physical auto
    expect(computeCanvasSize('auto', { width: 1024, height: 768 }, 'Full Screen')).toEqual({ width: 1440, height: 1080 })
    // 16:10 monitor physical auto
    expect(computeCanvasSize('auto', { width: 1920, height: 1200 }, 'Full Screen')).toEqual({ width: 1728, height: 1080 })
    // Portrait TV physical auto
    expect(computeCanvasSize('auto', { width: 1080, height: 1920 }, 'Full Screen')).toEqual({ width: 1080, height: 1920 })
    // NDI/OBS stays 1920×1080 under auto even when physical screen is 4:3
    expect(computeCanvasSize('auto', { width: 1024, height: 768 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1920,
      height: 1080
    })
    // Explicit preset overrides both physical and broadcast
    expect(computeCanvasSize('4:3', { width: 1920, height: 1080 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1440,
      height: 1080
    })
    expect(computeCanvasSize('9:16', { width: 1920, height: 1080 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1080,
      height: 1920
    })
    // Lower Third theme preserves full 16:9 ratio; non-LT Lower Third uses 34% height strip
    expect(computeCanvasSize('auto', { width: 1920, height: 1080 }, 'Lower Third', { isLowerThirdTheme: true })).toEqual({
      width: 1920,
      height: 1080
    })
    expect(computeCanvasSize('auto', { width: 1920, height: 1080 }, 'Left Half')).toEqual({
      width: 1080,
      height: 1215
    })
  })

  it('fits aspect-locked frames inside arbitrary containers without overflow', () => {
    const f1 = fitRectInContainer(500, 400, 1920, 1080)
    expect(f1.width).toBeLessThanOrEqual(500)
    expect(f1.height).toBeLessThanOrEqual(400)
    expect(f1.width / f1.height).toBeCloseTo(16 / 9, 1)

    const f2 = fitRectInContainer(500, 200, 1440, 1080)
    expect(f2.height).toBe(200)
    expect(f2.width).toBeLessThanOrEqual(500)
    expect(f2.width / f2.height).toBeCloseTo(4 / 3, 1)

    expect(fitRectInContainer(0, 100, 1920, 1080)).toEqual({ width: 0, height: 0 })
  })
})
