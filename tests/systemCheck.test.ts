import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getAppPath: () => process.cwd(),
    getPath: () => os.tmpdir()
  }
}))

import { parseSetupProgressLine, resolveFfmpegExe } from '../src/main/systemCheck'

describe('systemCheck helpers', () => {
  it('parses structured JSON progress lines cleanly and ignores plain logs', () => {
    expect(parseSetupProgressLine('{"step":"torch","pct":40,"msg":"Installing PyTorch"}')).toEqual({
      step: 'torch',
      pct: 40,
      msg: 'Installing PyTorch'
    })
    expect(parseSetupProgressLine('{"step":"done","pct":140,"msg":"Clamped"}')).toEqual({
      step: 'done',
      pct: 100,
      msg: 'Clamped'
    })
    expect(parseSetupProgressLine('Downloading shard 1/4...')).toBeNull()
    expect(parseSetupProgressLine('{broken json}')).toBeNull()
    expect(parseSetupProgressLine('')).toBeNull()
  })

  it('resolves bundled ffmpeg.exe in priority order and falls back to PATH', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-ff-'))
    const fakeFf = path.join(tmp, 'ffmpeg.exe')
    fs.writeFileSync(fakeFf, 'fake')
    try {
      expect(resolveFfmpegExe([path.join(tmp, 'missing.exe'), fakeFf])).toEqual({
        path: fakeFf,
        bundled: true
      })
      expect(resolveFfmpegExe([path.join(tmp, 'missing.exe')])).toEqual({
        path: 'ffmpeg',
        bundled: false
      })
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
