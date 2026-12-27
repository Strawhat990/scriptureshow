/**
 * Un-premultiplies a premultiplied BGRA bitmap buffer in place so Chromium
 * offscreen frames transmit crisp straight-alpha BGRA over NDI without dark halos.
 */
export function unpremultiplyBgraInPlace(buf: Uint8Array): void {
  const len = buf.length - (buf.length % 4)
  for (let i = 0; i < len; i += 4) {
    const a = buf[i + 3]
    if (a === 0 || a === 255) continue
    const inv = 255 / a
    buf[i] = Math.min(255, Math.round(buf[i] * inv))
    buf[i + 1] = Math.min(255, Math.round(buf[i + 1] * inv))
    buf[i + 2] = Math.min(255, Math.round(buf[i + 2] * inv))
  }
}
