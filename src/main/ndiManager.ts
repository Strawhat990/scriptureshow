import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { app } from 'electron'
import type { NdiStatus } from '@shared/types'
import { unpremultiplyBgraInPlace } from '@shared/bgra'

export const NDI_PIPE_NAME = `\\\\.\\pipe\\scripture-show-ndi-${process.pid}`
export { unpremultiplyBgraInPlace }

export function detectNdiRuntime(): { found: boolean; version: string | null; dir: string | null } {
  const candidates: Array<[string | undefined, string]> = [
    [process.env.NDI_RUNTIME_DIR_V6, 'NDI 6'],
    [process.env.NDI_RUNTIME_DIR_V5, 'NDI 5'],
    [process.env.NDI_RUNTIME_DIR_V4, 'NDI 4'],
    ['C:\\Program Files\\NDI\\NDI 6 Runtime\\v6', 'NDI 6'],
    ['C:\\Program Files\\NDI\\NDI 6 Tools\\Runtime', 'NDI 6'],
    ['C:\\Program Files\\NDI\\NDI 5 Runtime\\v5', 'NDI 5']
  ]
  for (const [dir, ver] of candidates) {
    if (!dir) continue
    const dll = path.join(dir, 'Processing.NDI.Lib.x64.dll')
    if (fs.existsSync(dll)) {
      return { found: true, version: ver, dir }
    }
  }
  return { found: false, version: null, dir: null }
}

/**
 * Supervises the compiled C# .NET 8 `NdiBridge.exe` sidecar.
 * - Control messages: newline-delimited JSON on stdin/stdout
 * - Video frames: raw binary BGRA frames over per-PID Windows Named Pipe (bidirectional InOut + allowHalfOpen)
 */
export class NdiManager extends EventEmitter {
  private proc: ChildProcess | null = null
  private pipeClient: net.Socket | null = null
  private pipeConnected = false
  private pipeWriting = false
  private pipeWriteSeq = 0
  private pipeWriteWatchdog: NodeJS.Timeout | null = null
  private pipeRetryTimer: NodeJS.Timeout | null = null
  private bridgeReady = false
  private bridgeFastBgra = false
  private readonly cmdQueue: Record<string, unknown>[] = []
  private readonly pendingFrames = new Map<number, { header: Buffer; bgra: Buffer }>()
  private status: NdiStatus

  constructor() {
    super()
    const rt = detectNdiRuntime()
    this.status = {
      runtimeFound: rt.found,
      runtimeVersion: rt.version,
      runtimeDir: rt.dir,
      bridgeRunning: false,
      pipeConnected: false,
      framesSent: 0,
      lastFrameSize: '',
      sources: [],
      activeSenders: {}
    }
  }

  public getStatus(): NdiStatus {
    return this.status
  }

  public isPipeConnected(): boolean {
    return this.pipeConnected
  }

  private findBridgeExe(): string | null {
    const candidates = [
      path.join(process.resourcesPath || '', 'ndi-bridge', 'NdiBridge.exe'),
      path.join(app.getAppPath(), 'resources', 'ndi-bridge', 'NdiBridge.exe'),
      path.join(process.cwd(), 'resources', 'ndi-bridge', 'NdiBridge.exe'),
      path.join(process.cwd(), 'native', 'ndi-bridge', 'bin', 'Release', 'net8.0', 'NdiBridge.exe')
    ]
    return candidates.find((p) => fs.existsSync(p)) || null
  }

