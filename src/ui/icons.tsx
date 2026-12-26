/** Small pictures drawn in the page itself (inline <svg>): no image file and no data: address, so they show under any strict content policy. They take the text colour. */
export function Chevron({ className = 'select-chevron' }: { className?: string }) {
  return (
    <svg className={className} width="12" height="8" viewBox="0 0 12 8" aria-hidden="true" focusable="false">
      <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function CalendarIcon({ className = 'date-icon' }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M8 3v4M16 3v4M3 10h18" />
      </g>
    </svg>
  )
}
