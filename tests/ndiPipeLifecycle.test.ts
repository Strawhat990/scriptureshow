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
})
