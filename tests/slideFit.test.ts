import { describe, expect, it } from 'vitest'
import {
  binarySearchFontSize,
  boostSecondaryIntoSlack,
  computeBalancedSecondaryCap,
  computeJointFontSizes,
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

  it('jointly maximizes bilingual font sizes inside the full verse zone without overflow', () => {
    // Model a 5-line Tamil primary + 3-line English secondary inside an 880px tall zone with 30px gap
    const zoneH = 880
    const gapPx = 30
    const fits = (sizes: number[]) => {
      const hTa = sizes[0] * 1.14 * 5
      const hEn = sizes[1] * 1.14 * 3
      return hTa + gapPx + hEn <= zoneH
    }
    const [p, s] = computeJointFontSizes(2, 20, 18, 180, 95, fits)
    expect(p).toBeGreaterThan(85) // Way bigger than old 50.5% slot (~72px max!)
    expect(s).toBe(Math.floor(p * 0.95))
    expect(fits([p, s])).toBe(true)
    expect(fits([p + 1, Math.floor((p + 1) * 0.95)])).toBe(false)
  })

  it('respects minPrimary/minSecondary floor for extreme text lengths and handles 3+ languages', () => {
    const floored = computeJointFontSizes(2, 20, 18, 180, 95, () => false)
    expect(floored).toEqual([20, 19]) // floor(20 * 0.95) = 19 (>= minSecondary 18)

    const tri = computeJointFontSizes(3, 20, 18, 180, 90, (sz) => sz[0] <= 70)
    expect(tri).toEqual([70, 63, 63])
  })

  it('boosts secondary into unused slack up to maxBoostRatio without exceeding bounds', () => {
    // Primary fixed at 64, secondary starts at 60, total height fits secondary up to 70 (= floor(64 * 1.1))
    const boosted = boostSecondaryIntoSlack(
      [64, 60],
      180,
      ([p, s]) => p * 1.14 * 6 + s * 1.14 * 3 + 30 <= 850,
      1.1
    )
    expect(boosted[0]).toBe(64)
    expect(boosted[1]).toBe(70)

    // When tight, secondary stays unchanged
    const tight = boostSecondaryIntoSlack(
      [64, 60],
      180,
      ([p, s]) => p === 64 && s <= 60,
      1.1
    )
    expect(tight).toEqual([64, 60])
  })
})
