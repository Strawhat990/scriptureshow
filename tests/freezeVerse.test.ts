import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => 'C:/tmp' },
  BrowserWindow: class {},
  screen: { on: vi.fn(), getAllDisplays: () => [], getPrimaryDisplay: () => ({ id: 1 }) }
}))

import { DisplayManager } from '../src/main/displayManager'
import type { VerseRef } from '../src/shared/types'

function createStubDisplay(initial: { visible: boolean; frozen: boolean; liveRef: VerseRef; previewRef: VerseRef }) {
  const pushUpdate = vi.fn()
  const addHistory = vi.fn()
  const saveConfig = vi.fn()
  const onManualNav = vi.fn()
  const syncDisplayOutputs = vi.fn()
  const stub = {
    visible: initial.visible,
    frozen: initial.frozen,
    liveRef: { ...initial.liveRef },
    previewRef: { ...initial.previewRef },
    partIndex: 2,
    showCopyrightUntil: 0,
    store: {
      config: {
        lastRef: { ...initial.liveRef },
        copyright: { duration: 0 }
      },
      saveConfig
    },
    pushUpdate,
    addHistory,
    onManualNav,
    syncDisplayOutputs
  }
  return { stub, pushUpdate, addHistory, saveConfig, onManualNav, syncDisplayOutputs }
}

describe('DisplayManager.freezeVerse', () => {
  it('freezes the currently live verse in place without changing liveRef or previewRef', () => {
    const v5: VerseRef = { book: 22, chapter: 1, verse: 5 }
    const v9: VerseRef = { book: 22, chapter: 1, verse: 9 }
    const { stub, pushUpdate, onManualNav } = createStubDisplay({
      visible: true,
      frozen: false,
      liveRef: v5,
      previewRef: v9
    })

    DisplayManager.prototype.freezeVerse.call(stub, v5)

    expect(onManualNav).toHaveBeenCalledTimes(1)
    expect(stub.visible).toBe(true)
    expect(stub.frozen).toBe(true)
    expect(stub.liveRef).toEqual(v5)
    expect(stub.previewRef).toEqual(v9)
    expect(pushUpdate).toHaveBeenCalledTimes(1)
    expect(pushUpdate).toHaveBeenCalledWith('none')
  })

  it('unfreezes the same live verse in place instead of jumping to previewRef', () => {
    const v5: VerseRef = { book: 22, chapter: 1, verse: 5 }
    const v9: VerseRef = { book: 22, chapter: 1, verse: 9 }
    const { stub, pushUpdate } = createStubDisplay({
      visible: true,
      frozen: true,
      liveRef: v5,
      previewRef: v9
    })

    DisplayManager.prototype.freezeVerse.call(stub, v5)

    expect(stub.visible).toBe(true)
    expect(stub.frozen).toBe(false)
    expect(stub.liveRef).toEqual(v5)
    expect(stub.previewRef).toEqual(v9)
    expect(pushUpdate).toHaveBeenCalledWith('none')
  })

  it('shows and immediately freezes a non-live verse atomically in one push', () => {
    const v4: VerseRef = { book: 22, chapter: 1, verse: 4 }
    const v5: VerseRef = { book: 22, chapter: 1, verse: 5 }
    const { stub, pushUpdate, addHistory, saveConfig, syncDisplayOutputs } = createStubDisplay({
      visible: true,
      frozen: false,
      liveRef: v5,
      previewRef: v5
    })

    DisplayManager.prototype.freezeVerse.call(stub, v4)

    expect(stub.visible).toBe(true)
    expect(stub.frozen).toBe(true)
    expect(stub.liveRef).toEqual(v4)
    expect(stub.previewRef).toEqual(v4)
    expect(stub.partIndex).toBe(0)
    expect(stub.store.config.lastRef).toEqual(v4)
    expect(saveConfig).toHaveBeenCalledTimes(1)
    expect(addHistory).toHaveBeenCalledWith(v4)
    expect(syncDisplayOutputs).not.toHaveBeenCalled()
    expect(pushUpdate).toHaveBeenCalledTimes(1)
    expect(pushUpdate).toHaveBeenCalledWith('advance')
  })

  it('uses start transition when freezing a verse while live output is hidden', () => {
    const v4: VerseRef = { book: 22, chapter: 1, verse: 4 }
    const { stub, pushUpdate, syncDisplayOutputs } = createStubDisplay({
      visible: false,
      frozen: false,
      liveRef: v4,
      previewRef: v4
    })

    DisplayManager.prototype.freezeVerse.call(stub, v4)

    expect(stub.visible).toBe(true)
    expect(stub.frozen).toBe(true)
    expect(syncDisplayOutputs).toHaveBeenCalledTimes(1)
    expect(pushUpdate).toHaveBeenCalledWith('start')
  })

  it('treats endVerse equal to verse as the same live verse', () => {
    const v5Range: VerseRef = { book: 22, chapter: 1, verse: 5, endVerse: 5 }
    const v5: VerseRef = { book: 22, chapter: 1, verse: 5 }
    const { stub, pushUpdate } = createStubDisplay({
      visible: true,
      frozen: false,
      liveRef: v5Range,
      previewRef: v5
    })

    DisplayManager.prototype.freezeVerse.call(stub, v5)

    expect(stub.frozen).toBe(true)
    expect(pushUpdate).toHaveBeenCalledWith('none')
  })
})
