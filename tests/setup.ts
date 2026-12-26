// jsdom says its pointer is a fine one, which would make every screen draw the page's own drop-downs and calendar. The existing screen tests drive the browser's own
// select and date field, so by default a test runs on a touch-like device (coarse pointer); a test of the computer path asks for a fine pointer with `usePointer('fine')`.
import { afterEach } from 'vitest'

let pointer: 'fine' | 'coarse' = 'coarse'
export const usePointer = (kind: 'fine' | 'coarse') => {
  pointer = kind
}
const original = window.matchMedia?.bind(window)
window.matchMedia = ((query: string) => {
  const m = /\(pointer:\s*(fine|coarse)\)/.exec(query)
  if (m) return { matches: m[1] === pointer, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
  return original ? original(query) : { matches: false, media: query, addEventListener() {}, removeEventListener() {} }
}) as typeof window.matchMedia
afterEach(() => {
  pointer = 'coarse'
})
