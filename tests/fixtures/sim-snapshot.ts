import { readFileSync } from 'node:fs'
import type { Snapshot } from '../../scripts/types.ts'
import { weekdays } from './make.ts'

const base = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot

type Steps = Record<string, number>

/** Invented index data on weekdays: a level that moves in steps (price-only and dividends-reinvested separately) and a rate that moves in steps. */
export function simSnapshot(opts: { from: string; to: string; price: Steps; total?: Steps; rates: Steps; basePrice?: number; baseTotal?: number; baseRate?: number }): Snapshot {
  const dates = weekdays(opts.from, opts.to)
  let price = opts.basePrice ?? 100
  let total = opts.baseTotal ?? price
  const total_ = opts.total ?? opts.price
  const index = dates.map((date) => {
    if (opts.price[date] !== undefined) price = opts.price[date]
    if (total_[date] !== undefined) total = total_[date]
    return { date, level: total, priceLevel: price }
  })
  let rate = opts.baseRate ?? 7
  const fx = dates.flatMap((date) => {
    if (opts.rates[date] !== undefined) rate = opts.rates[date]
    return [{ date, rate }]
  })
  return { ...base, marketDay: dates[dates.length - 1], index, fx }
}

/** A: nothing moves. */
export const flat = () => simSnapshot({ from: '2022-01-03', to: '2022-12-30', price: {}, rates: {} })
/** B: price-only doubles on 1 July, dividends-reinvested triples; rate flat. */
export const doubled = () =>
  simSnapshot({ from: '2022-01-03', to: '2022-12-30', price: { '2022-07-01': 200 }, total: { '2022-07-01': 300 }, rates: {} })
/** C: a fall, a rise, and a rate change. */
export const wobble = () =>
  simSnapshot({
    from: '2021-01-04',
    to: '2022-12-30',
    price: { '2021-03-01': 85, '2021-06-01': 70, '2021-09-01': 100, '2022-03-01': 130, '2022-08-01': 90 },
    total: { '2021-03-01': 93.5, '2021-06-01': 77, '2021-09-01': 110, '2022-03-01': 143, '2022-08-01': 99 },
    rates: { '2021-06-01': 6.6, '2022-03-01': 7.2 },
  })
