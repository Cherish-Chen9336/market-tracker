import { useEffect, useState, type ReactNode } from 'react'

export const WIDE_FROM = 700

const isWide = () => typeof window === 'undefined' || window.innerWidth >= WIDE_FROM

/**
 * The settings panel. It is the browser's own <details> element: always open on a wide screen (where it is a panel at the left),
 * closed at first on a phone (where it is one line, "Edit settings ...", so the results come first). Crossing the width
 * limit (turning the phone) sets it again; otherwise a person's own opening or closing is kept.
 */
export function SettingsPanel({ brief, children }: { brief: ReactNode; children: ReactNode }) {
  const [wide, setWide] = useState(isWide)
  const [open, setOpen] = useState(isWide)
  useEffect(() => {
    let was = isWide()
    const onResize = () => {
      const now = isWide()
      if (now !== was) {
        was = now
        setWide(now)
        setOpen(now)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return (
    <details className="settings-panel" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      {/* On a wide screen the panel is always open: its heading is not a button and is skipped by the Tab key. */}
      <summary tabIndex={wide ? -1 : undefined} onClick={wide ? (e) => e.preventDefault() : undefined}>
        <span className="settings-brief">Edit settings · {brief}</span>
      </summary>
      <div className="settings-body">{children}</div>
    </details>
  )
}
