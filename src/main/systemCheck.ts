import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { app } from 'electron'
import type { SetupProgressEvent, SystemReadiness } from '@shared/types'
import { detectNdiRuntime } from './ndiManager'

export type { SetupProgressEvent, SystemReadiness }

export function resolveFfmpegExe(
  candidates?: string[]
): { path: string; bundled: boolean } {
  const list = candidates ?? [
    path.join(process.resourcesPath || '', 'ffmpeg', 'ffmpeg.exe'),
    path.join(app.getAppPath(), 'resources', 'ffmpeg', 'ffmpeg.exe'),
    path.join(process.cwd(), 'resources', 'ffmpeg', 'ffmpeg.exe'),
    path.join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
  ]
  for (const p of list) {
    if (p && fs.existsSync(p)) {
      return { path: p, bundled: true }
    }
  }
  return { path: 'ffmpeg', bundled: false }
}

export function parseSetupProgressLine(line: string): { step: string; pct: number; msg: string } | null {
  const trimmed = (line || '').trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const obj = JSON.parse(trimmed) as { step?: unknown; pct?: unknown; msg?: unknown }
    if (typeof obj.step !== 'string' || typeof obj.msg !== 'string') return null
    const pct = typeof obj.pct === 'number' && Number.isFinite(obj.pct) ? Math.max(0, Math.min(100, Math.round(obj.pct))) : 0
    return { step: obj.step, pct, msg: obj.msg }
  } catch {
    return null
  }
}

export function getVoiceWorkerDir(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'voice-worker'),
    path.join(app.getAppPath(), 'python', 'voice-worker'),
    path.join(process.cwd(), 'python', 'voice-worker')
  ]
  return candidates.find((p) => fs.existsSync(path.join(p, 'server.py'))) || candidates[candidates.length - 1]
}

export function getVoiceModelsDir(): string {
  return process.env.SCRIPTURESHOW_MODELS_DIR
    || path.join(process.env.LOCALAPPDATA || app.getPath('home'), 'ScriptureShow', 'models')
}

export function findVoicePythonExe(workerDir = getVoiceWorkerDir()): string | null {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'ScriptureShow', 'voice-venv', 'Scripts', 'python.exe'),
    path.join(workerDir, '.venv', 'Scripts', 'python.exe')
  ]
  return candidates.find((p) => p && fs.existsSync(p)) || null
}

function getFreeDiskGb(targetDir: string): number {
  try {
    const stat = fs.statfsSync(targetDir)
    return Number(((stat.bavail * stat.bsize) / (1024 ** 3)).toFixed(1))
  } catch {
    return 0
  }
}

function dirContainsWeights(dirPath: string): boolean {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
    for (const e of entries) {
      const full = path.join(dirPath, e.name)
      if (e.isFile() && /\.(safetensors|bin|nemo|pt|pth|onnx)$/i.test(e.name)) {
        const st = fs.statSync(full)
        if (st.size > 1024 * 1024) return true
      }
    }
  } catch {}
  return false
}

function getDirSizeMb(dirPath: string): number {
  let bytes = 0
  try {
    const stack = [dirPath]
    while (stack.length) {
      const cur = stack.pop()!
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, e.name)
        try {
          if (e.isDirectory()) stack.push(full)
          else if (e.isFile()) bytes += fs.statSync(full).size
        } catch {}
      }
    }
  } catch {}
  return Math.round(bytes / (1024 * 1024))
}

export function checkSystemReadiness(): SystemReadiness {
  const rt = detectNdiRuntime()
  const bridgePath = [
    path.join(process.resourcesPath || '', 'ndi-bridge', 'NdiBridge.exe'),
    path.join(app.getAppPath(), 'resources', 'ndi-bridge', 'NdiBridge.exe'),
    path.join(process.cwd(), 'resources', 'ndi-bridge', 'NdiBridge.exe')
  ].find((p) => p && fs.existsSync(p)) || null

  const ff = resolveFfmpegExe()
  const pyExe = findVoicePythonExe()
  const modelsDir = getVoiceModelsDir()
  let installed: string[] = []
  let duplicateCacheMb = 0
  try {
    if (fs.existsSync(modelsDir)) {
      const entries = fs.readdirSync(modelsDir, { withFileTypes: true })
      installed = entries
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'blobs' && !d.name.startsWith('models--'))
        .filter((d) => dirContainsWeights(path.join(modelsDir, d.name)))
        .map((d) => d.name)
      const blobsDir = path.join(modelsDir, 'blobs')
      if (installed.length > 0 && fs.existsSync(blobsDir)) {
        duplicateCacheMb = getDirSizeMb(blobsDir)
      }
    }
  } catch {}

  const localRoot = process.env.LOCALAPPDATA || app.getPath('userData')
  return {
    ndiRuntime: { ok: rt.found, version: rt.version, dir: rt.dir },
    ndiBridge: { ok: Boolean(bridgePath), path: bridgePath },
    ffmpeg: { ok: ff.bundled || Boolean(process.env.PATH?.length), path: ff.bundled ? ff.path : null, bundled: ff.bundled },
    voiceVenv: { ok: Boolean(pyExe), pythonPath: pyExe },
    voiceModels: { ok: installed.length > 0, dir: modelsDir, installed, ...(duplicateCacheMb > 0 ? { duplicateCacheMb } : {}) },
    freeDiskGb: getFreeDiskGb(localRoot)
  }
}

