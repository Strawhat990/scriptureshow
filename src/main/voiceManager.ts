import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
import { app } from 'electron'
import { arbitrateTranscripts } from '@shared/refParser'
import type { SearchResult, VoiceConfig, VoiceStatus } from '@shared/types'
import type { BibleDatabase } from './bibleDb'

/**
 * Supervises the local offline Python GPU voice worker (`python/voice-worker/server.py`).
 * - Per-timer tracked WS reconnect lifecycle (no leaked timers after stop/exit)
 * - Surfaces stderr crash diagnostics and structured engine error envelopes
 * - Dual/triple-engine transcript arbitration + FTS5 quote-match fallback
 */
export class VoiceManager extends EventEmitter {
  private proc: ChildProcess | null = null
  private ws: WebSocket | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  private reconnectAttempts = 0
  private stderrTail = ''
  private stopping = false
  private readonly wsPort: number
  private lastFireAt = 0
  private lastFireKey = ''
  private manualOverrideUntil = 0
  private status: VoiceStatus = {
    workerState: 'stopped',
    listening: false,
    gpuName: 'Detecting…',
    computeCap: '',
    vramTotalMb: 0,
    vramUsedMb: 0,
    activeProfile: 'auto',
    loadedEngines: [],
    lastTranscriptEn: '',
    lastTranscriptTa: '',
    lastMatch: null,
    quoteCandidates: [],
    vadMs: 0,
    asrMs: 0,
    parseMs: 0
  }

  constructor(
    private getConfig: () => VoiceConfig,
    private getActiveVersion: () => string,
    private bibleDb: BibleDatabase,
    wsPort = 45885
  ) {
    super()
    this.wsPort = wsPort
  }

  public getStatus(): VoiceStatus {
    return this.status
  }

  private getWorkerDir(): string {
    const candidates = [
      path.join(process.resourcesPath || '', 'voice-worker'),
      path.join(app.getAppPath(), 'python', 'voice-worker'),
      path.join(process.cwd(), 'python', 'voice-worker')
    ]
    return candidates.find((p) => fs.existsSync(path.join(p, 'server.py'))) || candidates[candidates.length - 1]
  }

