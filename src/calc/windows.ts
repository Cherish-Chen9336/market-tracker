import type { StrategyResult } from './account.ts'
import { daysInMonth, formatDate, parseDate, type IsoDate } from './dates.ts'
import { CalcError } from './errors.ts'
import type { Day } from './market.ts'
import { round8 } from './money.ts'
import { checkPurchasesFit } from './tiers.ts'
import { runDipPlan, type DipPlanSpec } from './plans.ts'
import { dollarCostAveraging, lumpSum, type DcaOptions } from './strategies.ts'

// Rules: docs/calculations.md, section 11 "Windows".

/** The same calendar date `years` later; 29 February becomes 28 February when that year has no 29th. */
export function addYears(date: IsoDate, years: number): IsoDate {
  const { year, month, day } = parseDate(date)
  return formatDate(year + years, month, Math.min(day, daysInMonth(year + years, month)))
}

/**
 * start + `years`, or null when that is certainly after `lastDate` (its calendar year is later: compared as numbers before any
 * date text is made, so a year past 9999 cannot be mis-sorted as text).
 */
function endTarget(start: IsoDate, years: number, lastDate: IsoDate): IsoDate | null {
  if (parseDate(start).year + years > parseDate(lastDate).year) return null
  return addYears(start, years)
}

function checkYears(years: number): void {
  if (!Number.isInteger(years) || years < 1) {
    throw new CalcError('invalid-input', 'A window must be a whole number of years, 1 or more.')
  }
}

export interface WindowSpan {
  /** Index of the window's first trading day, and of its last, in the data. */
  startIndex: number
  endIndex: number
  startDate: IsoDate
  endDate: IsoDate
}

/**
 * Every window of `years` years: one starts on the first trading day in the data of each calendar month, and is counted only
 * if start + `years` is on or before the last data day. It ends on the last trading day on or before start + `years`.
 * Empty when no window fits.
 */
export function windowSpans(days: Day[], years: number): WindowSpan[] {
  checkYears(years)
  if (days.length === 0) throw new CalcError('bad-data', 'There is no index data.')
  const lastDate = days[days.length - 1].date
  const spans: WindowSpan[] = []
  let endIndex = 0
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && days[i].date.slice(0, 7) === days[i - 1].date.slice(0, 7)) continue
    const target = endTarget(days[i].date, years, lastDate)
    if (target === null || target > lastDate) break
    if (endIndex < i) endIndex = i
    while (endIndex + 1 < days.length && days[endIndex + 1].date <= target) endIndex++
    spans.push({ startIndex: i, endIndex, startDate: days[i].date, endDate: days[endIndex].date })
  }
  return spans
}

/** How many windows of `years` years fit one after the other without overlapping, from the first data day to the last. */
export function separateWindows(days: Day[], years: number): number {
  checkYears(years)
  if (days.length === 0) return 0
  const first = days[0].date
  const last = days[days.length - 1].date
  let n = 0
  for (;;) {
    const target = endTarget(first, (n + 1) * years, last)
    if (target === null || target > last) break
    n++
  }
  return n
}

export interface WindowSimulation {
  span: WindowSpan
  lumpSum: StrategyResult
  dollarCostAveraging: StrategyResult
  buyDips: StrategyResult
}

/**
 * The three strategies over each window. A window's result is the strategy run on the data cut off at the window's last day, from the
 * window's first day: the high starts afresh there, and a signal on the last day buys nothing.
 */
export function simulateWindows(
  days: Day[],
  years: number,
  amount: number,
  settings: { dca?: DcaOptions; dip: DipPlanSpec },
): WindowSimulation[] {
  return windowSpans(days, years).map((span) => {
    const cut = days.slice(0, span.endIndex + 1)
    const dca = dollarCostAveraging(cut, span.startDate, amount, settings.dca)
    // The same one-cent-per-purchase rule as the screen's own run: a window that cannot meet it fails the whole set.
    checkPurchasesFit(amount, Math.max(dca.purchases.length, settings.dip.kind === 'simple' ? settings.dip.parts : 0))
    return {
      span,
      lumpSum: lumpSum(cut, span.startDate, amount),
      dollarCostAveraging: dca,
      buyDips: runDipPlan(cut, span.startDate, amount, settings.dip),
    }
  })
}

export interface FinalSpread {
  lowest: number
  /** The middle value; with an even count, the mean of the two middle values. */
  median: number
  highest: number
}

export interface WindowsSummary {
  count: number
  lumpSum: FinalSpread
  dollarCostAveraging: FinalSpread
  buyDips: FinalSpread
  /** Windows in which the strategy ended below / above lump sum (a tie is neither). */
  dollarCostAveragingBelowLumpSum: number
  buyDipsBelowLumpSum: number
  buyDipsAboveLumpSum: number
}

function spread(values: number[]): FinalSpread {
  const v = [...values].sort((a, b) => a - b)
  const n = v.length
  const median = n % 2 === 1 ? v[(n - 1) / 2] : round8((v[n / 2 - 1] + v[n / 2]) / 2)
  return { lowest: v[0], median, highest: v[n - 1] }
}

/** Lowest, middle and highest final value per strategy, and in how many windows each of the other two ended below lump sum. Needs at least one window. */
export function summariseWindows(rows: WindowSimulation[]): WindowsSummary {
  if (rows.length === 0) throw new CalcError('invalid-input', 'There are no windows to summarise.')
  const finals = (k: 'lumpSum' | 'dollarCostAveraging' | 'buyDips') => rows.map((r) => r[k].finalValue)
  const count = (k: 'dollarCostAveraging' | 'buyDips', test: (a: number, b: number) => boolean) =>
    rows.filter((r) => test(r[k].finalValue, r.lumpSum.finalValue)).length
  return {
    count: rows.length,
    lumpSum: spread(finals('lumpSum')),
    dollarCostAveraging: spread(finals('dollarCostAveraging')),
    buyDips: spread(finals('buyDips')),
    dollarCostAveragingBelowLumpSum: count('dollarCostAveraging', (a, b) => a < b),
    buyDipsBelowLumpSum: count('buyDips', (a, b) => a < b),
    buyDipsAboveLumpSum: count('buyDips', (a, b) => a > b),
  }
}