let activeSetupProc: ChildProcess | null = null

export function cancelActiveSetup(): boolean {
  if (!activeSetupProc) return false
  try {
    activeSetupProc.kill()
  } catch {}
  activeSetupProc = null
  return true
}

/**
 * Downloads official Vizrt NDI 6 Runtime, verifies Authenticode signature, and runs silent installer.
 */
export function installNdiRuntime(onProgress: (ev: SetupProgressEvent) => void): Promise<boolean> {
  if (activeSetupProc) return Promise.resolve(false)
  const script = `
$ErrorActionPreference = "Stop"
Write-Output '{"step":"download","pct":15,"msg":"Downloading official NDI 6 Runtime..."}'
$out = Join-Path $env:TEMP "NDI_6_Runtime.exe"
Invoke-WebRequest -Uri "https://downloads.ndi.tv/SDK/NDI_SDK/NDI%206%20Runtime.exe" -OutFile $out -UseBasicParsing
Write-Output '{"step":"verify","pct":60,"msg":"Verifying Vizrt AG digital signature..."}'
$sig = Get-AuthenticodeSignature $out
if ($sig.Status -ne "Valid" -or ($sig.SignerCertificate.Subject -notmatch "Vizrt")) {
  throw "Invalid NDI installer signature: $($sig.Status)"
}
Write-Output '{"step":"install","pct":80,"msg":"Installing NDI 6 Runtime (approve UAC if prompted)..."}'
$p = Start-Process -FilePath $out -ArgumentList '/VERYSILENT','/NORESTART','/SUPPRESSMSGBOXES' -PassThru -Wait
if ($p.ExitCode -ne 0) { throw "NDI installer exited with code $($p.ExitCode)" }
Write-Output '{"step":"done","pct":100,"msg":"NDI 6 Runtime installed."}'
`
  return runPowerShellTask('ndi', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], onProgress)
}

/**
 * Runs universal GPU-aware setup_voice.ps1 (or offline USB bundle import).
 */
export function runVoiceSetup(
  opts: { offlineBundle?: string; includeConformer?: boolean; skipModels?: boolean },
  onProgress: (ev: SetupProgressEvent) => void
): Promise<boolean> {
  if (activeSetupProc) return Promise.resolve(false)
  const scriptPath = path.join(getVoiceWorkerDir(), 'setup_voice.ps1')
  if (!fs.existsSync(scriptPath)) {
    onProgress({ task: 'voice', step: 'error', pct: 0, msg: 'setup_voice.ps1 not found', done: true, error: `Missing ${scriptPath}` })
    return Promise.resolve(false)
  }
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
  if (opts.offlineBundle) args.push('-OfflineBundle', opts.offlineBundle)
  if (opts.includeConformer) args.push('-IncludeConformer')
  if (opts.skipModels) args.push('-SkipModels')
  return runPowerShellTask('voice', args, onProgress)
}

function runPowerShellTask(
  task: 'ndi' | 'voice',
  args: string[],
  onProgress: (ev: SetupProgressEvent) => void
): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    activeSetupProc = proc
    let buf = ''
    let errTail = ''
    let lastPct = 5

    proc.stdout?.on('data', (chunk) => {
      buf += chunk.toString('utf8')
      let nl: number
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        const parsed = parseSetupProgressLine(line)
        if (parsed) {
          lastPct = parsed.pct
          onProgress({ task, ...parsed })
        } else {
          onProgress({ task, step: 'log', pct: lastPct, msg: line.slice(0, 140) })
        }
      }
    })
    proc.stderr?.on('data', (chunk) => {
      const txt = chunk.toString('utf8').trim()
      if (txt) errTail = (errTail + '\n' + txt).slice(-400)
    })
    proc.on('error', (err) => {
      activeSetupProc = null
      onProgress({ task, step: 'error', pct: 0, msg: err.message, done: true, error: err.message })
      resolve(false)
    })
    proc.on('exit', (code) => {
      activeSetupProc = null
      if (code === 0) {
        onProgress({ task, step: 'done', pct: 100, msg: 'Ready', done: true })
        resolve(true)
      } else {
        const msg = errTail.trim().split(/\r?\n/).pop() || `Setup exited with code ${code}`
        onProgress({ task, step: 'error', pct: lastPct, msg, done: true, error: msg })
        resolve(false)
      }
    })
  })
}
