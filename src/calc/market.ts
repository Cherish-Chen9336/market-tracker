import { daysBetween, parseDate, type IsoDate } from './dates.ts'
import { CalcError } from './errors.ts'

/** One row of index data: a trading day's close. */
export interface IndexRow {
  date: IsoDate
  /** Level used to value the holding (dividends reinvested, or price only: the caller's choice). */
  level: number
  /** Price-only level. Used for dip signals only. */
  priceLevel: number
}

/** A published exchange rate: RMB per US dollar. Need not exist for every trading day. */
export interface RateRow {
  date: IsoDate
  rate: number
}

/** A trading day with everything the strategies need. */
export interface Day {
  date: IsoDate
  level: number
  priceLevel: number
  /** RMB per USD: the last published rate on or before this day. */
  rate: number
}

function checkPositive(value: number, what: string, date: IsoDate): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new CalcError('bad-data', `${what} on ${date} is not a positive number.`)
  }
}

function checkOrder(rows: { date: IsoDate }[], what: string): void {
  for (let i = 0; i < rows.length; i++) {
    parseDate(rows[i].date)
    if (i > 0 && rows[i].date <= rows[i - 1].date) {
      throw new CalcError('bad-data', `${what} dates must be in order with no repeats (problem at ${rows[i].date}).`)
    }
  }
}

/** Join index closes with exchange rates (rate = last published on or before each trading day). */
export function alignMarket(index: IndexRow[], rates: RateRow[]): Day[] {
  if (index.length === 0) throw new CalcError('bad-data', 'There is no index data.')
  checkOrder(index, 'Index')
  checkOrder(rates, 'Exchange-rate')
  for (const r of index) {
    checkPositive(r.level, 'The index level', r.date)
    checkPositive(r.priceLevel, 'The price-only index level', r.date)
  }
  for (const r of rates) checkPositive(r.rate, 'The exchange rate', r.date)

  const days: Day[] = []
  let ri = -1
  for (const row of index) {
    while (ri + 1 < rates.length && rates[ri + 1].date <= row.date) ri++
    if (ri < 0) {
      throw new CalcError('missing-rate', `No exchange rate is published on or before ${row.date}.`)
    }
    days.push({ date: row.date, level: row.level, priceLevel: row.priceLevel, rate: rates[ri].rate })
  }
  return days
}

/** Index of the first trading day on or after `startDate`. Errors if the date is outside the data. */
export function resolveStart(days: Day[], startDate: IsoDate): number {
  parseDate(startDate)
  if (days.length === 0) throw new CalcError('bad-data', 'There is no index data.')
  const first = days[0].date
  const last = days[days.length - 1].date
  if (startDate < first || startDate > last) {
    throw new CalcError(
      'start-outside-data',
      `The start date ${startDate} is outside the data, which runs from ${first} to ${last}.`,
    )
  }
  return days.findIndex((d) => d.date >= startDate)
}

/** Years between two dates for the yearly rate: calendar days / 365. */
export function yearsBetween(from: IsoDate, to: IsoDate): number {
  return daysBetween(from, to) / 365
}
