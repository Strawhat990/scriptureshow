import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
import { app } from 'electron'
import { isValidRef } from '@shared/books'
import { arbitrateTranscripts, extractBookCandidate, extractNumberSequence, parseScriptureReference } from '@shared/refParser'
import type { ParsedReference, SearchResult, VoiceConfig, VoiceStatus } from '@shared/types'
import type { BibleDatabase } from './bibleDb'
import { findVoicePythonExe, getVoiceWorkerDir } from './systemCheck'

const ROLLING_CONTEXT_MS = 8000

/**
 * Supervises the local offline Python GPU voice worker (`python/voice-worker/server.py`).
 * - Per-timer tracked WS reconnect lifecycle (no leaked timers after stop/exit)
 * - Tiered escalation orchestration (Pass 1 fast -> Pass 2 Qwen3 TA -> Pass 3 4-bit SLM rescue -> quote fallback)
 * - 8-second rolling utterance context so paused references ("மத்தேயு ... அஞ்சு பதினொண்ணு") merge cleanly
 * - Live <= 70% GPU telemetry forwarding (gpuUtilPct, vramPct, gpuThrottled)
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
  private lastBookCtx: { bookId: number; matchedText: string; source: 'en' | 'ta' | 'tanglish'; at: number } | null = null
  private pendingUtterance: {
    id: string
    candidates: Array<{ text: string; confidence?: number; engine: string }>
    stage: 1 | 2 | 3
  } | null = null
  private status: VoiceStatus = {
    workerState: 'stopped',
    listening: false,
    gpuName: 'Detecting…',
    computeCap: '',
    vramTotalMb: 0,
    vramUsedMb: 0,
    vramPct: 0,
    gpuUtilPct: 0,
    gpuThrottled: false,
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
    return getVoiceWorkerDir()
  }

  private findPythonExe(workerDir: string): string | null {
    return findVoicePythonExe(workerDir)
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
      this.status.error = 'Voice engine not installed yet. Click Setup to auto-install for this PC.'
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
      ...(cfg.enableConsensusVoter ? ['--consensus'] : []),
      ...(cfg.enableRescueSlm === false ? ['--no-rescue-slm'] : [])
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

  private getAliasMap(cfg: VoiceConfig): Record<string, number> | undefined {
    const list = cfg.customAliases
    if (!list?.length) return undefined
    const map: Record<string, number> = {}
    for (const entry of list) {
      if (entry?.phrase?.trim() && entry.bookId >= 1 && entry.bookId <= 66) {
        map[entry.phrase.trim()] = entry.bookId
      }
    }
    return Object.keys(map).length ? map : undefined
  }

  private tryEmitMatch(matched: ParsedReference & { engine?: string }, isFinal: boolean, cfg: VoiceConfig): void {
    this.status.lastMatch = matched
    this.status.quoteCandidates = []
    this.lastBookCtx = null
    const key = `${matched.ref.book}:${matched.ref.chapter}:${matched.ref.verse}:${matched.ref.endVerse ?? ''}`
    const now = Date.now()
    const blockedByManual = cfg.pauseOnManualClick !== false && now < this.manualOverrideUntil
    if (!blockedByManual && (key !== this.lastFireKey || now - this.lastFireAt > cfg.cooldownMs)) {
      this.lastFireKey = key
      this.lastFireAt = now
      this.emit('match', { matched, isFinal })
    }
  }

  private runQuoteFallback(candidates: Array<{ text: string }>, cfg: VoiceConfig): void {
    if (!cfg.enableQuoteFallback) return
    const q = candidates.map((c) => c.text.trim()).filter((t) => t.length >= 12).sort((a, b) => b.length - a.length)[0] || ''
    if (!q) return
    const active = this.getActiveVersion()
    const versions = [active]
    try {
      const bibles = typeof this.bibleDb.listBibles === 'function' ? this.bibleDb.listBibles() : []
      for (const b of bibles) {
        const lang = (b.language || '').toLowerCase()
        if (!versions.includes(b.id) && (lang.includes('ta') || lang.includes('en') || b.id === 'KJV' || b.id === 'WEB')) {
          versions.push(b.id)
        }
      }
    } catch {}
    const queryShort = q.split(/\s+/).slice(0, 12).join(' ')
    if (typeof this.bibleDb.searchQuoteFallback === 'function') {
      this.status.quoteCandidates = this.bibleDb.searchQuoteFallback(queryShort, versions, 3)
    } else {
      const hits = this.bibleDb.search({
        query: queryShort,
        version: active,
        range: 'ALL',
        wholeWords: false,
        accentSensitive: false,
        wildcards: false,
        limit: 3
      })
      this.status.quoteCandidates = hits.results as SearchResult[]
    }
  }

  private tryRollingContext(
    candidates: Array<{ text: string; confidence?: number; engine: string }>,
    aliasMap: Record<string, number> | undefined
  ): (ParsedReference & { engine: string }) | null {
    const now = Date.now()
    if (this.lastBookCtx && now - this.lastBookCtx.at <= ROLLING_CONTEXT_MS) {
      for (const c of candidates) {
        const nums = extractNumberSequence(c.text)
        if (nums.nums.length >= 1) {
          const ch = nums.nums[0]
          const v = nums.nums.length >= 2 ? nums.nums[1] : 1
          const ev = nums.nums.length >= 3 ? nums.nums[2] : undefined
          if (isValidRef(this.lastBookCtx.bookId, ch, v, ev)) {
            return {
              ref: { book: this.lastBookCtx.bookId, chapter: ch, verse: v, ...(ev && ev > v ? { endVerse: ev } : {}) },
              confidence: Math.min(0.92, (c.confidence ?? 0.85) * 0.82 + (nums.hasExplicitCue ? 0.1 : 0.04)),
              matchedBookText: this.lastBookCtx.matchedText,
              source: this.lastBookCtx.source,
              hasExplicitCue: nums.hasExplicitCue,
              raw: `${this.lastBookCtx.matchedText} | ${c.text}`,
              engine: 'rolling'
            }
          }
        }
      }
    }
    // Otherwise check if this utterance mentions a standalone book name to cache for the next chunk
    for (const c of candidates) {
      const bk = extractBookCandidate(c.text, aliasMap)
      if (bk && bk.score >= 0.72) {
        this.lastBookCtx = { bookId: bk.bookId, matchedText: bk.matchedText, source: bk.source, at: now }
        break
      }
    }
    return null
  }

  private sendWorkerJson(obj: Record<string, unknown>): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    try {
      this.ws.send(JSON.stringify(obj))
      return true
    } catch {
      return false
    }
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
      this.status.vramPct = Number(msg.vramPct ?? (this.status.vramTotalMb ? Math.round((this.status.vramUsedMb / this.status.vramTotalMb) * 100) : 0))
      this.status.gpuUtilPct = Number(msg.gpuUtilPct ?? 0)
      this.status.gpuThrottled = Boolean(msg.gpuThrottled)
      this.status.activeProfile = String(msg.activeProfile || 'auto')
      this.status.loadedEngines = Array.isArray(msg.engines) ? msg.engines.map(String) : []
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'telemetry') {
      this.status.vramUsedMb = Number(msg.vramUsedMb ?? this.status.vramUsedMb)
      if (msg.vramTotalMb !== undefined) this.status.vramTotalMb = Number(msg.vramTotalMb || this.status.vramTotalMb)
      this.status.vramPct = Number(msg.vramPct ?? (this.status.vramTotalMb ? Math.round((this.status.vramUsedMb / this.status.vramTotalMb) * 100) : 0))
      if (msg.gpuUtilPct !== undefined) this.status.gpuUtilPct = Number(msg.gpuUtilPct || 0)
      if (msg.gpuThrottled !== undefined) this.status.gpuThrottled = Boolean(msg.gpuThrottled)
      this.emit('status', this.status)
      return
    }
    if (msg.type === 'slm_result') {
      const cfg = this.getConfig()
      const uid = String(msg.utteranceId || '')
      const res = msg.ref as { book?: number; chapter?: number; verse?: number; endVerse?: number | null; confidence?: number } | null
      if (res && typeof res.book === 'number' && typeof res.chapter === 'number' && typeof res.verse === 'number') {
        const endV = typeof res.endVerse === 'number' && res.endVerse > res.verse ? res.endVerse : undefined
        const conf = typeof res.confidence === 'number' ? Math.max(0, Math.min(1, res.confidence)) : 0.78
        if (isValidRef(res.book, res.chapter, res.verse, endV) && conf >= cfg.confidenceThreshold) {
          this.pendingUtterance = null
          this.tryEmitMatch({
            ref: { book: res.book, chapter: res.chapter, verse: res.verse, ...(endV ? { endVerse: endV } : {}) },
            confidence: conf,
            matchedBookText: String(msg.rawText || ''),
            source: 'ta',
            hasExplicitCue: false,
            raw: String(msg.rawText || ''),
            engine: 'slm-rescue'
          }, true, cfg)
          this.emit('status', this.status)
          return
        }
      }
      if (this.pendingUtterance && this.pendingUtterance.id === uid) {
        this.runQuoteFallback(this.pendingUtterance.candidates, cfg)
        this.pendingUtterance = null
        this.emit('status', this.status)
      }
      return
    }
    if (msg.type === 'transcript') {
      const t0 = performance.now()
      const enText = String(msg.textEn || '')
      const taText = String(msg.textTa || '')
      const taAltText = String(msg.textTaAlt || '')
      const extraText = String(msg.textExtra || '')
      const confEn = Number(msg.confEn ?? 0.9)
      const confTa = Number(msg.confTa ?? 0.9)
      const confTaAlt = Number(msg.confTaAlt ?? 0.9)
      const isFinal = Boolean(msg.isFinal)
      const pass = Number(msg.pass ?? 1)
      const uid = String(msg.utteranceId || '')

      if (enText) this.status.lastTranscriptEn = enText
      if (taText || taAltText) this.status.lastTranscriptTa = taText || taAltText
      this.status.vadMs = Number(msg.vadMs || 0)
      this.status.asrMs = Number(msg.asrMs || 0)

      const candidates: Array<{ text: string; confidence?: number; engine: string }> = []
      if (taText) candidates.push({ text: taText, confidence: confTa, engine: String(msg.taEngine || 'tamil-specialist') })
      if (taAltText) candidates.push({ text: taAltText, confidence: confTaAlt, engine: 'tamil-qwen3' })
      if (enText) candidates.push({ text: enText, confidence: confEn, engine: 'whisper-turbo' })
      if (extraText) candidates.push({ text: extraText, confidence: Number(msg.confExtra ?? 0.85), engine: 'indic-conformer' })

      // Merge with Pass 1 candidates when Pass 2 arrives for the same utterance
      if (pass === 2 && uid && this.pendingUtterance?.id === uid) {
        for (const prev of this.pendingUtterance.candidates) {
          if (!candidates.some((c) => c.engine === prev.engine && c.text === prev.text)) {
            candidates.push(prev)
          }
        }
      }

      const cfg = this.getConfig()
      const aliasMap = this.getAliasMap(cfg)
      let matched = arbitrateTranscripts(candidates, aliasMap)
      if (!matched && isFinal) {
        matched = this.tryRollingContext(candidates, aliasMap)
      }
      this.status.parseMs = Number((performance.now() - t0).toFixed(2))

      if (matched && matched.confidence >= cfg.confidenceThreshold) {
        this.pendingUtterance = null
        this.tryEmitMatch(matched, isFinal, cfg)
        // Only escalate on final if confidence is moderate (<0.78) and we haven't escalated yet
        if (isFinal && pass === 1 && matched.confidence < 0.78 && uid && this.status.loadedEngines.includes('tamil')) {
          this.pendingUtterance = { id: uid, candidates, stage: 2 }
          this.sendWorkerJson({ type: 'escalate_ta', utteranceId: uid })
        }
      } else if (isFinal) {
        const canEscalateTa = pass === 1 && uid && this.status.loadedEngines.includes('tamil')
        const canRescueSlm = uid && cfg.enableRescueSlm !== false && this.status.loadedEngines.includes('slm')
        if (canEscalateTa && this.sendWorkerJson({ type: 'escalate_ta', utteranceId: uid })) {
          this.pendingUtterance = { id: uid, candidates, stage: 2 }
        } else if (canRescueSlm && this.sendWorkerJson({
          type: 'rescue_slm',
          utteranceId: uid,
          candidates: candidates.map((c) => c.text).filter(Boolean)
        })) {
          this.pendingUtterance = { id: uid, candidates, stage: 3 }
        } else {
          this.pendingUtterance = null
          this.runQuoteFallback(candidates, cfg)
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
