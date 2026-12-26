import { useLayoutEffect, useEffect, useState, type CSSProperties, type RefObject } from 'react'

/**
 * Where a pop-up sits: fixed to the window (so no scroll box or card can clip it), under its field and as wide as the field at least, flipped above when there is no room
 * below (or slid up over the field when there is room on neither side), kept inside the window sideways. It follows the field when the page scrolls or the window changes size, and closes if the field has scrolled out of sight.
 * It closes on a click or touch outside `rootRef`.
 */
type Box = { left: number; top: number; right: number; bottom: number }
const meet = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })
const empty = (b: Box) => b.right <= b.left || b.bottom <= b.top

/**
 * True when a field cannot be seen at all: it lies outside the window (either direction) or is scrolled out of every box that clips it.
 * A field with no size (a test without layout) counts as seen. A field only partly hidden counts as seen.
 */
export function isOutOfSight(anchor: HTMLElement, vw: number, vh: number): boolean {
  const r = anchor.getBoundingClientRect()
  if (r.width === 0 && r.height === 0) return false
  let seen: Box = meet({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }, { left: 0, top: 0, right: vw, bottom: vh })
  if (empty(seen)) return true
  for (let el = anchor.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const c = getComputedStyle(el)
    if (c.overflowX === 'visible' && c.overflowY === 'visible') continue
    const b = el.getBoundingClientRect()
    seen = meet(seen, { left: c.overflowX === 'visible' ? -Infinity : b.left, right: c.overflowX === 'visible' ? Infinity : b.right, top: c.overflowY === 'visible' ? -Infinity : b.top, bottom: c.overflowY === 'visible' ? Infinity : b.bottom })
    if (empty(seen)) return true
  }
  return false
}

/** A quick double click on a list row: the second click must not reach whatever lies under the list that the first click closed. */
export function swallowDoubleClick(): void {
  const h = (e: MouseEvent) => {
    if (e.detail > 1) {
      e.stopPropagation()
      e.preventDefault()
    }
  }
  window.addEventListener('click', h, true)
  window.setTimeout(() => window.removeEventListener('click', h, true), 500)
}

export function usePopup(anchor: RefObject<HTMLElement | null>, popup: RefObject<HTMLElement | null>, rootRef: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', top: 0, left: 0, visibility: 'hidden' })
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const a = anchor.current
      const p = popup.current
      if (!a || !p) return
      const r = a.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      if (isOutOfSight(a, vw, vh)) {
        onClose()
        return
      }
      const w = p.offsetWidth
      const h = p.offsetHeight
      let top = r.bottom + 6
      if (top + h > vh - 8 && r.top - 6 - h >= 8) top = r.top - 6 - h
      else if (top + h > vh - 8) top = Math.max(8, vh - 8 - h) // no room on either side: slide up over the field, inside the window
      const left = Math.max(8, Math.min(r.left, vw - 8 - w))
      setStyle({ position: 'fixed', top, left, minWidth: r.width, maxHeight: Math.max(160, vh - 16), visibility: 'visible' })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    // The pop-up can change size after it first shows (fonts, a longer list); it is placed again then.
    const watch = typeof ResizeObserver === 'function' && popup.current ? new ResizeObserver(place) : null
    if (watch && popup.current) watch.observe(popup.current)
    return () => {
      watch?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
    // onClose is set by the caller each render; the placement only needs to run when the pop-up opens.
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  return style
}
