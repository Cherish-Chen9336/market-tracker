// jsdom says its pointer is a fine one, which would make every screen draw the page's own drop-downs and calendar. The existing screen tests drive the browser's own
// select and date field, so by default a test runs on a touch-like device (coarse pointer); a test of the computer path asks for a fine pointer with `usePointer('fine')`.
// Like a real browser, the mock tells every listener of `(pointer: fine)` / `(pointer: coarse)` when the pointer changes, so a test can switch the device while a screen
// is shown (`usePointer` called again fires the 'change' events inside act()).
import { act } from '@testing-library/react'
import { afterEach } from 'vitest'

let pointer: 'fine' | 'coarse' = 'coarse'
type Listener = (e: { matches: boolean; media: string }) => void
const listeners = new Map<string, Set<Listener>>()

export const usePointer = (kind: 'fine' | 'coarse') => {
  if (kind === pointer) return
  pointer = kind
  act(() => {
    for (const [query, set] of listeners) {
      const m = /\(pointer:\s*(fine|coarse)\)/.exec(query)
      if (m) for (const l of [...set]) l({ matches: m[1] === pointer, media: query })
    }
  })
}
const original = window.matchMedia?.bind(window)
window.matchMedia = ((query: string) => {
  const m = /\(pointer:\s*(fine|coarse)\)/.exec(query)
  if (m) {
    const set = listeners.get(query) ?? new Set<Listener>()
    listeners.set(query, set)
    return {
      get matches() {
        return m[1] === pointer
      },
      media: query,
      onchange: null,
      addEventListener: (type: string, l: Listener) => type === 'change' && set.add(l),
      removeEventListener: (type: string, l: Listener) => type === 'change' && set.delete(l),
      addListener: (l: Listener) => set.add(l),
      removeListener: (l: Listener) => set.delete(l),
      dispatchEvent: () => false,
    }
  }
  return original ? original(query) : { matches: false, media: query, addEventListener() {}, removeEventListener() {} }
}) as typeof window.matchMedia
afterEach(() => {
  pointer = 'coarse'
})
