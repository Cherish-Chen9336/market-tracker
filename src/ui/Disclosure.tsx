import type { ReactNode } from 'react'

/** A heading that opens the text under it. It is the browser's own <details> element, so the keyboard and screen readers work without extra code. Closed at first. */
export function Disclosure({ summary, children, open = false, className = '' }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={`disclosure ${className}`.trim()} open={open || undefined}>
      <summary>{summary}</summary>
      <div className="disclosure-body">{children}</div>
    </details>
  )
}