  private findPythonExe(workerDir: string): string | null {
    const candidates = [
      path.join(process.env.LOCALAPPDATA || '', 'ScriptureShow', 'voice-venv', 'Scripts', 'python.exe'),
      path.join(workerDir, '.venv', 'Scripts', 'python.exe')
    ]
    return candidates.find((p) => fs.existsSync(p)) || null
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  public async startWorker(): Promise<void> {
    if (this.proc || this.status.workerState === 'starting') return
    const workerDir = this.getWorkerDir()
    const pyExe = this.findPythonExe(workerDir)
    if (!pyExe) {
      this.status.workerState = 'missing-env'
      this.status.error = 'Voice Python venv not found. Run python\\voice-worker\\setup_rtx5080.ps1.'
      this.emit('status', this.status)
      return
    }

    const cfg = this.getConfig()
    this.stopping = false
    this.stderrTail = ''
    this.reconnectAttempts = 0
    this.status.workerState = 'starting'
    this.status.error = undefined
    this.emit('status', this.status)

    const args = [
      path.join(workerDir, 'server.py'),
      '--port', String(this.wsPort),
      '--profile', cfg.profile,
      '--lang', cfg.languageMode,
      ...(cfg.enableConsensusVoter ? ['--consensus'] : [])
    ]
    this.proc = spawn(pyExe, args, {
      cwd: workerDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.proc.stdout?.on('data', (d) => {
      const msg = d.toString('utf8').trim()
      if (msg) console.log('[voice-worker]', msg)
    })
    this.proc.stderr?.on('data', (d) => {
      const msg = d.toString('utf8').trim()
      if (msg) {
        this.stderrTail = (this.stderrTail + '\n' + msg).slice(-600)
        console.warn('[voice-worker]', msg)
      }
    })
    this.proc.on('exit', (code) => {
      this.clearReconnect()
      this.proc = null
      this.ws?.close()
      this.ws = null
      this.status.listening = false
      if (this.stopping || code === 0 || code === null) {
        this.status.workerState = 'stopped'
      } else {
        this.status.workerState = 'error'
        const lastLine = this.stderrTail.trim().split(/\r?\n/).pop() || ''
        this.status.error = lastLine ? `voice-worker exited (${code}): ${lastLine}` : `voice-worker exited with code ${code}`
      }
      this.emit('status', this.status)
    })

    this.scheduleReconnect(800)
  }

  private scheduleReconnect(delayMs: number): void {
    this.clearReconnect()
    if (this.stopping || !this.proc) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connectWs()
    }, delayMs)
  }

  private connectWs(): void {
    if (this.stopping || !this.proc || this.ws) return
    const ws = new WebSocket(`ws://127.0.0.1:${this.wsPort}`)
    ws.on('open', () => {
      this.reconnectAttempts = 0
      const cfg = this.getConfig()
      try {
        ws.send(JSON.stringify({
          type: 'config',
          languageMode: cfg.languageMode,
          customKeyterms: cfg.customKeyterms
        }))
        if (this.status.listening) {
          ws.send(JSON.stringify({ type: 'listen', active: true }))
        }
      } catch {}
    })
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString('utf8'))
        this.handleWorkerMsg(msg)
      } catch {
        // ignore invalid frame
      }
    })
    ws.on('error', () => {
      this.ws = null
      this.reconnectAttempts++
      if (this.proc && !this.stopping) {
        if (this.reconnectAttempts > 45) {
          this.status.workerState = 'error'
          this.status.error = 'Timed out connecting to voice-worker WebSocket.'
          this.emit('status', this.status)
        } else {
          this.scheduleReconnect(1000)
        }
      }
    })
    ws.on('close', () => {
      this.ws = null
      if (this.proc && !this.stopping) this.scheduleReconnect(1200)
    })
    this.ws = ws
  }

  private handleWorkerMsg(msg: Record<string, unknown>): void {
    if (msg.type === 'loading') {
      this.status.workerState = 'starting'
      this.status.error = undefined
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'error') {
      this.status.error = String(msg.message || 'Voice worker error')
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'ready') {
      this.status.workerState = 'ready'
      this.status.error = undefined
      this.status.gpuName = String(msg.gpuName || '')
      this.status.computeCap = String(msg.computeCap || '')
      this.status.vramTotalMb = Number(msg.vramTotalMb || 0)
      this.status.vramUsedMb = Number(msg.vramUsedMb || 0)
      this.status.activeProfile = String(msg.activeProfile || 'auto')
      this.status.loadedEngines = Array.isArray(msg.engines) ? msg.engines.map(String) : []
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'telemetry') {
      this.status.vramUsedMb = Number(msg.vramUsedMb ?? this.status.vramUsedMb)
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'transcript') {
      const t0 = performance.now()
      const enText = String(msg.textEn || '')
      const taText = String(msg.textTa || '')
      const confEn = Number(msg.confEn ?? 0.9)
      const confTa = Number(msg.confTa ?? 0.9)
      const isFinal = Boolean(msg.isFinal)
      this.status.lastTranscriptEn = enText
      this.status.lastTranscriptTa = taText
      this.status.vadMs = Number(msg.vadMs || 0)
      this.status.asrMs = Number(msg.asrMs || 0)

      const candidates = []
      if (enText) candidates.push({ text: enText, confidence: confEn, engine: 'whisper-turbo' })
      if (taText) candidates.push({ text: taText, confidence: confTa, engine: 'tamil-specialist' })
      if (msg.textExtra) candidates.push({ text: String(msg.textExtra), confidence: Number(msg.confExtra ?? 0.85), engine: 'indic-conformer' })

      const cfg = this.getConfig()
      const matched = arbitrateTranscripts(candidates)
      this.status.parseMs = Number((performance.now() - t0).toFixed(2))

      if (matched && matched.confidence >= cfg.confidenceThreshold) {
        this.status.lastMatch = matched
        this.status.quoteCandidates = []
        const key = `${matched.ref.book}:${matched.ref.chapter}:${matched.ref.verse}:${matched.ref.endVerse ?? ''}`
        const now = Date.now()
        // Respect manual-click takeover window so trailing ambient partials never yank focus back
        const blockedByManual = cfg.pauseOnManualClick !== false && now < this.manualOverrideUntil
        if (!blockedByManual && (key !== this.lastFireKey || now - this.lastFireAt > cfg.cooldownMs)) {
          this.lastFireKey = key
          this.lastFireAt = now
          this.emit('match', { matched, isFinal })
        }
      } else if (isFinal && cfg.enableQuoteFallback) {
        const q = (taText || enText).trim()
        if (q.length >= 16) {
          const hits = this.bibleDb.search({
            query: q.split(/\s+/).slice(0, 10).join(' '),
            version: this.getActiveVersion(),
            range: 'ALL',
            wholeWords: false,
            accentSensitive: false,
            wildcards: false,
            limit: 3
          })
          this.status.quoteCandidates = hits.results as SearchResult[]
        }
      }
      this.emit('status', this.status)
    }
  }

  /**
   * Suppresses automatic voice verse jumps briefly after a manual operator click
   * so trailing ambient syllables or partials never fight the user.
   */
  public notifyManualOverride(durationMs = 3500): void {
    this.manualOverrideUntil = Date.now() + Math.max(0, durationMs)
    this.lastFireKey = ''
  }

  public isManualOverrideActive(): boolean {
    return Date.now() < this.manualOverrideUntil
  }

  public setListening(on: boolean): void {
    this.status.listening = on
    if (on && !this.proc) void this.startWorker()
    if (this.ws?.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify({ type: 'listen', active: on })) } catch {}
    }
    this.emit('status', this.status)
  }

  public pushPcm16(pcmBuffer: Buffer): void {
    if (!this.status.listening || !pcmBuffer.length) return
    if (this.ws?.readyState === WebSocket.OPEN) {
      try { this.ws.send(pcmBuffer) } catch {}
    }
  }

  public updateConfig(cfg: VoiceConfig): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'config',
          languageMode: cfg.languageMode,
          customKeyterms: cfg.customKeyterms
        }))
      } catch {}
    }
  }

  public testTranscript(text: string): void {
    this.handleWorkerMsg({
      type: 'transcript',
      textEn: /[\u0B80-\u0BFF]/.test(text) ? '' : text,
      textTa: /[\u0B80-\u0BFF]/.test(text) ? text : '',
      confEn: 0.95,
      confTa: 0.95,
      isFinal: true,
      vadMs: 0,
      asrMs: 0
    })
  }

  public stop(): void {
    this.stopping = true
    this.clearReconnect()
    this.status.listening = false
    try { this.ws?.close() } catch {}
    this.ws = null
    if (this.proc) {
      try { this.proc.kill() } catch {}
      this.proc = null
    }
    this.status.workerState = 'stopped'
    this.emit('status', this.status)
  }
}
