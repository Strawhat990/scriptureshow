import { describe, expect, it } from 'vitest'
import {
  buildScreenInfo,
  clampWindowBoundsToDisplays,
  computeAutoUiScale,
  computeCanvasScale,
  computeCanvasSize,
  fitRectInContainer,
  formatAspectLabel,
  resolveTargetDisplay
} from '../src/shared/displayUtils'

describe('displayUtils', () => {
  it('formats common and custom aspect ratios accurately', () => {
    expect(formatAspectLabel(1920, 1080)).toBe('16:9')
    expect(formatAspectLabel(2560, 1440)).toBe('16:9')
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
    expect(resolveTargetDisplay({ screenId: 101, screenIndex: 0 }, displays, 101)).toEqual({
      display: displays[1],
      index: 1
    })
    expect(resolveTargetDisplay({ screenIndex: 0 }, displays, 101)).toEqual({
      display: displays[0],
      index: 0
    })
    expect(resolveTargetDisplay({ screenId: 999, screenIndex: 5 }, displays, 101)).toEqual({
      display: displays[1],
      index: 1
    })
    expect(resolveTargetDisplay({ screenIndex: 1 }, [{ id: 101 }], 101)).toEqual({
      display: { id: 101 },
      index: 0
    })
  })

  it('computes native 1080p/1440p canvas sizes and auto-matches aspect ratio across physical & broadcast', () => {
    // 1920×1080 @ 100% & 125% DPI -> exact 1920×1080
    expect(computeCanvasSize('auto', { width: 1536, height: 864 }, 'Full Screen')).toEqual({ width: 1920, height: 1080 })
    expect(
      computeCanvasSize('auto', { width: 1536, height: 864 }, 'Full Screen', { targetPhysicalSize: { width: 1920, height: 1080 } })
    ).toEqual({ width: 1920, height: 1080 })

    // 2560×1440 @ 100%, 125%, 150% DPI -> native 2560×1440
    expect(
      computeCanvasSize('auto', { width: 2560, height: 1440 }, 'Full Screen', { targetPhysicalSize: { width: 2560, height: 1440 } })
    ).toEqual({ width: 2560, height: 1440 })
    expect(
      computeCanvasSize('auto', { width: 2048, height: 1152 }, 'Full Screen', { targetPhysicalSize: { width: 2560, height: 1440 } })
    ).toEqual({ width: 2560, height: 1440 })
    expect(
      computeCanvasSize('auto', { width: 1707, height: 960 }, 'Full Screen', { targetPhysicalSize: { width: 2560, height: 1440 } })
    ).toEqual({ width: 2560, height: 1440 })

    // Explicit outputResolution overrides auto
    expect(
      computeCanvasSize('auto', { width: 2560, height: 1440 }, 'Full Screen', {
        targetPhysicalSize: { width: 2560, height: 1440 },
        outputResolution: '1080p'
      })
    ).toEqual({ width: 1920, height: 1080 })
    expect(
      computeCanvasSize('4:3', { width: 2560, height: 1440 }, 'Full Screen', {
        targetPhysicalSize: { width: 2560, height: 1440 },
        outputResolution: '1440p'
      })
    ).toEqual({ width: 1920, height: 1440 })

    // Non-16:9 ratios return exact even-dimensioned canvases
    expect(computeCanvasSize('auto', { width: 1024, height: 768 }, 'Full Screen')).toEqual({ width: 1440, height: 1080 })
    expect(computeCanvasSize('auto', { width: 1920, height: 1200 }, 'Full Screen')).toEqual({ width: 1728, height: 1080 })
    expect(computeCanvasSize('auto', { width: 2560, height: 1080 }, 'Full Screen')).toEqual({ width: 2560, height: 1080 })
    expect(computeCanvasSize('auto', { width: 1080, height: 1920 }, 'Full Screen')).toEqual({ width: 1080, height: 1920 })

    // Broadcast matches target display aspect ratio under auto (default recommended mode)
    expect(computeCanvasSize('auto', { width: 1024, height: 768 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1440,
      height: 1080
    })
    // Opt-in lockBroadcast16x9 keeps 16:9 if caller asks
    expect(
      computeCanvasSize('auto', { width: 1024, height: 768 }, 'Full Screen', { forBroadcast: true, lockBroadcast16x9: true })
    ).toEqual({ width: 1920, height: 1080 })

    // Explicit presets override both physical and broadcast
    expect(computeCanvasSize('4:3', { width: 1920, height: 1080 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1440,
      height: 1080
    })
    expect(computeCanvasSize('9:16', { width: 1920, height: 1080 }, 'Full Screen', { forBroadcast: true })).toEqual({
      width: 1080,
      height: 1920
    })

    // Lower Third & Left Half coverage (even height)
    expect(computeCanvasSize('auto', { width: 1920, height: 1080 }, 'Lower Third', { isLowerThirdTheme: true })).toEqual({
      width: 1920,
      height: 1080
    })
    expect(computeCanvasSize('auto', { width: 1920, height: 1080 }, 'Left Half')).toEqual({
      width: 1080,
      height: 1216
    })
  })

  it('computes proportional resScale across 1080p, 1440p, 4:3, and 9:16', () => {
    expect(computeCanvasScale(1920, 1080)).toBe(1)
    expect(computeCanvasScale(2560, 1440)).toBeCloseTo(1.3333, 3)
    expect(computeCanvasScale(1440, 1080)).toBe(1)
    expect(computeCanvasScale(1080, 1920)).toBe(1)
    expect(computeCanvasScale(1440, 2560)).toBeCloseTo(1.3333, 3)
  })

  it('computes Auto UI scale cleanly across laptop, 1080p, 1440p, and 4K workAreas', () => {
    expect(computeAutoUiScale(1280, 720)).toBe(0.95)
    expect(computeAutoUiScale(1366, 768)).toBe(0.95)
    expect(computeAutoUiScale(1536, 824)).toBe(1.0)
    expect(computeAutoUiScale(1920, 1040)).toBe(1.0)
    expect(computeAutoUiScale(2560, 1400)).toBe(1.15)
    expect(computeAutoUiScale(3840, 2120)).toBe(1.3)
  })

  it('clamps off-screen and first-launch window bounds safely to connected displays', () => {
    const primary = { x: 0, y: 0, width: 1920, height: 1040 }
    const displays = [{ id: 1, workArea: primary }]

    // First launch on 1080p -> maximized, safe 92% restore size
    const first1080 = clampWindowBoundsToDisplays(undefined, displays, primary)
    expect(first1080.isMaximized).toBe(true)
    expect(first1080.width).toBeLessThanOrEqual(1920)
    expect(first1080.height).toBeLessThanOrEqual(1040)

    // Unplugged 2560×1440 secondary screen -> pulled back onto primary safely
    const recovered = clampWindowBoundsToDisplays(
      { x: 2600, y: 100, width: 2400, height: 1350, isMaximized: false },
      displays,
      primary
    )
    expect(recovered.width).toBeLessThanOrEqual(primary.width)
    expect(recovered.height).toBeLessThanOrEqual(primary.height)
    expect(recovered.x).toBeGreaterThanOrEqual(0)
    expect(recovered.x + recovered.width).toBeLessThanOrEqual(primary.width)
    expect(recovered.y + recovered.height).toBeLessThanOrEqual(primary.height)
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
