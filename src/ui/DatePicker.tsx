import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarIcon } from './icons.tsx'
import { usePopup } from './usePopup.ts'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const ISO = /^\d{4}-\d{2}-\d{2}$/

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
/** A real calendar day written year-month-day, or null. */
export function parseDay(text: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return null
  const y = +m[1]
  const mo = +m[2]
  const d = +m[3]
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { y, m: mo, d } : null
}
const fromDate = (t: Date) => iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
const addDays = (s: string, n: number) => {
  const p = parseDay(s)!
  return fromDate(new Date(Date.UTC(p.y, p.m - 1, p.d + n)))
}
const addMonths = (s: string, n: number) => {
  const p = parseDay(s)!
  const t = p.y * 12 + (p.m - 1) + n
  const y = Math.floor(t / 12)
  const m = t % 12
  return iso(y, m + 1, Math.min(p.d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))
}
/** Monday = 0 … Sunday = 6 */
const weekday = (s: string) => {
  const p = parseDay(s)!
  return (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7
}

/**
 * A date field for computers: a typing field (year-month-day) with a calendar button that opens a calendar. Typing works as before and the same engine messages appear
 * (anything that is not year-month-day counts as "no date", exactly as a browser date field reports it; a real day outside the data is passed on and the engine says so).
 * Days outside min and max are greyed and cannot be chosen in the calendar; weekends can (the engine moves the start to the next trading day, as before).
 * Calendar keys: arrows move a day or a week, Home and End go to the start and end of the week, Page Up and Page Down change the month (with Shift, the year),
 * Enter chooses, Escape closes and puts focus back on the calendar button. Reports like a browser input: `onChange({ target: { value } })`.
 */
export function DatePicker({ value, min, max, onChange, label }: { value: string; min?: string; max?: string; onChange: (e: { target: { value: string } }) => void; label: string }) {
  const id = useId()
  const root = useRef<HTMLSpanElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLTableSectionElement>(null)
  const [draft, setDraft] = useState(value)
  const lastEmitted = useRef(value)
  const [open, setOpen] = useState(false)
  const [focusDay, setFocusDay] = useState('')
  const wantFocus = useRef(false)
  const style = usePopup(root, popup, root, open, () => setOpen(false))

  // A value changed from outside (not by this field's own typing) replaces what is shown.
  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value
      setDraft(value)
    }
  }, [value])

  const clamp = (s: string) => (min && s < min ? min : max && s > max ? max : s)
  const inRange = (s: string) => (!min || s >= min) && (!max || s <= max)
  const emit = (v: string) => {
    lastEmitted.current = v
    onChange({ target: { value: v } })
  }
  const type = (text: string) => {
    setDraft(text)
    emit(ISO.test(text.trim()) ? text.trim() : '')
  }
  const invalid = draft.trim() !== '' && !ISO.test(draft.trim())

  const openCalendar = () => {
    const start = parseDay(value) ? clamp(value) : clamp(max ?? fromDate(new Date()))
    setFocusDay(start)
    wantFocus.current = true
    setOpen(true)
  }
  const closeCalendar = (back: boolean) => {
    setOpen(false)
    if (back) button.current?.focus()
  }
  const pick = (s: string) => {
    setDraft(s)
    emit(s)
    closeCalendar(true)
  }
  // Keyboard moves put the focus on the day that became current.
  useLayoutEffect(() => {
    if (open && wantFocus.current) {
      // A pop-up that has not been placed yet is hidden and cannot take focus; the request stays until it worked.
      const day = grid.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"]`)
      day?.focus()
      if (day && document.activeElement === day) wantFocus.current = false
    }
  })
  const go = (s: string) => {
    wantFocus.current = true
    setFocusDay(clamp(s))
  }
  const onGridKey = (e: KeyboardEvent<HTMLElement>) => {
    const k = e.key
    let next: string | null = null
    if (k === 'ArrowLeft') next = addDays(focusDay, -1)
    else if (k === 'ArrowRight') next = addDays(focusDay, 1)
    else if (k === 'ArrowUp') next = addDays(focusDay, -7)
    else if (k === 'ArrowDown') next = addDays(focusDay, 7)
    else if (k === 'PageUp') next = addMonths(focusDay, e.shiftKey ? -12 : -1)
    else if (k === 'PageDown') next = addMonths(focusDay, e.shiftKey ? 12 : 1)
    else if (k === 'Home') next = addDays(focusDay, -weekday(focusDay))
    else if (k === 'End') next = addDays(focusDay, 6 - weekday(focusDay))
    if (next !== null) {
      e.preventDefault()
      go(next)
    }
  }

  const p = focusDay ? parseDay(focusDay) : null
  const today = fromDate(new Date())
  const rows: { date: string; day: number; inMonth: boolean }[][] = []
  if (open && p) {
    const lead = weekday(iso(p.y, p.m, 1))
    for (let r = 0; r < 6; r++) {
      const row = []
      for (let c = 0; c < 7; c++) {
        const date = addDays(iso(p.y, p.m, 1), r * 7 + c - lead)
        const q = parseDay(date)!
        row.push({ date, day: q.d, inMonth: q.m === p.m })
      }
      rows.push(row)
    }
  }
  const monthStart = p ? iso(p.y, p.m, 1) : ''
  const monthEnd = p ? addDays(addMonths(monthStart, 1), -1) : ''
  const chosen = ISO.test(draft.trim()) ? draft.trim() : ''

  return (
    <span className="control date-control" ref={root}>
      <input
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="YYYY-MM-DD"
        value={draft}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && e.altKey) {
            e.preventDefault()
            openCalendar()
          }
        }}
      />
      <button type="button" ref={button} className="date-button" aria-label={`Choose ${label.toLowerCase()} from a calendar`} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? closeCalendar(false) : openCalendar())}>
        <CalendarIcon className="date-button-icon" />
      </button>
      <span id={`${id}-hint`} className={invalid ? 'field-hint' : 'sr-only'}>
        {invalid ? 'Write the date as year-month-day, for example 2016-12-24.' : 'Write the date as year-month-day, or use the calendar button.'}
      </span>
      {open && p && (
        <div
          className="pop cal"
          role="dialog"
          aria-label={`Choose ${label.toLowerCase()}`}
          ref={popup}
          style={style}
          onClick={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              closeCalendar(true)
            }
          }}
          onBlur={(e) => {
            // Focus moving out of the calendar (Tab) closes it; focus going to the calendar button is its own click.
            if (e.relatedTarget instanceof Node && !popup.current?.contains(e.relatedTarget) && e.relatedTarget !== button.current) setOpen(false)
          }}
        >
          <div className="cal-head">
            <button type="button" aria-label="Previous year" disabled={!!min && addDays(addMonths(monthStart, -11), -1) < min} onClick={() => setFocusDay(clamp(addMonths(focusDay, -12)))}>
              «
            </button>
            <button type="button" aria-label="Previous month" disabled={!!min && monthStart <= min} onClick={() => setFocusDay(clamp(addMonths(focusDay, -1)))}>
              ‹
            </button>
            <div className="cal-title" id={`${id}-title`} aria-live="polite">
              {MONTHS[p.m - 1]} {p.y}
            </div>
            <button type="button" aria-label="Next month" disabled={!!max && monthEnd >= max} onClick={() => setFocusDay(clamp(addMonths(focusDay, 1)))}>
              ›
            </button>
            <button type="button" aria-label="Next year" disabled={!!max && addMonths(monthStart, 12) > max} onClick={() => setFocusDay(clamp(addMonths(focusDay, 12)))}>
              »
            </button>
          </div>
          <table role="grid" aria-labelledby={`${id}-title`} onKeyDown={onGridKey}>
            <thead>
              <tr>
                {SHORT.map((s, i) => (
                  <th key={s} scope="col" abbr={WEEKDAYS[i]}>
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={grid}>
              {rows.map((row) => (
                <tr key={row[0].date}>
                  {row.map((cell, c) => {
                    const off = !inRange(cell.date)
                    return (
                      <td key={cell.date} role="gridcell">
                        <button
                          type="button"
                          className={`day${cell.inMonth ? '' : ' outside-month'}${cell.date === today ? ' today' : ''}`}
                          data-day={cell.date}
                          tabIndex={cell.date === focusDay ? 0 : -1}
                          disabled={off}
                          aria-selected={cell.date === chosen}
                          aria-label={`${cell.day} ${MONTHS[parseDay(cell.date)!.m - 1]} ${parseDay(cell.date)!.y}, ${WEEKDAYS[c]}${off ? ', not in the data' : ''}${cell.date === today ? ', today' : ''}`}
                          onClick={() => pick(cell.date)}
                        >
                          {cell.day}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cal-foot">
            {min && (
              <button type="button" onClick={() => pick(min)}>
                First data day
              </button>
            )}
            {max && (
              <button type="button" onClick={() => pick(max)}>
                Latest data day
              </button>
            )}
          </div>
          {min && max && (
            <p className="cal-range">
              Data runs {min} to {max}.
            </p>
          )}
        </div>
      )}
    </span>
  )
}
