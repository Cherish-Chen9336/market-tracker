import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { PeriodKey } from '../../scripts/periods.ts'
import type { SnapshotCompany } from '../../scripts/types.ts'
import { signedPercent } from './colors.ts'
import { searchCompanies, sortCompanies, type SortKey } from './model.ts'

/** A key press that belongs to an input method (IME) composing text: it must not act as Enter, Escape or an arrow key. */
const composing = (e: ReactKeyboardEvent): boolean => e.nativeEvent.isComposing || e.keyCode === 229

const colourOf = (change: number | null): string | undefined => (change === null ? undefined : change > 0 ? 'var(--gain)' : change < 0 ? 'var(--loss)' : undefined)

/** The listed companies: all of them, or those that match the typed text; in the chosen order, except that an exact ticker is always first. */
export function browseRows(companies: SnapshotCompany[], query: string, key: SortKey, descending: boolean, period: PeriodKey): SnapshotCompany[] {
  const q = query.trim().toLowerCase()
  const matching = q === '' ? companies : searchCompanies(companies, query)
  const sorted = sortCompanies(matching, key, descending, period)
  if (q === '') return sorted
  const exact = sorted.findIndex((c) => c.ticker.toLowerCase() === q)
  return exact > 0 ? [sorted[exact], ...sorted.slice(0, exact), ...sorted.slice(exact + 1)] : sorted
}

