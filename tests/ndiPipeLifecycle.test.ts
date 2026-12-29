import { EventEmitter } from 'node:events'
import type net from 'node:net'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getAppPath: () => 'C:/tmp'
  }
}))

import { NdiManager } from '../src/main/ndiManager'

class FakeSocket extends EventEmitter {
  public writes: Buffer[] = []
  public failNextWrite = false
  public destroyed = false

  write(buf: Buffer, cb?: (err?: Error | null) => void): boolean {
    if (this.failNextWrite) {
      this.failNextWrite = false
      cb?.(new Error('EPIPE'))
      return false
    }
    this.writes.push(buf)
    cb?.(null)
    return true
  }

  destroy(): this {
    this.destroyed = true
    return this
  }
}

describe('NdiManager pipe lifecycle', () => {
  it('ignores stale socket close/error events after a newer socket is attached', () => {
    const ndi = new NdiManager()
    const sock1 = new FakeSocket()
    const sock2 = new FakeSocket()

    ndi.attachPipeSocketForTest(sock1 as unknown as net.Socket)
    sock1.emit('error', new Error('ENOENT'))
    expect(ndi.isPipeConnected()).toBe(false)

    // Attach replacement socket and connect
    ndi.attachPipeSocketForTest(sock2 as unknown as net.Socket)
    sock2.emit('connect')
    expect(ndi.isPipeConnected()).toBe(true)
    expect(ndi.getStatus().pipeConnected).toBe(true)

    // Delayed close from failed sock1 MUST NOT wipe active sock2!
    sock1.emit('close')
    expect(ndi.isPipeConnected()).toBe(true)
    expect(ndi.getStatus().pipeConnected).toBe(true)

    // Sending a frame writes cleanly to sock2
    const bgra = Buffer.alloc(16, 255)
    ndi.sendFrame(1, 2, 2, 30, bgra, true)
    expect(sock2.writes).toHaveLength(2) // header + bgra
    expect(ndi.getStatus().framesSent).toBe(1)
    expect(ndi.getStatus().lastFrameSize).toBe('2×2')
  })

  it('resets pipeWriting and disconnects cleanly on write error instead of deadlocking', () => {
    const ndi = new NdiManager()
    const sock1 = new FakeSocket()
    ndi.attachPipeSocketForTest(sock1 as unknown as net.Socket)
    sock1.emit('connect')

    sock1.failNextWrite = false
    const bgra = Buffer.alloc(16, 255)
    // Make second write (bgra callback) fail with EPIPE
    let call = 0
    sock1.write = (buf: Buffer, cb?: (err?: Error | null) => void) => {
      call++
      if (call === 2) {
        cb?.(new Error('EPIPE'))
        return false
      }
      cb?.(null)
      return true
    }

    ndi.sendFrame(1, 2, 2, 30, bgra, false)
    expect(ndi.isPipeConnected()).toBe(false)
    expect(sock1.destroyed).toBe(true)

    // Reconnecting works immediately without stuck pipeWriting lock
    const sock2 = new FakeSocket()
    ndi.attachPipeSocketForTest(sock2 as unknown as net.Socket)
    sock2.emit('connect')
    expect(ndi.isPipeConnected()).toBe(true)
    ndi.sendFrame(1, 2, 2, 30, bgra, false)
    expect(sock2.writes).toHaveLength(2)
    expect(ndi.getStatus().framesSent).toBe(1)
  })

  it('sets opaque BGRX flags (0) and offloads premultiplied alpha (3) when fastBgra bridge is active', () => {
    const ndi = new NdiManager()
    const sock = new FakeSocket()
    ndi.attachPipeSocketForTest(sock as unknown as net.Socket)
    sock.emit('connect')

    // Opaque video frame: flags === 0, pixel buffer untouched
    const opaque = Buffer.from([10, 20, 30, 128, 10, 20, 30, 128, 10, 20, 30, 128, 10, 20, 30, 128])
    ndi.sendFrame(1, 2, 2, 30, opaque, false)
    expect(sock.writes[0].readUInt8(1)).toBe(0)
    expect(opaque[0]).toBe(10)

    // Alpha frame with fastBgra bridge: flags === 3 (hasAlpha | premultiplied), JS skips unpremultiply loop
    sock.writes = []
    ndi.setFastBgraForTest(true)
    const premul = Buffer.from([10, 20, 30, 128, 10, 20, 30, 128, 10, 20, 30, 128, 10, 20, 30, 128])
    ndi.sendFrame(1, 2, 2, 30, premul, true)
    expect(sock.writes[0].readUInt8(1)).toBe(3)
    expect(premul[0]).toBe(10) // Not mutated on Node main thread!
  })
})
