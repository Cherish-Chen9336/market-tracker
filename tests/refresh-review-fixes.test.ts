import { describe, expect, it } from 'vitest'
import { assemble, classifyHolding, expectedMarketDay } from '../scripts/assemble.ts'
import { checkUnpriced, checkWeightTotal } from '../scripts/gates.ts'
import { parseChart } from '../scripts/sources/prices.ts'
import { parseHoldings } from '../scripts/sources/weights.ts'
import { defaultSpec, downloadsFrom, makeWorld, makeXlsx, type Spec } from './fixtures/world.ts'

function run(change?: (spec: Spec) => void, tweak?: Parameters<typeof downloadsFrom>[1]) {
  const spec = defaultSpec()
  change?.(spec)
  const world = makeWorld(spec)
  return { world, ...assemble(downloadsFrom(world, tweak)) }
}

describe('expected market day', () => {
  it('is the last completed weekday session: a weekend gives Friday', () => {
    expect(expectedMarketDay(new Date('2026-12-24T14:00:00Z'))).toBe('2026-12-23') // Thursday morning
    expect(expectedMarketDay(new Date('2026-12-19T15:00:00Z'))).toBe('2026-12-18') // Saturday morning
    expect(expectedMarketDay(new Date('2026-12-19T23:00:00Z'))).toBe('2026-12-18') // Saturday evening
    expect(expectedMarketDay(new Date('2026-12-20T22:00:00Z'))).toBe('2026-12-18') // Sunday after 17:00
    expect(expectedMarketDay(new Date('2026-12-21T12:00:00Z'))).toBe('2026-12-18') // Monday morning
    expect(expectedMarketDay(new Date('2026-12-21T23:00:00Z'))).toBe('2026-12-21') // Monday after the close
  })
})

describe('exchange rates after the market day', () => {
  it('on a market holiday the newer rate is set aside and the older one is accepted', () => {
    // 23 Dec is a (pretend) US market holiday; the exchange rate was still published that day.
    const r = run(
      (s) => {
        s.marketDay = '2026-12-22'
        s.holidays = ['2026-12-23']
        s.holdingsAsOf = '2026-12-21'
        s.fxLastDay = '2026-12-22'
      },
      (d) => void d.fx.push({ date: '2026-12-23', rate: 6.5 }),
    )
    expect(r.report.failures).toEqual([])
    expect(r.snapshot?.marketDay).toBe('2026-12-22')
    expect(r.snapshot?.fx.at(-1)?.date).toBe('2026-12-22')
  })
  it('a rate dated in the future is still refused on the raw data', () => {
    const r = run(undefined, (d) => void d.fx.push({ date: '2026-12-25', rate: 6.5 }))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('exchange rates has a date in the future')
  })
})

describe('snapshot checked with the simulator\'s own alignment', () => {
  it('rejects rates that start after the first index day', () => {
    const r = run(undefined, (d) => void (d.fx = d.fx.filter((x) => x.date >= '2016-12-05')))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toMatch(/do not line up for the simulator: No exchange rate is published on or before 2016-12-01/)
  })
  it('accepts rates that start just before the first index day', () => {
    expect(run(undefined, (d) => void (d.fx = d.fx.filter((x) => x.date >= '2016-11-29'))).report.failures).toEqual([])
  })
})

describe('weights: scaled integers at the source precision', () => {
  it('99% floor is inclusive even when floating point says 98.99999999999999', () => {
    const weights = [...Array(54).fill(0.1), 93.6]
    expect(weights.reduce((a, b) => a + b, 0)).toBeLessThan(99) // the trap
    expect(checkWeightTotal(weights)).toEqual([])
    expect(checkWeightTotal([...Array(54).fill(0.1), 93.5])).toHaveLength(1)
  })
  it('100.5% ceiling is inclusive; one hundredth over fails', () => {
    expect(checkWeightTotal([50.25, 50.25])).toEqual([])
    expect(checkWeightTotal([50.25, 50.26])).toHaveLength(1)
    expect(checkWeightTotal([100.5, 0.01])).toHaveLength(1)
  })
  it('strict 0.5% missing-weight gate: exactly 0.5% fails', () => {
    const companies = [
      ...Array.from({ length: 50 }, (_, i) => ({ ticker: `P${i}`, weight: 0.6, priced: true })),
      { ticker: 'BIG', weight: 69.5, priced: true },
      { ticker: 'MISS', weight: 0.5, priced: false },
    ]
    const total = companies.reduce((a, c) => a + c.weight, 0)
    expect(total).not.toBe(100) // float noise: the old check read 0.4999...% here and let it pass
    expect(checkUnpriced(companies)[0]).toMatch(/under 0.5%/)
    // a hair under 0.5% passes (0.49 of 100)
    const under = companies.map((c) => (c.ticker === 'MISS' ? { ...c, weight: 0.49 } : c.ticker === 'BIG' ? { ...c, weight: 69.51 } : c))
    expect(checkUnpriced(under)).toEqual([])
  })
})

