import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => 'C:/tmp'
  }
}))

import { VoiceManager } from '../src/main/voiceManager'
import { DEFAULT_VOICE } from '../src/shared/defaults'
import type { BibleDatabase } from '../src/main/bibleDb'

const mockDb = {
  search: () => ({ results: [], totalCount: 0 })
} as unknown as BibleDatabase

describe('VoiceManager manual click override', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('suppresses automatic match events during manual override window while keeping transcripts, then resumes', () => {
    vi.useFakeTimers()
    const vm = new VoiceManager(
      () => ({ ...DEFAULT_VOICE, cooldownMs: 300, pauseOnManualClick: true }),
      () => 'KJV',
      mockDb
    )
    const matches: unknown[] = []
    vm.on('match', (m) => matches.push(m))

    // Normal match fires immediately
    vm.testTranscript('Matthew 5:11')
    expect(matches).toHaveLength(1)

    // Operator clicks another verse manually -> 3500ms override window starts
    vm.notifyManualOverride(3500)
    expect(vm.isManualOverrideActive()).toBe(true)

    // Trailing ambient partial repeats or shifts inside cooldown window
    vi.advanceTimersByTime(1000)
    vm.testTranscript('John 3:16')
    expect(matches).toHaveLength(1)
    expect(vm.getStatus().lastTranscriptEn).toBe('John 3:16')
    expect(vm.getStatus().lastMatch?.ref.book).toBe(43) // transcript + card still updated

    // After override expires, voice auto-jump resumes normally
    vi.advanceTimersByTime(2600)
    expect(vm.isManualOverrideActive()).toBe(false)
    vm.testTranscript('Romans 8:28')
    expect(matches).toHaveLength(2)
  })

  it('does not suppress matches when pauseOnManualClick is false', () => {
    vi.useFakeTimers()
    const vm = new VoiceManager(
      () => ({ ...DEFAULT_VOICE, cooldownMs: 300, pauseOnManualClick: false }),
      () => 'KJV',
      mockDb
    )
    const matches: unknown[] = []
    vm.on('match', (m) => matches.push(m))

    vm.notifyManualOverride(3500)
    vm.testTranscript('Matthew 5:11')
    expect(matches).toHaveLength(1)
  })

  it('merges paused split Tamil utterances via 8s rolling context', () => {
    vi.useFakeTimers()
    const vm = new VoiceManager(
      () => ({ ...DEFAULT_VOICE, cooldownMs: 300 }),
      () => 'KJV',
      mockDb
    )
    const matches: Array<{ matched: { ref: { book: number; chapter: number; verse: number }; engine?: string } }> = []
    vm.on('match', (m) => matches.push(m))

    vm.testTranscript('மத்தேயுவில் எடுத்துக்கொள்ளுங்கள்')
    expect(matches).toHaveLength(0)

    vi.advanceTimersByTime(1500)
    vm.testTranscript('அஞ்சு பதினொண்ணு')
    expect(matches).toHaveLength(1)
    expect(matches[0].matched.ref).toEqual({ book: 40, chapter: 5, verse: 11 })
    expect(matches[0].matched.engine).toBe('rolling')
  })

  it('uses custom mispronunciation aliases in VoiceManager', () => {
    const vm = new VoiceManager(
      () => ({ ...DEFAULT_VOICE, cooldownMs: 300, customAliases: [{ phrase: 'தெசலோனிக்கு', bookId: 52 }] }),
      () => 'KJV',
      mockDb
    )
    const matches: Array<{ matched: { ref: { book: number; chapter: number; verse: number } } }> = []
    vm.on('match', (m) => matches.push(m))
    vm.testTranscript('தெசலோனிக்கு 5 16')
    expect(matches).toHaveLength(1)
    expect(matches[0].matched.ref).toEqual({ book: 52, chapter: 5, verse: 16 })
  })
})
