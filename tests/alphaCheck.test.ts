import { describe, expect, it } from 'vitest'
import { unpremultiplyBgraInPlace } from '../src/shared/bgra'

describe('BGRA alpha un-premultiplication for NDI', () => {
  it('converts premultiplied semi-transparent pixel back to straight alpha', () => {
    // Original straight RGBA = (255, 128, 0, 128) -> BGRA premultiplied ≈ (0, 64, 128, 128)
    const buf = Buffer.from([0, 64, 128, 128, 0, 0, 0, 0, 10, 20, 30, 255])
    unpremultiplyBgraInPlace(buf)
    // Semi-transparent pixel restored cleanly (no dark halo)
    expect(buf[0]).toBe(0)
    expect(buf[1]).toBeGreaterThanOrEqual(126)
    expect(buf[2]).toBe(255)
    expect(buf[3]).toBe(128)
    // Fully transparent & opaque pixels untouched
    expect([...buf.subarray(4, 8)]).toEqual([0, 0, 0, 0])
    expect([...buf.subarray(8, 12)]).toEqual([10, 20, 30, 255])
  })
})