const SEARCH_ICON = (
  <svg className="search-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

/**
 * "Search or browse": a button-like field that opens, only when asked, a panel with a typing field, three sort choices and every company
 * of the index as a row. On a computer it is a card under the field; on a phone it fills the screen. Focus stays inside it until it is
 * closed (Close, Escape, or picking a row), and then returns to the field.
 */
export function SearchOrBrowse({
  companies,
  period,
  periodWords,
  shareLabel,
  members,
  open,
  onOpenChange,
  onPick,
  triggerRef,
  openerRef,
}: {
  companies: SnapshotCompany[]
  period: PeriodKey
  /** The period in words for a screen reader ("1-day"). */
  periodWords: string
  shareLabel: string
  /** The "today's members only" line shown at the top of the panel on 5Y and 10Y. */
  members: ReactNode | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (c: SnapshotCompany) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  /** The control that opened the panel (the field, or a link elsewhere on the page): focus goes back to it on close. Set by whoever opens. */
  openerRef: RefObject<HTMLElement | null>
}) {
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('share')
  const [descending, setDescending] = useState(true)
  const layerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelId = useId()

  const rows = useMemo(() => browseRows(companies, query, sortKey, descending, period), [companies, query, sortKey, descending, period])
  const typed = query.trim() !== ''
  const count = typed ? (rows.length === 0 ? 'No companies found.' : `${rows.length} ${rows.length === 1 ? 'company' : 'companies'} found.`) : `${rows.length} companies listed.`

  const close = () => {
    onOpenChange(false)
    setQuery('')
  }

  // While the panel is open the page behind it is inert (cannot be reached or pressed), the page cannot scroll, and the panel
  // is sized to the visible part of the screen. Everything is put back when it closes, and focus goes back to whatever opened it.
  useEffect(() => {
    if (!open) return
    const layer = layerRef.current
    const root = document.documentElement
    const body = document.body
    const inerted: Element[] = []
    for (const el of Array.from(body.children)) {
      if (el === layer || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.hasAttribute('inert')) continue
      el.setAttribute('inert', '')
      inerted.push(el)
    }
    const old = { overflow: root.style.overflow, paddingRight: root.style.paddingRight, bodyOverflow: body.style.overflow }
    const bar = window.innerWidth - root.clientWidth
    if (bar > 0) root.style.paddingRight = `${bar + (parseFloat(getComputedStyle(root).paddingRight) || 0)}px`
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    const vv = window.visualViewport
    const fit = () => {
      if (!layer || !vv) return
      layer.style.setProperty('--vv-h', `${vv.height}px`)
      layer.style.setProperty('--vv-top', `${vv.offsetTop}px`)
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    // Focus that still escapes (browser chrome, an assistive tool) is brought back into the panel.
    const onFocusIn = (e: FocusEvent) => {
      if (layer && e.target instanceof Node && !layer.contains(e.target)) inputRef.current?.focus()
    }
    document.addEventListener('focusin', onFocusIn)
    inputRef.current?.focus()
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      for (const el of inerted) el.removeAttribute('inert')
      root.style.overflow = old.overflow
      root.style.paddingRight = old.paddingRight
      body.style.overflow = old.bodyOverflow
      // Back to the control that opened the panel; if it is gone (a pick removed it), to the field.
      const opener = openerRef.current
      const back = opener && opener.isConnected ? opener : triggerRef.current
      back?.focus()
    }
  }, [open, openerRef, triggerRef])

  const sortBy = (key: SortKey) => {
    if (key === sortKey) setDescending(!descending)
    else {
      setSortKey(key)
      setDescending(key !== 'name')
    }
  }
  const direction = (key: SortKey) => (key === sortKey ? (key === 'name' ? (descending ? 'Z to A' : 'A to Z') : descending ? 'high to low' : 'low to high') : null)
  const arrow = (key: SortKey) => (key === sortKey ? (descending ? ' \u2193' : ' \u2191') : '')

  const choices: { key: SortKey; label: string }[] = [
    { key: 'share', label: 'Share' },
    { key: 'change', label: `Change (${period})` },
    { key: 'name', label: 'A to Z' },
  ]

  const onPanelKeyDown = (e: ReactKeyboardEvent) => {
    if (composing(e)) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (e.key === 'Tab' && panelRef.current) {
      // Focus stays inside the panel: Tab from the last control goes to the first and Shift+Tab the other way.
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input')]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const at = document.activeElement
      if (e.shiftKey && at === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && at === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (composing(e)) return
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const rowButtons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
    const at = rowButtons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    if (e.key === 'ArrowDown') rowButtons[Math.min(at + 1, rowButtons.length - 1)]?.focus()
    else if (at === 0) inputRef.current?.focus()
    else rowButtons[at - 1]?.focus()
  }

  const panel = (
    // The backdrop (the dimmed screen around the card on a computer) catches a press so that nothing under it is pressed; a click on it closes the panel.
    <div
      className="browse-layer"
      ref={layerRef}
      data-testid="browse-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div id={panelId} ref={panelRef} className="browse-panel" role="dialog" aria-modal="true" aria-label="Search or browse companies" onKeyDown={onPanelKeyDown} data-testid="browse-panel">
        <div className="browse-top">
          <label htmlFor={`${panelId}-q`} className="sr-only">
            Find a company (ticker or name)
          </label>
          <input
            id={`${panelId}-q`}
            ref={inputRef}
            type="search"
            value={query}
            placeholder="Type a ticker or a name"
            autoComplete="off"
            enterKeyHint="go"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (composing(e)) return
              if (e.key === 'Enter' && typed && rows[0]) {
                e.preventDefault()
                onPick(rows[0])
                close()
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                panelRef.current?.querySelector<HTMLButtonElement>('.browse-row')?.focus()
              }
            }}
          />
          <button type="button" className="browse-close" onClick={() => close()}>
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>
        <div className="browse-sort" role="group" aria-label="Sort by">
          <span className="browse-sort-label" aria-hidden="true">
            Sort by
          </span>
          {choices.map((c) => (
            <button key={c.key} type="button" aria-pressed={c.key === sortKey} title={c.key === 'share' ? shareLabel : undefined} onClick={() => sortBy(c.key)}>
              {c.label}
              <span aria-hidden="true">{arrow(c.key)}</span>
              {direction(c.key) && <span className="sr-only">, {direction(c.key)}</span>}
            </button>
          ))}
        </div>
        {members && (
          <p className="caption browse-members" data-testid="browse-members">
            {members}
          </p>
        )}
        <div className="sr-only" role="status" aria-live="polite" data-testid="search-status">
          {count}
        </div>
        <ul className="browse-list" data-testid="browse-list" aria-label="Companies" onKeyDown={onListKeyDown}>
          {rows.length === 0 && <li className="browse-none">No company found.</li>}
          {rows.map((c) => {
            const change = c.changes[period]
            return (
              <li key={c.ticker}>
                <button type="button" className="browse-row" onClick={() => { onPick(c); close() }}>
                  <span className="b-ticker">{c.ticker}</span> <span className="b-name">{c.name}</span> <span className="b-sector">{c.sector}</span>{' '}
                  <span className="b-share">
                    <span className="sr-only">Index share </span>
                    {c.share.toFixed(2)}%
                  </span>{' '}
                  <span className="b-change" style={{ color: colourOf(change) }}>
                    <span className="sr-only">Change over {periodWords} </span>
                    {signedPercent(change)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )

  return (
    <div className="search">
      <button
        ref={triggerRef}
        type="button"
        className="search-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          openerRef.current = triggerRef.current
          onOpenChange(true)
        }}
        onKeyDown={(e) => {
          if (composing(e)) return
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            openerRef.current = triggerRef.current
            onOpenChange(true)
          }
        }}
      >
        {SEARCH_ICON}
        <span>Search or browse</span>
      </button>
      {/* The panel sits beside the page (not inside it) so the page can be made inert while it is open. */}
      {open && createPortal(panel, document.body)}
    </div>
  )
}
