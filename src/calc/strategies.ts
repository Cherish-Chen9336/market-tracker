import { runAccount, type PlannedPurchase, type StrategyResult } from './account.ts'
import { addMonths, daysInMonth, formatDate, parseDate, type IsoDate } from './dates.ts'
import { CalcError } from './errors.ts'
import { resolveStart, type Day } from './market.ts'
import { splitCents, toCents } from './money.ts'

/**
 * The one amount check for every strategy: above zero, small enough that whole cents stay exact
 * (under about 90 trillion RMB), and a whole number of cents. Returns the amount in cents.
 */
export function checkAmountCents(amount: number): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    throw new CalcError('invalid-input', 'The amount must be a number above zero.')
  }
  const cents = toCents(amount)
  if (!Number.isSafeInteger(cents)) {
    throw new CalcError('invalid-input', 'The amount is too large: use less than about 90,000,000,000,000 RMB.')
  }
  if (cents < 1 || Math.abs(cents / 100 - amount) > 1e-9) {
    throw new CalcError('invalid-input', 'The amount must be a whole number of cents (at most 2 decimals).')
  }
  return cents
}

/** Everything bought on the start day. */
export function lumpSum(days: Day[], startDate: IsoDate, amount: number): StrategyResult {
  const cents = checkAmountCents(amount)
  const s = resolveStart(days, startDate)
  return runAccount(days, s, cents, [{ dayIndex: s, cents }])
}

/** Marker: the month lies inside the data but has no trading rows, so it has no purchase. */
const NO_ROWS = -1

export interface DcaOptions {
  /** Number of monthly purchases (e.g. 12 or 36); null or omitted = the whole period. */
  windowMonths?: number | null
}

/**
 * Scheduled purchase day index for month k after the start month; null if it falls after the data,
 * NO_ROWS if the month is inside the data but has no trading rows.
 */
function dcaDay(days: Day[], startDate: IsoDate, startIndex: number, k: number): number | null {
  const { year, month, day } = parseDate(startDate)
  const target = addMonths(year, month, k)
  const dim = daysInMonth(target.year, target.month)
  const monthStart = formatDate(target.year, target.month, 1)
  const monthEnd = formatDate(target.year, target.month, dim)
  // A month that starts after the data has no purchase at all: the scan ends.
  if (monthStart > days[days.length - 1].date) return null
  // A month inside the data with no rows has no purchase, whatever the target day is.
  // The start month (k = 0) is checked from the first row: rows before the start day count as rows.
  let lastInMonth: number | null = null
  for (let i = k === 0 ? 0 : startIndex; i < days.length && days[i].date <= monthEnd; i++) {
    if (days[i].date >= monthStart) lastInMonth = i
  }
  if (lastInMonth === null) return NO_ROWS
  if (k === 0) return startIndex
  // The month has no such day: the last trading day of that month.
  if (day > dim) return lastInMonth
  const targetDate = formatDate(target.year, target.month, day)
  for (let i = startIndex; i < days.length; i++) if (days[i].date >= targetDate) return i
  return null
}

/** Equal monthly purchases; the last takes the rounding remainder. */
export function dollarCostAveraging(days: Day[], startDate: IsoDate, amount: number, options: DcaOptions = {}): StrategyResult {
  const cents = checkAmountCents(amount)
  const s = resolveStart(days, startDate)
  const windowMonths = options.windowMonths ?? null
  if (windowMonths !== null && (!Number.isInteger(windowMonths) || windowMonths < 1)) {
    throw new CalcError('invalid-input', 'The window must be a whole number of months, 1 or more.')
  }

  const dayIndexes: number[] = []
  for (let k = 0; windowMonths === null || k < windowMonths; k++) {
    const idx = dcaDay(days, startDate, s, k)
    if (idx === null) {
      if (windowMonths !== null) {
        throw new CalcError(
          'window-exceeds-data',
          `The data ends before a ${windowMonths}-month window does (no trading day for purchase ${k + 1}).`,
        )
      }
      break
    }
    if (idx === NO_ROWS) {
      if (windowMonths !== null) {
        throw new CalcError('window-exceeds-data', `The data has no trading day in the month of purchase ${k + 1}.`)
      }
      continue // whole period: a month with no rows inside the data is skipped
    }
    dayIndexes.push(idx)
  }

  const parts = splitCents(cents, dayIndexes.length)
  const planned: PlannedPurchase[] = dayIndexes.map((dayIndex, i) => ({ dayIndex, cents: parts[i] }))
  return runAccount(days, s, cents, planned)
}

export interface DipOptions {
  /** Number of equal parts (default 4). */
  parts?: number
  /** Dip size as a fraction (default 0.1 = 10%). */
  dip?: number
}

const TOLERANCE = 1e-9

/** Buy one part for each dip level reached; each purchase happens at the next trading day's close. */
export function buyDips(days: Day[], startDate: IsoDate, amount: number, options: DipOptions = {}): StrategyResult {
  const cents = checkAmountCents(amount)
  const parts = options.parts ?? 4
  const dip = options.dip ?? 0.1
  if (!Number.isInteger(parts) || parts < 1) {
    throw new CalcError('invalid-input', 'The number of parts must be a whole number, 1 or more.')
  }
  if (typeof dip !== 'number' || !(dip > 0 && dip < 1)) {
    throw new CalcError('invalid-input', 'The dip size must be above 0% and below 100%.')
  }
  const s = resolveStart(days, startDate)

  const partCents = splitCents(cents, parts)
  const planned: PlannedPurchase[] = []
  let signals = 0 // parts signalled so far (a signal on the last day is counted but buys nothing)
  let high = days[s].priceLevel
  let levelsHit = 0
  for (let i = s + 1; i < days.length; i++) {
    const close = days[i].priceLevel
    if (close > high) {
      high = close
      levelsHit = 0
      continue
    }
    while (signals < parts) {
      const threshold = high * (1 - (levelsHit + 1) * dip)
      if (threshold <= 0) break // a level at or below zero can never be reached
      if (close > threshold * (1 + TOLERANCE)) break
      levelsHit++
      // The signal is at close i; the purchase is at the next trading day's close, if there is one.
      if (i + 1 < days.length) planned.push({ dayIndex: i + 1, cents: partCents[signals] })
      signals++
    }
  }
  return runAccount(days, s, cents, planned)
}
