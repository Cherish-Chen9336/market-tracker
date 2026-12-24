import type { IsoDate } from '../src/calc/dates.ts'
import { previousBusinessDay } from './periods.ts'

/** The pure checks behind "a snapshot is accepted only if every gate passes". Each returns a list of problems (empty = passed). */

export const WEIGHT_TOTAL_MIN = 99
export const WEIGHT_TOTAL_MAX = 100.5
export const UNPRICED_WEIGHT_MAX_PERCENT = 0.5
export const TOP_COMPANIES_ALL_PRICED = 50

/** A number as the source wrote it: its sign, whole digits and decimal digits (no rounding, no exponent). */
function decimalParts(value: number): { negative: boolean; whole: string; fraction: string } {
  let text = String(Math.abs(value))
  if (/e/i.test(text)) text = Math.abs(value).toFixed(20).replace(/0+$/, '')
  const [whole, fraction = ''] = text.split('.')
  return { negative: value < 0, whole, fraction }
}

/**
 * Weights as whole numbers at the source's own decimal precision, so sums and comparisons
 * are exact (0.1 added 54 times is not 5.4 in floating point, but 54 x 1 is 54 in tenths).
 */
export function toScaledIntegers(values: number[]): { ints: bigint[]; scale: bigint } {
  const parts = values.map(decimalParts)
  const decimals = Math.max(1, ...parts.map((p) => p.fraction.length))
  const ints = parts.map((p) => {
    const n = BigInt(p.whole + p.fraction.padEnd(decimals, '0'))
    return p.negative ? -n : n
  })
  return { ints, scale: 10n ** BigInt(decimals) }
}

const sumBig = (ints: bigint[]) => ints.reduce((a, b) => a + b, 0n)

export function checkWeightTotal(companyWeights: number[]): string[] {
  const { ints, scale } = toScaledIntegers(companyWeights)
  const total = sumBig(ints)
  // 99% and 100.5% as integers at this scale (scale is at least 10, so 100.5 is whole).
  const min = BigInt(WEIGHT_TOTAL_MIN) * scale
  const max = (BigInt(Math.round(WEIGHT_TOTAL_MAX * 10)) * scale) / 10n
  if (total < min || total > max) {
    return [`Weights of company rows total ${(Number(total) / Number(scale)).toFixed(3)}% of the fund; it must be between ${WEIGHT_TOTAL_MIN}% and ${WEIGHT_TOTAL_MAX}%.`]
  }
  return []
}

export function checkNoDuplicates(tickers: string[], where: string): string[] {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const t of tickers) {
    if (seen.has(t)) dup.add(t)
    seen.add(t)
  }
  return dup.size > 0 ? [`Ticker(s) appear twice in ${where}: ${[...dup].sort().join(', ')}.`] : []
}

export interface DayInputs {
  /** The latest completed day of the price index (the market day). */
  indexPriceDay: IsoDate | null
  indexTotalReturnDay: IsoDate | null
  weightsAsOf: IsoDate
  fxLatest: IsoDate | null
  /** Trading days of the price index, ascending. */
  tradingDays: IsoDate[]
  /** The last calendar day that is completely over in New York. */
  lastCompleteDay: IsoDate
}

/** All sources describe the same completed trading day. Weights may be one trading day old, the exchange rate one business day. */
export function checkSameDay(i: DayInputs): string[] {
  const problems: string[] = []
  if (!i.indexPriceDay) return ['The S&P 500 price index has no completed trading day.']
  const day = i.indexPriceDay
  if (i.indexTotalReturnDay !== day) {
    problems.push(`The two S&P 500 versions end on different days (price ${day}, dividends reinvested ${i.indexTotalReturnDay ?? 'none'}).`)
  }
  const earlier = i.tradingDays.filter((d) => d < day)
  const previousTradingDay = earlier.length > 0 ? earlier[earlier.length - 1] : null
  if (i.weightsAsOf !== day && i.weightsAsOf !== previousTradingDay) {
    problems.push(`The weights file is dated ${i.weightsAsOf}; it must be the market day ${day} or the trading day before it (${previousTradingDay ?? 'unknown'}).`)
  }
  if (!i.fxLatest) problems.push('The exchange rates have no rows.')
  else if (i.fxLatest !== day && i.fxLatest !== previousBusinessDay(day)) {
    problems.push(`The latest exchange rate is dated ${i.fxLatest}; it must be the market day ${day} or the business day before it (${previousBusinessDay(day)}).`)
  }
  const ageDays = (Date.parse(`${i.lastCompleteDay}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000
  if (ageDays > 5) problems.push(`The latest trading day in the data (${day}) is ${ageDays} days before the last completed day (${i.lastCompleteDay}); the feed looks stuck.`)
  return problems
}

export interface PricedCompany {
  ticker: string
  weight: number
  priced: boolean
}

/** Companies without a price add up to under 0.5% of weight, and none of the 50 largest is among them. */
export function checkUnpriced(companies: PricedCompany[]): string[] {
  const problems: string[] = []
  const { ints } = toScaledIntegers(companies.map((c) => c.weight))
  const total = sumBig(ints)
  const missingWeight = sumBig(ints.filter((_, i) => !companies[i].priced))
  // Strict: missing / total must stay under 0.5%, i.e. missing x 200 < total (exact integers).
  const failed = total > 0n ? missingWeight * 200n >= total : true
  if (failed) {
    const percent = total > 0n ? (Number(missingWeight) / Number(total)) * 100 : 100
    problems.push(`Companies without a price on the market day make up ${percent.toFixed(3)}% of weight; it must be under ${UNPRICED_WEIGHT_MAX_PERCENT}%.`)
  }
  const ranked = [...companies].sort((a, b) => b.weight - a.weight || (a.ticker < b.ticker ? -1 : 1))
  const bigMissing = ranked.slice(0, TOP_COMPANIES_ALL_PRICED).filter((c) => !c.priced)
  if (bigMissing.length > 0) {
    problems.push(`Among the ${TOP_COMPANIES_ALL_PRICED} largest companies, no price on the market day for: ${bigMissing.map((c) => c.ticker).join(', ')}.`)
  }
  return problems
}

/** Any date after today in New York is a mistake. */
export function checkNoFutureDates(dates: { what: string; date: IsoDate | null }[], today: IsoDate): string[] {
  return dates.filter((d) => d.date !== null && d.date > today).map((d) => `${d.what} has a date in the future (${d.date}; today is ${today}).`)
}
