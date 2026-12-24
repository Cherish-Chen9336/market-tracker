import { describe, expect, it } from 'vitest'
import { assemble, formatReport, lastCompleteDay } from '../scripts/assemble.ts'
import { checkNoDuplicates, checkSameDay, checkUnpriced, checkWeightTotal } from '../scripts/gates.ts'
import { PERIOD_KEYS } from '../scripts/periods.ts'
import { defaultSpec, downloadsFrom, growth, makeWorld, type Spec } from './fixtures/world.ts'

function run(change?: (spec: Spec) => void, tweak?: Parameters<typeof downloadsFrom>[1]) {
  const spec = defaultSpec()
  change?.(spec)
  const world = makeWorld(spec)
  return { world, ...assemble(downloadsFrom(world, tweak)) }
}

describe('a good sample is accepted', () => {
  const r = run()
  it('passes every gate and gives a snapshot', () => {
    expect(r.report.failures).toEqual([])
    expect(r.report.accepted).toBe(true)
    expect(r.snapshot?.marketDay).toBe('2026-12-23')
    expect(r.snapshot?.weightsAsOf).toBe('2026-12-22')
  })
  it('keeps one box per company, sizes add to 100, drops the cash row and says so', () => {
    expect(r.snapshot?.companies).toHaveLength(55)
    expect(r.snapshot?.companies.reduce((a, c) => a + c.share, 0)).toBeCloseTo(100, 9)
    expect(r.report.droppedRows.map((d) => d.name)).toEqual(['US DOLLAR (-)'])
    expect(r.report.companiesExpected).toBe(55)
    expect(r.report.companiesMatched).toBe(55)
  })
  it('computes each period change from the right start day', () => {
    const days = r.world.days
    const at = (d: string) => days.indexOf(d)
    const end = at('2026-12-23')
    const expected: Record<string, string> = {
      '1D': '2026-12-22',
      '1W': '2026-12-16',
      '1M': '2026-11-23',
      '3M': '2026-09-23',
      '6M': '2026-06-23',
      '1Y': '2025-12-23',
      '5Y': '2021-12-23',
      '10Y': '2016-12-23',
    }
    const t01 = r.snapshot?.companies.find((c) => c.ticker === 'TAA')
    for (const k of PERIOD_KEYS) {
      expect(r.snapshot?.periodStarts[k]).toBe(expected[k])
      expect(t01?.changes[k]).toBeCloseTo(growth(end) / growth(at(expected[k])) - 1, 10)
    }
    expect(t01?.price).toBeCloseTo(10 * growth(end), 8)
  })
  it('carries both index versions and the exchange rates up to the market day', () => {
    const last = r.snapshot?.index.at(-1)
    expect(last?.date).toBe('2026-12-23')
    expect(last?.priceLevel).toBeCloseTo(1000 * growth(r.world.days.length - 1), 6)
    expect(last?.level).toBeCloseTo(2000 * growth(r.world.days.length - 1), 6)
    expect(r.snapshot?.fx.at(-1)).toEqual({ date: '2026-12-23', rate: 6.5 })
  })
  it('the report names the market day, the refresh time, the counts', () => {
    const text = formatReport(r.report)
    expect(text).toContain('ACCEPTED')
    expect(text).toContain('Market day (last completed US trading day): 2026-12-23')
    expect(text).toContain('Refresh time (UTC): 2026-12-24T14:00:00.000Z')
    expect(text).toContain('Companies expected (list): 55')
    expect(text).toContain('Lacking 5Y history (0)')
    expect(text).toContain('Rows dropped (1)')
  })
})

describe('gate: weights total between 99% and 100.5%', () => {
  it('unit', () => {
    expect(checkWeightTotal([99])).toEqual([])
    expect(checkWeightTotal([100.5])).toEqual([])
    expect(checkWeightTotal([98.99])).toHaveLength(1)
    expect(checkWeightTotal([100.51])).toHaveLength(1)
  })
  it('broken file: a big company missing from the weights file', () => {
    const r = run((s) => (s.companies = s.companies.filter((c) => c.ticker !== 'TAA')))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toMatch(/Weights of company rows total 9[0-9.]+%/)
  })
  it('broken file: weights add to too much', () => {
    const r = run((s) => (s.companies[0].weight += 3))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toMatch(/total 103/)
  })
})