describe('fund rows: company or not', () => {
  const listed = new Set(['BRK.B', 'BF.B', 'GOOG', 'GOOGL', 'AAPL'])
  const kind = (ticker: string, name = 'X', currency = 'USD') => classifyHolding({ name, ticker, currency }, listed)
  it('keeps share classes and anything in the company list', () => {
    for (const t of ['BRK.B', 'BF.B', 'GOOG', 'GOOGL']) expect(kind(t)).toEqual({ kind: 'company', listed: true })
  })
  it('drops cash codes, dash rows, empty tickers, CVRs and foreign currency', () => {
    expect(kind('USD').kind).toBe('other') // looks like a ticker, is cash
    expect(kind('-').kind).toBe('other')
    expect(kind('').kind).toBe('other')
    expect(kind('ABC', 'ABC CONTINGENT VALUE RIGHT').kind).toBe('other')
    expect(kind('XYZ', 'XYZ CVR').kind).toBe('other')
    expect(kind('ABC.CVR').kind).toBe('other')
    expect(kind('AAPL', 'APPLE', 'EUR').kind).toBe('other')
  })
  it('a stock-shaped ticker missing from the list is kept but marked unmatched; odd shapes are ambiguous', () => {
    expect(kind('NEWCO')).toEqual({ kind: 'company', listed: false })
    expect(kind('9AB/1')).toMatchObject({ kind: 'other', ambiguous: true })
  })
  it('whole assemble: cash code row is left out, unlisted holding is reported, ambiguous row is reported', () => {
    const r = run((s) => {
      s.companies[54].notInList = true // in the fund file only
      s.extraHoldings.push({ name: 'US DOLLAR CASH', ticker: 'USD', weight: 0.1, currency: 'USD' }, { name: 'ODD ROW', ticker: '9AB/1', weight: 0.01, currency: 'USD' })
    })
    const names = r.report.droppedRows.map((d) => d.name)
    expect(names).toContain('US DOLLAR CASH (USD)')
    expect(names.some((n) => n.includes('9AB/1'))).toBe(true)
    expect(r.snapshot?.companies.some((c) => c.ticker === 'USD')).toBe(false)
    expect(r.report.warnings.join(' ')).toMatch(/not in the company list.*TCC/)
    expect(r.report.warnings.join(' ')).toMatch(/could not be classified.*ODD ROW/)
  })
})

describe('holdings rows with a ticker but no usable weight', () => {
  const header = ['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector', 'Shares Held', 'Local Currency']
  const file = (rows: (string | number | undefined)[][]) =>
    makeXlsx([['Holdings:', 'As of 02-Jan-2026'], [], header, ['ALPHA INC', 'AAA', 'x', 'x', 60.5, '-', 10, 'USD'], ...rows, [], ['Footer text']])
  it('a blank weight on a company row is rejected and names the ticker', () => {
    expect(() => parseHoldings(file([['BETA INC', 'BBB', 'x', 'x', undefined, '-', 10, 'USD']]))).toThrow(/"BBB".*no weight/)
    expect(() => parseHoldings(file([['BETA INC', 'BBB', 'x', 'x', '   ', '-', 10, 'USD']]))).toThrow(/"BBB"/)
  })
  it('an invalid weight names the ticker too', () => {
    expect(() => parseHoldings(file([['BETA INC', 'BBB', 'x', 'x', 'n/a', '-', 10, 'USD']]))).toThrow(/not a number.*BBB/)
  })
  it('footer rows (no ticker, no weight) end the table without error', () => {
    expect(parseHoldings(file([])).holdings.map((h) => h.ticker)).toEqual(['AAA'])
    expect(parseHoldings(file([['', undefined, undefined, undefined, undefined]])).holdings).toHaveLength(1)
  })
})

describe('price answers: dates checked on their own, one bar per date', () => {
  const answer = (timestamps: number[], close: (number | null)[]) => ({
    chart: { error: null, result: [{ meta: { gmtoffset: 0 }, timestamp: timestamps, indicators: { quote: [{ close }] } }] },
  })
  const DAY = 86_400
  const T0 = Date.parse('2026-12-01T12:00:00Z') / 1000
  it('a future-dated bar with no close still sets lastBarDate and reaches the future-date gate', () => {
    const s = parseChart(answer([T0, T0 + DAY, T0 + 40 * DAY], [10, 11, null]), 'AAA')
    expect(s.rows.map((r) => r.date)).toEqual(['2026-12-01', '2026-12-02'])
    expect(s.lastBarDate).toBe('2027-01-10')
    const r = run(undefined, (d) => {
      const base = d.companyPrices.get('TAA')
      if (base) d.companyPrices.set('TAA', { ...base, lastBarDate: '2027-01-10' })
    })
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('prices of TAA has a date in the future')
  })
  it('an unreadable timestamp is refused', () => {
    expect(() => parseChart(answer([T0, Number.NaN], [10, 11]), 'AAA')).toThrow(/no readable date/)
  })
  it('sorts first: out-of-order bars come out in date order', () => {
    expect(parseChart(answer([T0 + DAY, T0], [11, 10]), 'AAA').rows.map((r) => r.close)).toEqual([10, 11])
  })
  it('a repeated latest day right after itself keeps the later usable bar', () => {
    const s = parseChart(answer([T0, T0 + 100, T0 + 200], [10, 11, null]), 'AAA')
    expect(s.rows).toEqual([{ date: '2026-12-01', close: 11 }])
    expect(s.droppedRows).toBe(1)
  })
  it('the same date in two places that are not next to each other is refused', () => {
    expect(() => parseChart(answer([T0, T0 + DAY, T0 + 100], [10, 11, 12]), 'AAA')).toThrow(/not next to each other/)
  })
})
