import { addMonths, daysInMonth, formatDate, parseDate, type IsoDate } from '../src/calc/dates.ts'

/** The eight heatmap periods. */
export const PERIOD_KEYS = ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y', '10Y'] as const
export type PeriodKey = (typeof PERIOD_KEYS)[number]

const MONTHS: Partial<Record<PeriodKey, number>> = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, '5Y': 60, '10Y': 120 }

/** The calendar date a period reaches back to (not yet a trading day). 1D has none: it uses the previous trading day. */
export function periodTargetDate(end: IsoDate, key: PeriodKey): IsoDate | null {
  const { year, month, day } = parseDate(end)
  if (key === '1D') return null
  if (key === '1W') {
    const d = new Date(Date.UTC(year, month - 1, day - 7))
    return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
  }
  const back = addMonths(year, month, -(MONTHS[key] as number))
  // A day that does not exist that far back (31 Aug minus 6 months, 29 Feb minus 1 year) becomes the month's last day.
  return formatDate(back.year, back.month, Math.min(day, daysInMonth(back.year, back.month)))
}

/**
 * The trading day a period starts on: for 1D the trading day before `end`; for the others the
 * trading day on or just before the target calendar date. `tradingDays` is sorted ascending.
 * Returns null when the data does not reach back that far.
 */
export function periodStartDay(end: IsoDate, key: PeriodKey, tradingDays: IsoDate[]): IsoDate | null {
  const target = periodTargetDate(end, key)
  let found: IsoDate | null = null
  for (const d of tradingDays) {
    if (d >= end) break
    if (target === null || d <= target) found = d
    else break
  }
  if (found === null) return null
  // The data must really reach the target: if the first trading day is later than the target, the history is short.
  if (target !== null && tradingDays[0] > target) return null
  return found
}

/** How far back the downloads must start: 10 years and two weeks before the market day. */
export function historyStart(end: IsoDate): IsoDate {
  const target = periodTargetDate(end, '10Y') as IsoDate
  const { year, month, day } = parseDate(target)
  const d = new Date(Date.UTC(year, month - 1, day - 14))
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function previousBusinessDay(date: IsoDate): IsoDate {
  const { year, month, day } = parseDate(date)
  const d = new Date(Date.UTC(year, month - 1, day))
  do d.setUTCDate(d.getUTCDate() - 1)
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** A date shifted by a number of calendar days (negative = earlier). */
export function addDays(date: IsoDate, days: number): IsoDate {
  const { year, month, day } = parseDate(date)
  const d = new Date(Date.UTC(year, month - 1, day + days))
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/**
 * Exchange rates are fetched this many calendar days before the first index day, so the
 * first index day always has a published rate on or before it (the simulator needs one).
 */
export const FX_LEAD_DAYS = 10
