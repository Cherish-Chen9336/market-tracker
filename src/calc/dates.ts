import { CalcError } from './errors.ts'

/** Dates are plain 'YYYY-MM-DD' strings; all arithmetic is done in UTC so time zones never matter. */
export type IsoDate = string

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function parseDate(date: IsoDate): { year: number; month: number; day: number } {
  const m = PATTERN.exec(date)
  if (!m) throw new CalcError('invalid-input', `"${date}" is not a date in the form YYYY-MM-DD.`)
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new CalcError('invalid-input', `"${date}" is not a real calendar date.`)
  }
  return { year, month, day }
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function formatDate(year: number, month: number, day: number): IsoDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const a = parseDate(from)
  const b = parseDate(to)
  const ms = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)
  return Math.round(ms / 86_400_000)
}

/** Year and month `k` months after the given year/month. */
export function addMonths(year: number, month: number, k: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + k
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}