  public async start(): Promise<void> {
    const rt = detectNdiRuntime()
    this.status.runtimeFound = rt.found
    this.status.runtimeVersion = rt.version
    this.status.runtimeDir = rt.dir
    if (!rt.found) {
      this.status.error = 'NDI 6 Runtime not installed. Download free from https://downloads.ndi.tv/SDK/NDI_SDK/NDI%206%20Runtime.exe'
      this.emit('status', this.status)
      return
    }
    const exe = this.findBridgeExe()
    if (!exe) {
      this.status.error = 'NdiBridge sidecar not built yet. Run: npm run build:ndi'
      this.emit('status', this.status)
      return
    }
    if (this.proc) return

    this.status.error = undefined
    this.proc = spawn(exe, ['--pipe', NDI_PIPE_NAME], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let lineBuf = ''
    this.proc.stdout?.on('data', (chunk) => {
      lineBuf += chunk.toString('utf8')
      let nl: number
      while ((nl = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, nl).trim()
        lineBuf = lineBuf.slice(nl + 1)
        if (!line) continue
        this.handleBridgeMessage(line)
      }
    })
    this.proc.stderr?.on('data', (d) => {
      console.warn('[ndi-bridge]', d.toString('utf8').trim())
    })
    this.proc.on('exit', (code) => {
      this.clearPipeRetry()
      this.clearWriteWatchdog()
      this.proc = null
      this.bridgeReady = false
      this.pipeConnected = false
      this.pipeWriting = false
      this.status.pipeConnected = false
      this.pipeClient?.destroy()
      this.pipeClient = null
      this.status.bridgeRunning = false
      this.status.activeSenders = {}
      if (code !== 0 && code !== null) {
        this.status.error = `NdiBridge exited with code ${code}`
      }
      this.emit('status', this.status)
    })
  }

  private clearWriteWatchdog(): void {
    if (this.pipeWriteWatchdog) {
      clearTimeout(this.pipeWriteWatchdog)
      this.pipeWriteWatchdog = null
    }
  }

  private clearPipeRetry(): void {
    if (this.pipeRetryTimer) {
      clearTimeout(this.pipeRetryTimer)
      this.pipeRetryTimer = null
    }
  }

  private schedulePipeRetry(delayMs = 250): void {
    if (!this.proc || this.pipeRetryTimer) return
    this.pipeRetryTimer = setTimeout(() => {
      this.pipeRetryTimer = null
      if (this.proc && !this.pipeClient) this.connectPipe()
    }, delayMs)
  }

  /**
   * Attaches an externally created socket (used by unit tests for lifecycle verification).
   */
  public attachPipeSocketForTest(client: net.Socket): void {
    this.bindPipeClient(client)
  }

  private bindPipeClient(client: net.Socket): void {
    this.pipeClient = client
    client.on('connect', () => {
      if (this.pipeClient !== client) return
      this.clearWriteWatchdog()
      this.pipeConnected = true
      this.pipeWriting = false
      this.status.pipeConnected = true
      this.emit('pipeConnected')
      this.emit('status', this.status)
      this.flushNextFrame()
    })
    client.on('error', () => {
      if (this.pipeClient !== client) return
      this.clearWriteWatchdog()
      this.pipeConnected = false
      this.pipeWriting = false
      this.status.pipeConnected = false
      this.pipeClient = null
      this.emit('status', this.status)
      this.schedulePipeRetry(250)
    })
    client.on('close', () => {
      if (this.pipeClient !== client) return
      this.clearWriteWatchdog()
      this.pipeConnected = false
      this.pipeWriting = false
      this.status.pipeConnected = false
      this.pipeClient = null
      this.emit('status', this.status)
      this.schedulePipeRetry(250)
    })
  }

  private connectPipe(): void {
    if (this.pipeClient || !this.proc) return
    this.clearPipeRetry()
    // allowHalfOpen keeps the write side alive even if a peer half-closes its read side
    const client = net.createConnection({ path: NDI_PIPE_NAME, allowHalfOpen: true })
    this.bindPipeClient(client)
  }

  private handleBridgeMessage(line: string): void {
    try {
      const msg = JSON.parse(line)
      switch (msg.type) {
        case 'ready':
          this.bridgeReady = true
          this.bridgeFastBgra = Boolean(msg.fastBgra)
          this.status.bridgeRunning = true
          this.status.runtimeVersion = msg.version || this.status.runtimeVersion
          this.flushCmdQueue()
          this.connectPipe()
          this.emit('status', this.status)
          break
        case 'sources':
          this.status.sources = Array.isArray(msg.sources) ? msg.sources : []
          this.emit('status', this.status)
          break
        case 'tally':
          if (this.status.activeSenders[msg.displayId]) {
            this.status.activeSenders[msg.displayId].onProgram = Boolean(msg.onProgram)
            this.status.activeSenders[msg.displayId].onPreview = Boolean(msg.onPreview)
            if (typeof msg.framesSent === 'number') {
              this.status.activeSenders[msg.displayId].framesSent = msg.framesSent
            }
            if (typeof msg.actualFps === 'number') {
              this.status.activeSenders[msg.displayId].actualFps = msg.actualFps
            }
            this.emit('status', this.status)
          }
          break
        case 'recvFrame':
          this.emit('recvFrame', msg)
          break
        case 'recvAudio':
          if (msg.pcmBase64) {
            this.emit('recvAudio', {
              id: String(msg.id || ''),
              sampleRate: Number(msg.sampleRate || 16000),
              pcm: Buffer.from(msg.pcmBase64, 'base64')
            })
          }
          break
        case 'error':
          this.status.error = String(msg.message || 'NDI error')
          this.emit('status', this.status)
          break
      }
    } catch {
      // ignore non-JSON debug line
    }
  }

  private sendCmd(cmd: Record<string, unknown>): void {
    if (!this.bridgeReady || !this.proc?.stdin?.writable) {
      // Queue until bridge emits 'ready' so startup commands are never silently lost!
      this.cmdQueue.push(cmd)
      return
    }
    try {
      this.proc.stdin.write(`${JSON.stringify(cmd)}\n`)
    } catch {
      // ignore broken pipe during shutdown
    }
  }

  private flushCmdQueue(): void {
    if (!this.bridgeReady || !this.proc?.stdin?.writable) return
    while (this.cmdQueue.length > 0) {
      const cmd = this.cmdQueue.shift()!
      try {
        this.proc.stdin.write(`${JSON.stringify(cmd)}\n`)
      } catch {
        break
      }
    }
  }

  public getQueuedCommandCount(): number {
    return this.cmdQueue.length
  }

  public configureSender(displayId: number, enabled: boolean, name: string, fps: number): void {
    if (enabled && !this.proc) void this.start()
    this.sendCmd({ cmd: 'setSender', displayId, enabled, name, fps })
    if (enabled) {
      const prev = this.status.activeSenders[displayId]
      this.status.activeSenders[displayId] = {
        name,
        fps,
        onProgram: prev?.onProgram ?? false,
        onPreview: prev?.onPreview ?? false,
        framesSent: prev?.framesSent ?? 0
      }
    } else {
      delete this.status.activeSenders[displayId]
    }
    this.emit('status', this.status)
  }

  public setFastBgraForTest(enabled: boolean): void {
    this.bridgeFastBgra = enabled
  }

  public sendFrame(displayId: number, width: number, height: number, fps: number, bgra: Buffer, alpha: boolean): void {
    if (!this.pipeConnected || !this.pipeClient) return
    if (width < 2 || height < 2) return
    // Offload unpremultiply to NdiBridge C# LUT when available (50-100x faster, zero main-thread stall!)
    const useNativeUnpremul = alpha && this.bridgeFastBgra
    if (alpha && !useNativeUnpremul) unpremultiplyBgraInPlace(bgra)
    const flags = (alpha ? 1 : 0) | (useNativeUnpremul ? 2 : 0)
    // Header (16 bytes): displayId(u8), flags(u8: bit0=alpha, bit1=premultiplied), fpsN(u16), width(u16), height(u16), fpsD(u16), reserved(u16), byteLen(u32)
    const header = Buffer.allocUnsafe(16)
    header.writeUInt8(displayId, 0)
    header.writeUInt8(flags, 1)
    header.writeUInt16LE(Math.max(1, Math.min(120, Math.round(fps))), 2)
    header.writeUInt16LE(width, 4)
    header.writeUInt16LE(height, 6)
    header.writeUInt16LE(1, 8)
    header.writeUInt16LE(0, 10)
    header.writeUInt32LE(bgra.length, 12)
    this.status.lastFrameSize = `${width}×${height}`
    // Latest-frame-wins backpressure without extra 8 MB Buffer.concat copy
    this.pendingFrames.set(displayId, { header, bgra })
    this.flushNextFrame()
  }

  private flushNextFrame(): void {
    if (this.pipeWriting || !this.pipeConnected || !this.pipeClient) return
    const sock = this.pipeClient
    if (sock.destroyed || sock.writable === false) {
      this.clearWriteWatchdog()
      this.pipeConnected = false
      this.pipeWriting = false
      this.status.pipeConnected = false
      this.pipeClient = null
      this.emit('status', this.status)
      this.schedulePipeRetry(250)
      return
    }
    const first = this.pendingFrames.entries().next()
    if (first.done) return
    const [dispId, packet] = first.value
    this.pendingFrames.delete(dispId)
    this.pipeWriting = true
    const seq = ++this.pipeWriteSeq
    this.clearWriteWatchdog()
    this.pipeWriteWatchdog = setTimeout(() => {
      if (this.pipeWriteSeq !== seq || this.pipeClient !== sock) return
      this.pipeWriteWatchdog = null
      this.pipeWriting = false
      this.pipeConnected = false
      this.status.pipeConnected = false
      this.pipeClient = null
      try { sock.destroy() } catch {}
      this.emit('status', this.status)
      this.schedulePipeRetry(250)
    }, 3000)
    try {
      sock.write(packet.header)
      sock.write(packet.bgra, (err) => {
        if (this.pipeWriteSeq !== seq) return
        this.clearWriteWatchdog()
        this.pipeWriting = false
        if (err) {
          if (this.pipeClient === sock) {
            this.pipeConnected = false
            this.status.pipeConnected = false
            this.pipeClient = null
            sock.destroy()
            this.emit('status', this.status)
            this.schedulePipeRetry(250)
          }
          return
        }
        this.status.framesSent = (this.status.framesSent || 0) + 1
        this.flushNextFrame()
      })
    } catch {
      if (this.pipeWriteSeq === seq) {
        this.clearWriteWatchdog()
        this.pipeWriting = false
      }
    }
  }

  public connectReceiver(id: string, sourceName: string, bandwidth: 'highest' | 'lowest' | 'audioOnly', wantAudio: boolean): void {
    if (!this.proc) void this.start()
    this.sendCmd({ cmd: 'setReceiver', id, sourceName, bandwidth, wantAudio })
  }

  public disconnectReceiver(id: string): void {
    this.sendCmd({ cmd: 'stopReceiver', id })
  }

  public refreshSources(): void {
    this.sendCmd({ cmd: 'refreshSources' })
  }

  public stop(): void {
    this.clearPipeRetry()
    this.clearWriteWatchdog()
    this.pipeWriteSeq++
    const proc = this.proc
    // Send graceful quit command BEFORE clearing bridgeReady so NdiBridge runs clean shutdown
    if (proc && this.bridgeReady && proc.stdin?.writable) {
      try {
        proc.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`)
      } catch {
        // ignore
      }
    }
    this.cmdQueue.length = 0
    this.bridgeReady = false
    this.bridgeFastBgra = false
    this.pendingFrames.clear()
    this.pipeConnected = false
    this.pipeWriting = false
    this.status.pipeConnected = false
    const sock = this.pipeClient
    this.pipeClient = null
    sock?.destroy()
    if (proc) {
      const killTimer = setTimeout(() => {
        try { proc.kill() } catch {}
      }, 1500)
      proc.once('exit', () => clearTimeout(killTimer))
      this.proc = null
    }
  }
}
