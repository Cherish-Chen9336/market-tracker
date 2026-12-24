import { useEffect, useRef, useState, type ReactNode } from 'react'

export const WIDE_FROM = 700

const isWide = () => typeof window === 'undefined' || window.innerWidth >= WIDE_FROM

/**
 * The settings panel. It is the browser's own <details> element: always open on a wide screen (where it is a panel at the left),
 * closed at first on a phone (where it is one line, "Edit settings ...", so the results come first). A person's own opening or
 * closing on the phone is remembered separately from the screen width, so turning the phone to wide and back keeps it. If a field
 * inside the panel has focus when the screen becomes narrow, the panel stays open (the focused field is never hidden).
 */
export function SettingsPanel({ brief, children }: { brief: ReactNode; children: ReactNode }) {
  const [wide, setWide] = useState(isWide)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const box = useRef<HTMLDetailsElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let was = wide
    const onResize = () => {
      const now = isWide()
      if (now === was) return
      was = now
      setWide(now)
      if (!now && body.current?.contains(document.activeElement)) setPhoneOpen(true)
    }
    // The width may have crossed the line between the first render and now: reconcile it once when subscribing.
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const open = wide || phoneOpen
  return (
    <details
      ref={box}
      className="settings-panel"
      open={open}
      onToggle={(e) => {
        // A native change (browser Find revealing a hidden field, or any other toggle) is copied into the state, so one click always flips what is seen.
        if (!wide) setPhoneOpen(e.currentTarget.open)
      }}
    >
      {/* On a wide screen the panel is always open: its heading is not a button and is skipped by the Tab key. */}
      <summary
        tabIndex={wide ? -1 : undefined}
        onClick={(e) => {
          // The panel's state is kept here, not read back from the browser: a click (or Enter or Space) only flips the phone's own choice.
          e.preventDefault()
          if (wide) return
          // Closing hides the fields: if one has focus, focus goes to the heading first, so it is never left on a hidden field.
          if (open && body.current?.contains(document.activeElement)) e.currentTarget.focus()
          setPhoneOpen(!open)
        }}
      >
        <span className="settings-brief">Edit settings · {brief}</span>
      </summary>
      <div className="settings-body" ref={body}>{children}</div>
    </details>
  )
}