describe('gate: no ticker twice', () => {
  it('unit', () => {
    expect(checkNoDuplicates(['A', 'B'], 'x')).toEqual([])
    expect(checkNoDuplicates(['A', 'B', 'A'], 'x')[0]).toContain('A')
  })
  it('broken file: a ticker twice in the weights file', () => {
    const r = run((s) => s.companies.push({ ...s.companies[10], weight: 0.0001 }))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('twice in the weights file: TAK')
  })
  it('broken file: a ticker twice in the company list', () => {
    const spec = defaultSpec()
    const world = makeWorld(spec)
    world.listCsv += 'TAE,"Again",Energy,Sub,City,2000-01-01,1,1900\n'
    const r = assemble(downloadsFrom(world))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('twice in the company list: TAE')
  })
  it('the two share classes of one company are two boxes', () => {
    const r = run((s) => {
      s.companies[20] = { ...s.companies[20], ticker: 'GOOGL' }
      s.companies[21] = { ...s.companies[21], ticker: 'GOOG' }
      s.companies[22] = { ...s.companies[22], ticker: 'BRK.B' }
    })
    expect(r.report.failures).toEqual([])
    const tickers = r.snapshot?.companies.map((c) => c.ticker) ?? []
    expect(tickers).toContain('GOOGL')
    expect(tickers).toContain('GOOG')
    expect(tickers).toContain('BRK.B')
    expect(r.snapshot?.companies.find((c) => c.ticker === 'BRK.B')?.price).not.toBeNull()
  })
})

