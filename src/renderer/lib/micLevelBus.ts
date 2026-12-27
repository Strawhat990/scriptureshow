/**
 * Zero-re-render pub/sub for live mic RMS VU meter levels.
 * Keeps 15.6 Hz AudioWorklet updates completely out of top-level React state in App.tsx.
 */
type Listener = (level: number) => void
const listeners = new Set<Listener>()
let currentLevel = 0

export function publishMicLevel(level: number): void {
  currentLevel = level
  for (const fn of listeners) fn(level)
}

export function subscribeMicLevel(fn: Listener): () => void {
  listeners.add(fn)
  fn(currentLevel)
  return () => { listeners.delete(fn) }
}
