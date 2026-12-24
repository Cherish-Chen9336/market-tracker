import { describe, expect, it } from 'vitest'
import { parseCsv } from '../scripts/lib/csv.ts'
import { readFirstSheet } from '../scripts/lib/xlsx.ts'
import { parseCompanies } from '../scripts/sources/companies.ts'
import { parseRates } from '../scripts/sources/fx.ts'
import { chartUrl, parseChart, yahooSymbol } from '../scripts/sources/prices.ts'
import { parseAsOf, parseHoldings } from '../scripts/sources/weights.ts'
import { makeXlsx } from './fixtures/world.ts'

describe('csv', () => {
  it('reads quoted commas, quoted quotes and blank trailing lines', () => {
    const rows = parseCsv('Symbol,Security,City\r\nAAA,"Alpha, Inc.","He said ""hi"""\nBBB,Beta,\n\n')
    expect(rows).toEqual([
      { Symbol: 'AAA', Security: 'Alpha, Inc.', City: 'He said "hi"' },
      { Symbol: 'BBB', Security: 'Beta', City: '' },
    ])
  })
})

describe('company list', () => {
  it('reads ticker, name and sector', () => {
    const list = parseCompanies('Symbol,Security,GICS Sector,Other\nAAA,Alpha Inc,Energy,x\nBRK.B,Berk B,Financials,x\n')
    expect(list).toEqual([
      { ticker: 'AAA', name: 'Alpha Inc', sector: 'Energy' },
      { ticker: 'BRK.B', name: 'Berk B', sector: 'Financials' },
    ])
  })
  it('refuses a file without a sector column, and an empty file', () => {
    expect(() => parseCompanies('Symbol,Security\nAAA,Alpha\n')).toThrow(/GICS Sector/)
    expect(() => parseCompanies('')).toThrow(/empty/)
  })
})

describe('holdings workbook', () => {
  const header = ['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector', 'Shares Held', 'Local Currency']
  const good = [
    ['Fund Name:', 'Invented & Co'],
    ['Holdings:', 'As of 02-Jan-2026'],
    [],
    header,
    ['ALPHA INC', 'AAA', 'x', 'x', 60.5, '-', 10, 'USD'],
    ['US DOLLAR', '-', 'x', '-', 0.25, '-', 1, 'USD'],
    [],
    ['Footer text'],
  ]
  it('reads the date, the rows, cash included, and stops at the footer', () => {
    const parsed = parseHoldings(makeXlsx(good))
    expect(parsed.asOf).toBe('2026-01-02')
    expect(parsed.holdings).toEqual([
      { name: 'ALPHA INC', ticker: 'AAA', weight: 60.5, currency: 'USD' },
      { name: 'US DOLLAR', ticker: '-', weight: 0.25, currency: 'USD' },
    ])
  })
  it('reads text with an ampersand from the shared strings', () => {
    expect(readFirstSheet(makeXlsx(good))[0]['B']).toBe('Invented & Co')
  })
  it('turns dates into YYYY-MM-DD and refuses nonsense', () => {
    expect(parseAsOf('As of 22-Dec-2026')).toBe('2026-12-22')
    expect(parseAsOf('As of 29-Feb-2024')).toBe('2024-02-29')
    expect(() => parseAsOf('As of 30-Feb-2026')).toThrow(/real date/)
    expect(() => parseAsOf('yesterday')).toThrow(/form/)
  })
  it('broken files give a clear message', () => {
    expect(() => parseHoldings(Buffer.from('this is not an xlsx file at all, just text'))).toThrow(/Not an .xlsx/)
    expect(() => parseHoldings(makeXlsx([['Holdings:', 'As of 02-Jan-2026'], [], ['Name', 'Ticker'], ['A', 'B']]))).toThrow(/"Weight" column/)
    expect(() => parseHoldings(makeXlsx([['Holdings:', 'As of 02-Jan-2026'], [], ['x', 'y']]))).toThrow(/header row/)
    expect(() => parseHoldings(makeXlsx([[header[0]], header]))).toThrow(/Holdings: As of/)
    const badWeight = good.map((r) => [...r])
    badWeight[4][4] = 'abc'
    expect(() => parseHoldings(makeXlsx(badWeight))).toThrow(/not a number/)
    expect(() => parseHoldings(makeXlsx(good.slice(0, 4)))).toThrow(/no holdings/)
  })
})

describe('price answers', () => {
  const answer = (close: (number | null)[], adjclose: (number | null)[] = close, gmtoffset = -18000) => ({
    chart: {
      error: null,
      result: [
        {
          meta: { gmtoffset },
          timestamp: [1_700_000_000, 1_700_086_400, 1_700_172_800].slice(0, close.length),
          indicators: { quote: [{ close }], adjclose: [{ adjclose }] },
        },
      ],
    },
  })
  it('dates each bar by the exchange clock, not by UTC', () => {
    // 1_700_000_000 = 2023-11-14 22:13:20 UTC = 17:13 in New York: still the 14th there.
    expect(parseChart(answer([10, 11, 12]), 'AAA').rows.map((r) => r.date)).toEqual(['2023-11-14', '2023-11-15', '2023-11-16'])
  })
  it('drops empty and non-positive prices and counts them', () => {
    const s = parseChart(answer([10, null, -1]), 'AAA')
    expect(s.rows).toHaveLength(1)
    expect(s.droppedRows).toBe(2)
  })
  it('an answer with no bars is an empty series, a reported error or damaged answer is refused', () => {
    expect(parseChart({ chart: { result: [{ meta: {} }] } }, 'AAA').rows).toEqual([])
    expect(() => parseChart({ chart: { result: null, error: { description: 'No data found' } } }, 'AAA')).toThrow(/No data found/)
    expect(() => parseChart({}, 'AAA')).toThrow(/no "chart"/)
    expect(() => parseChart({ chart: { result: [] } }, 'AAA')).toThrow(/no result/)
    const bad = answer([1, 2, 3])
    bad.chart.result[0].indicators.quote[0].close.pop()
    expect(() => parseChart(bad, 'AAA')).toThrow(/do not line up/)
  })
  it('spells share-class tickers the way the feed does and asks for daily bars', () => {
    expect(yahooSymbol('BRK.B')).toBe('BRK-B')
    expect(yahooSymbol('BF.B')).toBe('BF-B')
    const url = chartUrl('^GSPC', '2016-12-01', new Date('2026-12-24T12:00:00Z'))
    expect(url).toContain('/v8/finance/chart/%5EGSPC?')
    expect(url).toContain('interval=1d')
    expect(url).toContain(`period1=${Date.parse('2016-12-01T00:00:00Z') / 1000}`)
  })
})

describe('exchange rates', () => {
  it('reads RMB per dollar by date, in order', () => {
    const rows = parseRates({ rates: { '2026-12-02': { CNY: 6.66 }, '2026-12-01': { CNY: 6.7 } } })
    expect(rows).toEqual([
      { date: '2026-12-01', rate: 6.7 },
      { date: '2026-12-02', rate: 6.66 },
    ])
  })
  it('refuses damaged answers', () => {
    expect(() => parseRates({})).toThrow(/no "rates"/)
    expect(() => parseRates({ rates: {} })).toThrow(/no rows/)
    expect(() => parseRates({ rates: { '2026-12-01': { CNY: 0 } } })).toThrow(/bad row/)
    expect(() => parseRates({ rates: { '2026-12-01': { EUR: 1 } } })).toThrow(/bad row/)
  })
})
