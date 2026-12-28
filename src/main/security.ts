import path from 'node:path'
import type { Session, WebContents } from 'electron'

/**
 * Checks whether a navigation URL belongs to the bundled renderer (file://)
 * or the configured Vite dev server origin (ELECTRON_RENDERER_URL).
 */
export function isAllowedNavigationUrl(targetUrl: string, devOrigin?: string): boolean {
  if (!targetUrl) return false
  try {
    const u = new URL(targetUrl)
    if (u.protocol === 'file:') return true
    if (devOrigin) {
      const dev = new URL(devOrigin)
      if (u.origin === dev.origin) return true
    }
    return false
  } catch {
    return false
  }
}

/**
 * Verifies a path passed to `shell.openPath` lives inside one of the allowed
 * output directories (prevents arbitrary path launching from the renderer).
 */
export function isAllowedOpenPath(targetPath: string, allowedRoots: string[]): boolean {
  if (!targetPath || !targetPath.trim()) return false
  const resolvedTarget = path.resolve(targetPath)
  const normTarget = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget
  for (const root of allowedRoots) {
    if (!root || !root.trim()) continue
    const resolvedRoot = path.resolve(root)
    const normRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot
    const rel = path.relative(normRoot, normTarget)
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      return true
    }
  }
  return false
}

/**
 * Builds a scoped CSP allowing local OBS/media/font loopback traffic,
 * data: NDI frames, blob: AudioWorklet scripts, and inline styles, while
 * blocking remote scripts, objects, and untrusted origins.
 */
export function buildAppCsp(devOrigin?: string): string {
  const devSrc = devOrigin ? ` ${devOrigin} ${devOrigin.replace(/^http/i, 'ws')}` : ''
  const parts = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' blob:${devSrc}`,
    `worker-src 'self' blob:${devSrc}`,
    `style-src 'self' 'unsafe-inline'${devSrc}`,
    `img-src 'self' data: blob: http://127.0.0.1:* http://localhost:*${devSrc}`,
    `media-src 'self' data: blob: http://127.0.0.1:* http://localhost:*${devSrc}`,
    `font-src 'self' data: http://127.0.0.1:* http://localhost:*${devSrc}`,
    `connect-src 'self' blob: data: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*${devSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
  ]
  return parts.join('; ')
}

/**
 * Attaches CSP response headers to an Electron session for local app documents.
 */
export function applyCspHeader(sess: Session, devOrigin?: string): void {
  const csp = buildAppCsp(devOrigin)
  sess.webRequest.onHeadersReceived((details, callback) => {
    const url = details.url || ''
    if (!isAllowedNavigationUrl(url, devOrigin)) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    const headers: Record<string, string | string[]> = { ...(details.responseHeaders || {}) }
    delete headers['content-security-policy']
    delete headers['Content-Security-Policy']
    headers['Content-Security-Policy'] = [csp]
    callback({ responseHeaders: headers })
  })
}

/**
 * Hardens a BrowserWindow's webContents:
 * - Denies unexpected window.open popups
 * - Blocks navigation outside bundled file:// or dev server origin
 * - Logs renderer crashes and invokes optional recovery callback
 */
export function hardenWebContents(
  wc: WebContents,
  label: string,
  devOrigin?: string,
  onCrash?: (reason: string) => void
): void {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (event, url) => {
    if (!isAllowedNavigationUrl(url, devOrigin)) {
      event.preventDefault()
      console.warn(`[security] Blocked navigation in ${label}: ${url}`)
    }
  })
  wc.on('render-process-gone', (_event, details) => {
    console.error(`[crash] ${label} render-process-gone: reason=${details.reason} exitCode=${details.exitCode}`)
    if (details.reason !== 'clean-exit') {
      onCrash?.(details.reason)
    }
  })
  wc.on('unresponsive', () => {
    console.warn(`[perf] ${label} became unresponsive`)
  })
}
