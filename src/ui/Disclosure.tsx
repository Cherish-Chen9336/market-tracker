import { useState, type ReactNode } from 'react'

/** A heading that opens the text under it (optionally with `openOnly`: something shown only while open). It is the browser's own <details> element, so the keyboard and screen readers work without extra code. Closed at first. */
export function Disclosure({ summary, children, open = false, className = '', openOnly = null }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string; openOnly?: ReactNode }) {
  const [isOpen, setIsOpen] = useState(open)
  return (
    <details className={`disclosure ${className}`.trim()} open={open || undefined} onToggle={(e) => setIsOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {/* `openOnly` is made only while the heading is open (the advice note and limits that belong to what is shown inside). */}
      <div className="disclosure-body">
        {children}
        {isOpen ? openOnly : null}
      </div>
    </details>
  )
}

/**
 * Like `Disclosure`, but its content is made only while it is open, so a calculation inside it costs nothing (and is not repeated on
 * every keystroke) until it is opened. Closed at first. The open state follows the element itself, so a click, the keyboard and the
 * browser's own find all work.
 */
export function LazyDisclosure({ summary, children, className = '', testId }: { summary: ReactNode; children: () => ReactNode; className?: string; testId?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className={`disclosure ${className}`.trim()} data-testid={testId} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      <div className="disclosure-body">{open ? children() : null}</div>
    </details>
  )
}
