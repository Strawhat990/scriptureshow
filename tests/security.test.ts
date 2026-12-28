import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildAppCsp, isAllowedNavigationUrl, isAllowedOpenPath } from '../src/main/security'

describe('electron security helpers', () => {
  it('allows only file:// and configured dev origin for navigation', () => {
    expect(isAllowedNavigationUrl('file:///C:/app/out/renderer/index.html')).toBe(true)
    expect(isAllowedNavigationUrl('http://localhost:5173/index.html', 'http://localhost:5173')).toBe(true)
    expect(isAllowedNavigationUrl('https://evil.example/phish', 'http://localhost:5173')).toBe(false)
    expect(isAllowedNavigationUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedNavigationUrl('')).toBe(false)
    expect(isAllowedNavigationUrl('not-a-url')).toBe(false)
  })

  it('restricts shell:openPath to allowed output directories and blocks traversal', () => {
    const base = path.resolve('C:\\TestApp\\ScriptureShow')
    const out = path.join(base, 'output')
    const custom = path.resolve('D:\\ChurchData\\Slides')

    expect(isAllowedOpenPath(out, [out, base, custom])).toBe(true)
    expect(isAllowedOpenPath(path.join(out, 'sub'), [out, base, custom])).toBe(true)
    expect(isAllowedOpenPath(custom, [out, base, custom])).toBe(true)
    expect(isAllowedOpenPath(path.join(out, '..', '..', '..', 'Windows', 'System32'), [out, base, custom])).toBe(false)
    expect(isAllowedOpenPath('C:\\Windows\\System32\\cmd.exe', [out, base, custom])).toBe(false)
    expect(isAllowedOpenPath('', [out, base])).toBe(false)
  })

  it('builds CSP allowing local OBS loopback, data:, blob: AudioWorklet, and blocking object-src', () => {
    const csp = buildAppCsp()
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("worker-src 'self' blob:")
    expect(csp).toContain('http://127.0.0.1:*')
    expect(csp).toContain('ws://127.0.0.1:*')
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).not.toContain('https://')
  })
})
