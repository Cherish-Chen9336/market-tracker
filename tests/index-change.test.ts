import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PERIOD_KEYS } from '../scripts/periods.ts'
import type { Snapshot } from '../scripts/types.ts'
import { indexPriceChange } from '../src/calc/index.ts'
import { signedPercent } from '../src/heatmap/colors.ts'

const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot

describe('E12 the index\'s own price change (docs/calculations.md, section 12)', () => {
  const rows = [
    { date: '2026-01-02', priceLevel: 7000 },
    { date: '2026-01-05', priceLevel: 7070 },
    { date: '2026-01-06', priceLevel: 6930 },
  ]
  it('E12 hand-worked: 7,000.00 on the start day and 7,070.00 on the market day is +1.00%; 6,930.00 is -1.00%', () => {
    const up = indexPriceChange(rows, '2026-01-02', '2026-01-05')
    expect(up).toBeCloseTo(0.01, 12)
    expect(signedPercent(up)).toBe('+1.00%')
    const down = indexPriceChange(rows, '2026-01-02', '2026-01-06')
    expect(down).toBeCloseTo(-0.01, 12)
    expect(signedPercent(down)).toBe('-1.00%')
  })
  it('E12 a missing start day, or no level on either day, gives null (the page says n/a), never a number', () => {
    expect(indexPriceChange(rows, null, '2026-01-05')).toBeNull()
    expect(indexPriceChange(rows, '2025-12-31', '2026-01-05')).toBeNull() // no row on the start day
    expect(indexPriceChange(rows, '2026-01-02', '2026-01-07')).toBeNull() // no row on the market day
    expect(indexPriceChange([], '2026-01-02', '2026-01-05')).toBeNull()
    expect(indexPriceChange([{ date: '2026-01-02', priceLevel: 0 }, rows[1]], '2026-01-02', '2026-01-05')).toBeNull()
    expect(indexPriceChange([{ date: '2026-01-02', priceLevel: Number.NaN }, rows[1]], '2026-01-02', '2026-01-05')).toBeNull()
    expect(indexPriceChange([rows[0], { date: '2026-01-05', priceLevel: -5 }], '2026-01-02', '2026-01-05')).toBeNull()
  })
  it('E12 a result that is not a finite number gives null, never Infinity', () => {
    const at = (a: number, b: number) => indexPriceChange([{ date: '2026-01-02', priceLevel: a }, { date: '2026-01-05', priceLevel: b }], '2026-01-02', '2026-01-05')
    expect(at(1, 1e307)).toBeNull() // the ratio is finite but 100 times it is not
    expect(at(1e-308, 1e308)).toBeNull() // the ratio itself overflows
    expect(at(1, 1e306)).toBe(1e306 - 1) // just inside the limit it is still a number
    expect(at(7000, 7070)).toBeCloseTo(0.01, 12)
  })
  it('uses the price-only level, never the dividends-reinvested one', () => {
    const both = [
      { date: '2026-01-02', level: 100, priceLevel: 7000 },
      { date: '2026-01-05', level: 150, priceLevel: 7070 },
    ]
    expect(indexPriceChange(both, '2026-01-02', '2026-01-05')).toBeCloseTo(0.01, 12)
  })
  it('on the fixture, each of the eight periods uses exactly its own start day and the market day', () => {
    const level = (d: string) => snapshot.index.find((r) => r.date === d)?.priceLevel
    for (const p of PERIOD_KEYS) {
      const start = snapshot.periodStarts[p]
      const got = indexPriceChange(snapshot.index, start, snapshot.marketDay)
      const a = start === null ? undefined : level(start)
      const b = level(snapshot.marketDay)
      if (a === undefined || b === undefined) expect(got, p).toBeNull() // the fixture's index starts in 2000: 5Y and 10Y have no start level
      else expect(got, p).toBe(b / a - 1)
    }
    // the pairs themselves, written out
    expect(snapshot.marketDay).toBe('2001-01-04')
    expect(snapshot.periodStarts['1D']).toBe('2001-01-03')
    expect(snapshot.periodStarts['1Y']).toBe('2000-01-04')
    expect(indexPriceChange(snapshot.index, '2001-01-03', '2001-01-04')).toBe(100.77 / 100.66 - 1)
    expect(indexPriceChange(snapshot.index, '2000-01-04', '2001-01-04')).toBe(100.77 / 100.43 - 1)
    expect(indexPriceChange(snapshot.index, snapshot.periodStarts['5Y'], snapshot.marketDay)).toBeNull()
    expect(indexPriceChange(snapshot.index, snapshot.periodStarts['10Y'], snapshot.marketDay)).toBeNull()
  })
  it('with a long series, all eight periods give their own pair of days', () => {
    const starts = { '1D': '2001-01-03', '1W': '2000-12-28', '1M': '2000-12-04', '3M': '2000-10-04', '6M': '2000-07-04', '1Y': '2000-01-04', '5Y': '1996-01-04', '10Y': '1991-01-04' } as const
    const long = [...Object.values(starts), '2001-01-04'].map((date, i) => ({ date, priceLevel: 100 + i * 7 }))
    for (const [i, p] of PERIOD_KEYS.entries()) {
      const start = long.find((r) => r.date === starts[p])!
      expect(indexPriceChange(long, starts[p], '2001-01-04'), `${p} ${i}`).toBe(long[long.length - 1].priceLevel / start.priceLevel - 1)
    }
  })
})