describe('gate: one completed trading day across sources', () => {
  it('unit', () => {
    const base = {
      indexPriceDay: '2026-12-23',
      indexTotalReturnDay: '2026-12-23',
      weightsAsOf: '2026-12-22',
      fxLatest: '2026-12-22',
      tradingDays: ['2026-12-21', '2026-12-22', '2026-12-23'],
      lastCompleteDay: '2026-12-23',
    }
    expect(checkSameDay(base)).toEqual([])
    expect(checkSameDay({ ...base, fxLatest: '2026-12-21' })).toHaveLength(1)
    expect(checkSameDay({ ...base, weightsAsOf: '2026-12-21' })).toHaveLength(1)
    expect(checkSameDay({ ...base, indexPriceDay: null })).toHaveLength(1)
  })
  it('broken file: the dividends-reinvested index is a day behind', () => {
    const r = run((s) => (s.totalReturnLastDay = '2026-12-22'))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('end on different days')
  })
  it('broken file: the weights file is old', () => {
    const r = run((s) => (s.holdingsAsOf = '2026-12-17'))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('weights file is dated 2026-12-17')
  })
  it('the weights file may be dated the market day itself (weights are then restated for the check)', () => {
    const r = run((s) => (s.holdingsAsOf = '2026-12-23'))
    expect(r.report.failures).toEqual([])
    expect(r.report.diagnostic?.usedWeights).toBe('restated to previous close')
  })
  it('the exchange rate may be one business day older, not two', () => {
    expect(run((s) => (s.fxLastDay = '2026-12-22')).report.failures).toEqual([])
    const r = run((s) => (s.fxLastDay = '2026-12-21'))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('latest exchange rate is dated 2026-12-21')
  })
  it('a rate dated after the market day (published while the next day is unfinished) is set aside, not refused', () => {
    const r = run((s) => (s.fxLastDay = '2026-12-24'))
    expect(r.report.failures).toEqual([])
    expect(r.snapshot?.fx.at(-1)?.date).toBe('2026-12-23')
  })
  it('a company whose last price is older is treated as having no price', () => {
    const r = run((s) => (s.companies[54].lastPriceDay = '2026-12-22'))
    expect(r.report.accepted).toBe(true)
    expect(r.snapshot?.companies.find((c) => c.ticker === 'TCC')?.price).toBeNull()
    expect(r.report.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
  })
  it('broken: the feed is stuck days behind', () => {
    const spec = defaultSpec()
    const d = downloadsFrom(makeWorld(spec))
    d.now = new Date('2027-01-20T14:00:00Z')
    const r = assemble(d)
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('looks stuck')
  })
  it('today\'s unfinished bar is cut off, not used', () => {
    const r = run((s) => (s.indexExtraDays = ['2026-12-24']))
    expect(r.report.failures).toEqual([])
    expect(r.snapshot?.marketDay).toBe('2026-12-23')
    expect(r.snapshot?.index.at(-1)?.date).toBe('2026-12-23')
  })
  it('after 17:00 in New York the same day counts as complete', () => {
    expect(lastCompleteDay(new Date('2026-12-24T21:59:00Z'))).toBe('2026-12-23') // 16:59 NY
    expect(lastCompleteDay(new Date('2026-12-24T22:00:00Z'))).toBe('2026-12-24') // 17:00 NY
    expect(lastCompleteDay(new Date('2026-07-01T20:59:00Z'))).toBe('2026-06-30') // summer time: 16:59
    expect(lastCompleteDay(new Date('2026-07-01T21:00:00Z'))).toBe('2026-07-01')
  })
})

describe('gate: companies without a price', () => {
  const companies = (unpricedTickers: string[]) =>
    Array.from({ length: 60 }, (_, i) => ({ ticker: `X${i}`, weight: i < 50 ? 1.9 : 0.5, priced: !unpricedTickers.includes(`X${i}`) }))
  it('unit', () => {
    expect(checkUnpriced(companies([]))).toEqual([])
    // total is exactly 100, so one 0.5 company is exactly 0.5%: not "under 0.5%" (it used to slip through by rounding error)
    expect(checkUnpriced(companies(['X55']))[0]).toMatch(/under 0.5%/)
    expect(checkUnpriced(companies(['X55', 'X56']))[0]).toMatch(/under 0.5%/)
    expect(checkUnpriced(companies(['X3']))).toHaveLength(2)
  })
  it('a small company without prices is reported and the snapshot is accepted', () => {
    const r = run((s) => (s.companies[54].noPrices = true))
    expect(r.report.accepted).toBe(true)
    expect(r.report.companiesMatched).toBe(54)
    expect(r.report.companiesInSnapshot).toBe(55)
    const box = r.snapshot?.companies.find((c) => c.ticker === 'TCC')
    expect(box?.price).toBeNull()
    expect(Object.values(box?.changes ?? {}).every((v) => v === null)).toBe(true)
    expect(formatReport(r.report)).toContain('TCC')
  })
  it('broken file: too much weight unpriced (five small companies, 1.25%)', () => {
    const r = run((s) => s.companies.slice(50).forEach((c) => (c.noPrices = true)))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toMatch(/1\.2\d+% of weight/)
  })
  it('broken file: the 50th largest company has no price although it is under 0.5%', () => {
    const r = run((s) => (s.companies[49].noPrices = true)) // TBX is 0.44% of weight
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('50 largest')
    expect(r.report.failures.join(' ')).toContain('TBX')
    const ok = run((s) => (s.companies[50].noPrices = true)) // TBY, 0.38%, is outside the top 50
    expect(ok.report.accepted).toBe(true)
  })
})

describe('sector for every company, else "Other"', () => {
  it('a company with no sector, and a fund company missing from the list, go to Other and are reported', () => {
    const r = run((s) => {
      s.companies[7].sector = ''
      s.companies[8].notInList = true
    })
    expect(r.report.accepted).toBe(true)
    expect(r.report.otherSector).toEqual(['TAH', 'TAI'])
    expect(r.snapshot?.companies.find((c) => c.ticker === 'TAH')?.sector).toBe('Other')
    expect(r.snapshot?.companies.find((c) => c.ticker === 'TAI')?.name).toBe('INVENTED COMPANY 9 INC.')
    expect(r.report.warnings.join(' ')).toContain('Other')
  })
  it('a list entry that is not in the fund is dropped and reported', () => {
    const spec = defaultSpec()
    const world = makeWorld(spec)
    world.listCsv += 'NEW1,"Newcomer",Energy,Sub,City,2026-12-20,1,1900\n'
    const r = assemble(downloadsFrom(world))
    expect(r.report.accepted).toBe(true)
    expect(r.report.companiesExpected).toBe(56)
    expect(r.report.droppedRows.some((d) => d.name.includes('NEW1'))).toBe(true)
    expect(r.snapshot?.companies.some((c) => c.ticker === 'NEW1')).toBe(false)
  })
  it('cash, a futures row, a foreign-currency row and a number-like ticker are dropped, not boxes', () => {
    const r = run((s) =>
      s.extraHoldings.push(
        { name: 'E-MINI FUTURE', ticker: 'ESZ6', weight: 0.01, currency: 'USD' },
        { name: 'CONTRA CVR', ticker: '2602335D', weight: 0.000003, currency: 'USD' },
        { name: 'FOREIGN', ticker: 'FRN', weight: 0.01, currency: 'EUR' },
      ),
    )
    expect(r.report.accepted).toBe(true)
    expect(r.snapshot?.companies.some((c) => c.ticker === '2602335D' || c.ticker === 'FRN')).toBe(false)
    expect(r.report.droppedRows.filter((d) => d.what === 'fund row')).toHaveLength(4)
  })
})

describe('gate: no date in the future', () => {
  it('broken file: the price index has a bar after today', () => {
    const r = run((s) => (s.indexExtraDays = ['2026-12-28']))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('has a date in the future (2026-12-28')
  })
  it('broken file: the weights file is dated tomorrow', () => {
    const r = run((s) => (s.holdingsAsOf = '2026-12-25'))
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('The weights file has a date in the future')
  })
  it('broken file: a company has a bar from the future', () => {
    const r = run(undefined, (d) => {
      const s = d.companyPrices.get('TAD')
      s?.rows.push({ date: '2027-01-04', close: 50 })
    })
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('prices of TAD has a date in the future')
  })
})

describe('short history', () => {
  it('the index must reach back for every period', () => {
    const r = run(undefined, (d) => {
      d.indexPrice.rows = d.indexPrice.rows.slice(-300)
      d.indexTotalReturn.rows = d.indexTotalReturn.rows.slice(-300)
    })
    expect(r.snapshot).toBeNull()
    expect(r.report.failures.join(' ')).toContain('does not reach back far enough for the 5Y period')
  })
  it('a company missing the start-day price gets "no data" for that period only, never a guess', () => {
    const r = run((s) => (s.companies[1].missingDays = ['2025-12-23']))
    const t02 = r.snapshot?.companies.find((c) => c.ticker === 'TAB')
    expect(t02?.changes['1Y']).toBeNull()
    expect(t02?.changes['6M']).not.toBeNull()
    expect(t02?.changes['5Y']).not.toBeNull()
  })
  it('a recent listing lacks 5Y and 10Y and is listed in the report', () => {
    const r = run((s) => (s.companies[2].firstPriceDay = '2023-01-03'))
    const t03 = r.snapshot?.companies.find((c) => c.ticker === 'TAC')
    expect(t03?.changes['5Y']).toBeNull()
    expect(t03?.changes['10Y']).toBeNull()
    expect(t03?.changes['1Y']).not.toBeNull()
    expect(r.report.lacking5Y).toEqual(['TAC'])
    expect(r.report.lacking10Y).toEqual(['TAC'])
  })
})

describe('diagnostic (a warning, not a gate)', () => {
  it('no warning when companies and index agree', () => {
    const r = run()
    expect(r.report.diagnostic?.gapPp).toBeLessThan(0.001)
    expect(r.report.warnings).toEqual([])
  })
  it('a warning, and still an accepted snapshot, when the gap is above 0.1 percentage points', () => {
    const r = run((s) => (s.companies[0].lastDayFactor = 1.05))
    expect(r.report.accepted).toBe(true)
    expect(r.report.diagnostic?.gapPp).toBeGreaterThan(0.1)
    expect(r.report.warnings.join(' ')).toContain('Look into it')
    expect(formatReport(r.report)).toContain('WARNING')
  })
  it('restating the weights to the previous close gives an equally small gap on a clean day', () => {
    const r = run((s) => (s.holdingsAsOf = '2026-12-23'))
    expect(r.report.diagnostic?.gapPp).toBeLessThan(0.001)
  })
})
