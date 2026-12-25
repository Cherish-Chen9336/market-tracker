import type { IsoDate } from './dates.ts'

/** A day's close of the S&P 500, price only (dividends not counted). */
export interface PriceOnlyRow {
  date: IsoDate
  priceLevel: number
}

/**
 * The S&P 500's own price-only change over a period (docs/calculations.md, section 12):
 * price-only level on the market day / price-only level on the period's start day - 1.
 * The start day is the one the page already uses for every company (`periodStarts` of the snapshot).
 * A fraction (0.01 = +1%); `null` when the start day is missing, or either day has no usable level, or the result is not a finite number (the page then says "n/a").
 */
export function indexPriceChange(index: readonly PriceOnlyRow[], startDay: IsoDate | null, marketDay: IsoDate): number | null {
  if (startDay === null) return null
  const level = (day: IsoDate): number | null => {
    const row = index.find((r) => r.date === day)
    return row && typeof row.priceLevel === 'number' && Number.isFinite(row.priceLevel) && row.priceLevel > 0 ? row.priceLevel : null
  }
  const start = level(startDay)
  const end = level(marketDay)
  if (start === null || end === null) return null
  const change = end / start - 1
  // A ratio that overflows (or a percentage that would) is not a figure: nothing is shown instead of "Infinity".
  return Number.isFinite(change) && Number.isFinite(change * 100) ? change : null
}
