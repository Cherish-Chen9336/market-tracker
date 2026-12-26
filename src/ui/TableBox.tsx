import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Whether the box has columns out of sight to the right, and whether it has been scrolled sideways at all. */
export function measureBox(box: { scrollWidth: number; clientWidth: number; scrollLeft: number }): { more: boolean; scrolled: boolean } {
  const more = box.scrollWidth > box.clientWidth + 1 && box.scrollLeft + box.clientWidth < box.scrollWidth - 2
  return { more, scrolled: box.scrollLeft > 2 }
}

/**
 * The one scroll box for every data table. It is a named region the keyboard can reach (so the arrow keys scroll it), the table scrolls sideways
 * inside it instead of widening the page, and a short hint under it shows only while columns are hidden. The hint is for the eye only
 * (aria-hidden): the box is already announced as a named region, so a screen reader hears nothing twice.
 * `tall` bounds a long table to 260px high, scrolling inside the box with the column headings kept in view (the old behaviour of the long lists);
 * `bare` leaves out the frame, for a small table that sits inside a card of its own.
 */
export function TableBox({ label, testId, tall = false, bare = false, children }: { label: string; testId?: string; tall?: boolean; bare?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState({ more: false, scrolled: false })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const update = () => {
      const next = measureBox(el)
      setState((old) => (old.more === next.more && old.scrolled === next.scrolled ? old : next))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    // The box or the table inside it changes size: the window, a disclosure opening, new rows, a new amount.
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    watcher?.observe(el)
    if (el.firstElementChild) watcher?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      watcher?.disconnect()
    }
  }, [])
  return (
    <div className="table-wrap">
      <div className={`table-box${tall ? ' tall' : ''}${bare ? ' bare' : ''}`} ref={box} tabIndex={0} role="region" aria-label={label} data-testid={testId} data-scrolled={state.scrolled ? '' : undefined}>
        {children}
      </div>
      {state.more && (
        <p className="scroll-hint" aria-hidden="true" data-testid="scroll-hint">
          Scroll sideways to see all columns →
        </p>
      )}
    </div>
  )
}
