export interface BlockSlot {
  index: number
  topPct: number
  heightPct: number
}

export interface SafeInnerLayout {
  slots: BlockSlot[]
  gapPct: number
}

/**
 * Computes strictly non-overlapping vertical bounding boxes inside the verse zone (0..100%).
 * - 1 line: Primary expands to 100% (no wasted gap).
 * - 2 lines (Dual): Primary (~55%), guaranteed blank gap (~8% of verse zone ≈ 7% of inner safe area), Secondary (remainder ~37%).
 * - 3+ lines: Primary (~50%), blank gap, Secondary zone split evenly across lines 2..N with clean sub-gaps.
 */
export function computeSafeInnerLayout(
  lineCount: number,
  dualGapPct = 7,
  isCompactLowerThird = false
): SafeInnerLayout {
  const count = Math.max(0, Math.floor(lineCount))
  if (count === 0) return { slots: [], gapPct: 0 }
  if (count === 1) {
    return { slots: [{ index: 0, topPct: 0, heightPct: 100 }], gapPct: 0 }
  }

  // Convert inner-frame gap (default 7%) to verse-zone % (~87% of inner frame -> * 1.15, clamped safely)
  const rawGap = isCompactLowerThird
    ? Math.max(0, Math.min(8, dualGapPct * 0.6))
    : Math.max(0, Math.min(18, dualGapPct))
  const gap = Number(rawGap.toFixed(2))

  if (count === 2) {
    const avail = Math.max(20, 100 - gap)
    // Primary ≈ 44/80 = 55% of available; Secondary ≈ 36/80 = 45% of available (matches 44/7/36 inner hierarchy)
    const primaryH = Number((avail * (44 / 80)).toFixed(2))
    const secondaryH = Number((100 - primaryH - gap).toFixed(2))
    return {
      slots: [
        { index: 0, topPct: 0, heightPct: primaryH },
        { index: 1, topPct: Number((primaryH + gap).toFixed(2)), heightPct: secondaryH }
      ],
      gapPct: gap
    }
  }

  // 3+ translations: Primary top half, clear gap, remaining split evenly across lines 2..N
  const subCount = count - 1
  const subGap = isCompactLowerThird ? 1.5 : 2.5
  const primaryH = Number(Math.max(30, Math.min(50, (100 - gap) * 0.48)).toFixed(2))
  const remTop = primaryH + gap
  const remH = Math.max(10, 100 - remTop)
  const totalSubGaps = subGap * (subCount - 1)
  const eachH = Number(((remH - totalSubGaps) / subCount).toFixed(2))
  const slots: BlockSlot[] = [{ index: 0, topPct: 0, heightPct: primaryH }]
  for (let i = 0; i < subCount; i++) {
    slots.push({
      index: i + 1,
      topPct: Number((remTop + i * (eachH + subGap)).toFixed(2)),
      heightPct: Math.max(4, eachH)
    })
  }
  return { slots, gapPct: gap }
}

/**
 * Deterministic integer binary search finding the largest font size in [minSize, maxSize]
 * for which `fits(size)` returns true. Never returns < minSize.
 */
export function binarySearchFontSize(
  minSize: number,
  maxSize: number,
  fits: (size: number) => boolean
): number {
  const loInit = Math.max(10, Math.floor(minSize))
  const hiInit = Math.max(loInit, Math.floor(maxSize))
  if (fits(hiInit)) return hiInit
  if (!fits(loInit)) return loInit
  let lo = loInit
  let hi = hiInit
  let best = loInit
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (fits(mid)) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return best
}

/**
 * Caps Secondary (and 3+ translation) max font size proportionally to Primary's fitted font size
 * (e.g., <= 88% of Primary), while guaranteeing the cap never drops below `minSize`.
 */
export function computeBalancedSecondaryCap(
  primaryFittedPx: number,
  secondaryStyleMaxPx: number,
  secondaryScalePct = 88,
  minSize = 14
): number {
  const ratio = Math.max(0.5, Math.min(1, secondaryScalePct / 100))
  const scaled = Math.floor(primaryFittedPx * ratio)
  return Math.max(minSize, Math.min(secondaryStyleMaxPx, scaled))
}

/**
 * Jointly binary-searches the single largest Primary font size P in [minPrimary, maxCap]
 * such that Primary (at P) + Secondary/extras (at computeBalancedSecondaryCap(P))
 * fit together inside `totalHeight` with exact `gapPx` between blocks and no horizontal overflow.
 */
export function computeJointFontSizes(
  lineCount: number,
  minPrimary: number,
  minSecondary: number,
  maxCap: number,
  secondaryScalePct: number,
  fitsAll: (sizes: number[]) => boolean
): number[] {
  const count = Math.max(0, Math.floor(lineCount))
  if (count === 0) return []
  const sizesForPrimary = (primaryPx: number): number[] => {
    const out: number[] = [primaryPx]
    const secCap = computeBalancedSecondaryCap(primaryPx, maxCap, secondaryScalePct, minSecondary)
    for (let i = 1; i < count; i++) out.push(secCap)
    return out
  }
  const bestPrimary = binarySearchFontSize(minPrimary, maxCap, (p) => fitsAll(sizesForPrimary(p)))
  return sizesForPrimary(bestPrimary)
}

/**
 * When a shorter secondary/extra translation still has unused vertical & horizontal slack
 * after joint fitting (e.g. long 6-line Tamil + shorter 3-4 line English), gently scales
 * secondary up (capped at maxBoostRatio * primary, default 1.10) as long as `fitsAll` holds.
 */
export function boostSecondaryIntoSlack(
  baseSizes: number[],
  maxCap: number,
  fitsAll: (sizes: number[]) => boolean,
  maxBoostRatio = 1.1
): number[] {
  if (baseSizes.length < 2) return baseSizes
  const out = [...baseSizes]
  const cap = Math.max(out[0], Math.min(maxCap, Math.floor(out[0] * maxBoostRatio)))
  for (let i = 1; i < out.length; i++) {
    const start = out[i]
    if (start >= cap) continue
    const boosted = binarySearchFontSize(start, cap, (sz) => {
      const cand = [...out]
      cand[i] = sz
      return fitsAll(cand)
    })
    out[i] = boosted
  }
  return out
}

/**
 * Returns inline bracketed version prefix like "[TA] " or "[KJV] " when enabled.
 */
export function formatTagPrefix(label: string | undefined, showVersionTag: boolean): string {
  if (!showVersionTag) return ''
  const clean = (label || '').trim()
  return clean ? `[${clean}] ` : ''
}
