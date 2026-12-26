import { useEffect, useRef, useState, type ReactNode } from 'react'

export const WIDE_FROM = 700

const isWide = () => typeof window === 'undefined' || window.innerWidth >= WIDE_FROM

/**
 * The settings panel. It is the browser's own <details> element: always open on a wide screen (where it is a panel at the left),
 * closed at first on a phone (where it is one line, "Edit settings ...", so the results come first). A person's own opening or
 * closing on the phone is remembered separately from the screen width, so turning the phone to wide and back keeps it. If a field
 * inside the panel has focus when the screen becomes narrow, the panel stays open (the focused field is never hidden).
 */
export function SettingsPanel({ brief, children, onOpenChange }: { brief: ReactNode; children: ReactNode; onOpenChange?: (open: boolean) => void }) {
  const [wide, setWide] = useState(isWide)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const box = useRef<HTMLDetailsElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLElement>(null)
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
  }, [])
  const open = wide || phoneOpen
  // The screen is told whether the panel is open, so a line that belongs to the panel is drawn once, in the place that is visible.
  useEffect(() => {
    onOpenChange?.(open)
  }, [open, onOpenChange])
  return (
    <details
      ref={box}
      className="settings-panel"
      open={open}
      onToggle={(e) => {
        // A native change (browser Find revealing a hidden field, or any other toggle) is copied into the state, so one click always flips what is seen.
        if (wide) return
        setPhoneOpen(e.currentTarget.open)
        // A native close must not leave focus on a field that is now hidden.
        if (!e.currentTarget.open && body.current?.contains(document.activeElement)) head.current?.focus()
      }}
    >
      {/* On a wide screen the panel is always open: its heading is not a button and is skipped by the Tab key. */}
      <summary
        ref={head}
        tabIndex={wide ? -1 : undefined}
        onClick={(e) => {
          // The browser's own toggle is cancelled; the click flips what the element shows right now (even if the browser changed it a moment ago) and the state follows.
          e.preventDefault()
          if (wide) return
          const now = box.current ? box.current.open : open
          // Closing hides the fields: if one has focus, focus goes to the heading first, so it is never left on a hidden field.
          if (now && body.current?.contains(document.activeElement)) e.currentTarget.focus()
          if (box.current) box.current.open = !now
          setPhoneOpen(!now)
        }}
      >
        <span className="settings-brief">Edit settings · {brief}</span>
      </summary>
      <div className="settings-body" ref={body}>{children}</div>
    </details>
  )
}
