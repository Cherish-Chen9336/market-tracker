import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarIcon } from './icons.tsx'
import { usePopup } from './usePopup.ts'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
/** Today on the calendar on the wall (local time), as year-month-day. */
const localToday = () => {
  const n = new Date()
  return iso(n.getFullYear(), n.getMonth() + 1, n.getDate())
}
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
 * A date field for computers: a typing field (year-month-day) with a calendar button that opens a calendar. Typing works as before and the same engine messages appear.
 * Like a browser date field, anything that is not a real calendar day written year-month-day (a wrong shape, or a day that does not exist such as 2023-02-29) counts as
 * "no date": the typed text stays visible, the field is marked invalid, and the value reported is '' (the engine then says "Enter a start date.").
 * A real day outside the data is passed on and the engine says so.
 * Days outside min and max are greyed and cannot be chosen in the calendar; weekends can (the engine moves the start to the next trading day, as before).
 * Calendar keys: arrows move a day or a week, Home and End go to the start and end of the week, Page Up and Page Down change the month (with Shift, the year),
 * Enter chooses, Escape closes and puts focus back on the calendar button. Reports like a browser input: `onChange({ target: { value } })`.
 */
export function DatePicker({ value, min, max, onChange, label, id: given, labelled = false }: { value: string; min?: string; max?: string; onChange: (e: { target: { value: string } }) => void; label: string; id?: string; labelled?: boolean }) {
  const own = useId()
  const id = given ?? own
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
  const pressing = useRef(false)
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
    emit(parseDay(text.trim()) ? text.trim() : '')
  }
  const invalid = draft.trim() !== '' && !parseDay(draft.trim())

  const openCalendar = () => {
    const start = parseDay(value) ? clamp(value) : clamp(max ?? localToday())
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
  const today = localToday() // the local calendar day; movement uses UTC arithmetic on plain dates, which has no time zone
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
  const chosen = parseDay(draft.trim()) ? draft.trim() : ''

  return (
    <span
      className="control date-control"
      ref={root}
      data-ctl={id}
      onKeyDown={(e) => {
        // Escape anywhere in the picker (typing field, calendar button, calendar) closes the calendar; it goes no further, so a panel around the picker stays open.
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          e.stopPropagation()
          const inside = popup.current?.contains(document.activeElement) ?? false
          closeCalendar(inside)
        }
      }}
      onBlur={(e) => {
        // Focus leaving the whole picker (Tab or Shift+Tab out of the calendar, the typing field or the button) closes the calendar.
        // Focus going from inside the calendar to anything outside it (Shift+Tab back to the button included) closes it, except for a press on the button itself,
        // whose own click then closes it: otherwise the calendar would close here and open again there.
        const to = e.relatedTarget
        if (!open || !(to instanceof Node) || pressing.current) return
        const fromCalendar = popup.current?.contains(e.target as Node) ?? false
        if (!root.current?.contains(to) || (fromCalendar && !popup.current?.contains(to))) setOpen(false)
      }}
    >
      <input
        id={id}
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="YYYY-MM-DD"
        aria-label={labelled ? undefined : label}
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
      <button type="button" ref={button} className="date-button" aria-label={`Choose ${label.toLowerCase()} from a calendar`} aria-haspopup="dialog" aria-expanded={open}
        onMouseDown={() => {
          pressing.current = true
          window.setTimeout(() => (pressing.current = false), 400)
        }}
        onClick={() => {
          pressing.current = false
          if (open) closeCalendar(false)
          else openCalendar()
        }}
      >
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
          onMouseDown={(e) => e.preventDefault()} // a press on a greyed day or the title keeps focus where it is (on the days), and nothing closes
        >
          <div className="cal-head">
            <button type="button" aria-label="Previous year" disabled={!!min && addDays(addMonths(monthStart, -11), -1) < min} onClick={() => go(addMonths(focusDay, -12))}>
              «
            </button>
            <button type="button" aria-label="Previous month" disabled={!!min && monthStart <= min} onClick={() => go(addMonths(focusDay, -1))}>
              ‹
            </button>
            <div className="cal-title" id={`${id}-title`} aria-live="polite">
              {MONTHS[p.m - 1]} {p.y}
            </div>
            <button type="button" aria-label="Next month" disabled={!!max && monthEnd >= max} onClick={() => go(addMonths(focusDay, 1))}>
              ›
            </button>
            <button type="button" aria-label="Next year" disabled={!!max && addMonths(monthStart, 12) > max} onClick={() => go(addMonths(focusDay, 12))}>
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
                      <td key={cell.date} role="gridcell" aria-selected={cell.date === chosen}>
                        <button
                          type="button"
                          className={`day${cell.inMonth ? '' : ' outside-month'}${cell.date === today ? ' today' : ''}`}
                          data-day={cell.date}
                          tabIndex={cell.date === focusDay ? 0 : -1}
                          aria-disabled={off || undefined}
                          aria-current={cell.date === today ? 'date' : undefined}
                          aria-label={`${cell.day} ${MONTHS[parseDay(cell.date)!.m - 1]} ${parseDay(cell.date)!.y}, ${WEEKDAYS[c]}${off ? ', not in the data' : ''}${cell.date === today ? ', today' : ''}`}
                          onClick={() => !off && pick(cell.date)}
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
