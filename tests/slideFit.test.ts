import { describe, expect, it } from 'vitest'
import {
  binarySearchFontSize,
  computeBalancedSecondaryCap,
  computeSafeInnerLayout,
  formatTagPrefix
} from '../src/shared/slideFit'

describe('slideFit', () => {
  it('computes single, dual, and multi non-overlapping layout slots', () => {
    const single = computeSafeInnerLayout(1, 7)
    expect(single.slots).toEqual([{ index: 0, topPct: 0, heightPct: 100 }])
    expect(single.gapPct).toBe(0)

    const dual = computeSafeInnerLayout(2, 7)
    expect(dual.slots).toHaveLength(2)
    const [p, s] = dual.slots
    expect(p.topPct).toBe(0)
    expect(s.topPct).toBeGreaterThan(p.topPct + p.heightPct)
    expect(s.topPct - (p.topPct + p.heightPct)).toBeCloseTo(dual.gapPct, 1)
    expect(s.topPct + s.heightPct).toBeCloseTo(100, 1)
    expect(p.heightPct).toBeGreaterThan(s.heightPct)

    const tri = computeSafeInnerLayout(3, 7)
    expect(tri.slots).toHaveLength(3)
    expect(tri.slots[1].topPct).toBeGreaterThan(tri.slots[0].topPct + tri.slots[0].heightPct)
    expect(tri.slots[2].topPct).toBeGreaterThan(tri.slots[1].topPct + tri.slots[1].heightPct)
    expect(tri.slots[2].topPct + tri.slots[2].heightPct).toBeCloseTo(100, 0)
  })

  it('finds exact largest fitting font size with binary search', () => {
    expect(binarySearchFontSize(18, 150, (sz) => sz <= 93)).toBe(93)
    expect(binarySearchFontSize(18, 150, (sz) => sz <= 500)).toBe(150)
    expect(binarySearchFontSize(18, 150, (sz) => sz <= 5)).toBe(18)
  })

  it('caps secondary font size at secondaryScalePct of primary without violating minSize', () => {
    expect(computeBalancedSecondaryCap(100, 150, 88, 18)).toBe(88)
    expect(computeBalancedSecondaryCap(100, 70, 88, 18)).toBe(70)
    expect(computeBalancedSecondaryCap(18, 150, 88, 18)).toBe(18)
  })

  it('formats inline version tag prefixes cleanly', () => {
    expect(formatTagPrefix('TA', true)).toBe('[TA] ')
    expect(formatTagPrefix('KJV', true)).toBe('[KJV] ')
    expect(formatTagPrefix('KJV', false)).toBe('')
    expect(formatTagPrefix('  ', true)).toBe('')
  })
})
