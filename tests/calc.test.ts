import { describe, expect, it } from 'vitest'
import {
  alignMarket,
  buyDips,
  CalcError,
  compoundInterest,
  dollarCostAveraging,
  lumpSum,
  simulate,
  type Day,
  type StrategyResult,
} from '../src/calc/index.ts'
import { consecutive, fromLevels, rates, stepped, weekdays } from './fixtures/make.ts'

const AMOUNT = 100_000

function expectCode(fn: () => unknown, code: string) {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(CalcError)
    expect((e as CalcError).code).toBe(code)
    expect((e as CalcError).message.length).toBeGreaterThan(10)
    return
  }
  throw new Error('expected a CalcError but nothing was thrown')
}

/** Section 7 invariants, asserted for every strategy result. */
function expectInvariants(r: StrategyResult) {
  const last = r.ledger[r.ledger.length - 1]
  expect(last.holdingRmb + last.cashRmb).toBeCloseTo(r.finalValue, 6)
  const sum = r.purchases.reduce((a, p) => a + Math.round(p.rmb * 100), 0)
  expect(sum).toBe(Math.round(r.invested * 100))
  expect(Math.round((r.invested + r.cashLeft) * 100)).toBe(Math.round(r.startAmount * 100))
  expect(r.ledger[0].valueRmb).toBe(r.startAmount)
  expect(r.ledger[0].date).toBe(r.startDate)
}

describe('E1 start day', () => {
  const days = fromLevels(['2022-01-03', '2022-01-04', '2022-01-05'], [100, 100, 100])
  it('E1a start outside the data is an error, inside is accepted', () => {
    expectCode(() => lumpSum(days, '2022-01-01', AMOUNT), 'start-outside-data')
    expectCode(() => lumpSum(days, '2022-01-02', AMOUNT), 'start-outside-data')
    expectCode(() => lumpSum(days, '2022-01-06', AMOUNT), 'start-outside-data')
    expect(lumpSum(days, '2022-01-03', AMOUNT).startDate).toBe('2022-01-03')
  })
  it('E1b start on a missing day moves to the next trading day', () => {
    const d = fromLevels(['2022-01-03', '2022-01-05'], [100, 100])
    expect(lumpSum(d, '2022-01-04', AMOUNT).startDate).toBe('2022-01-05')
  })
})

describe('E2 buying and valuing', () => {
  it('E2a flat prices and flat rate: every strategy ends with exactly 100,000', () => {
    const days = stepped('2022-01-31', '2022-04-29', {}, 100)
    const sim = simulate(days, '2022-01-31', AMOUNT)
    for (const r of [sim.lumpSum, sim.dollarCostAveraging, sim.buyDips]) {
      expect(r.finalValue).toBe(100_000)
      expect(r.gain).toBe(0)
      expect(r.deepestFall).toBe(0)
      expectInvariants(r)
    }
  })
  it('E2b rate 7.0 to 7.5: 100 USD goes from 700 to 750 RMB; unspent cash does not change', () => {
    const index = [
      { date: '2022-01-03', level: 100, priceLevel: 100 },
      { date: '2022-01-04', level: 100, priceLevel: 100 },
    ]
    const days = alignMarket(index, rates([['2022-01-03', 7.0], ['2022-01-04', 7.5]]))
    const lump = lumpSum(days, '2022-01-03', 700)
    expect(lump.purchases[0].usd).toBe(100)
    expect(lump.ledger.map((r) => r.valueRmb)).toEqual([700, 750])
    const dips = buyDips(days, '2022-01-03', 700)
    expect(dips.purchases).toHaveLength(0)
    expect(dips.ledger.map((r) => r.valueRmb)).toEqual([700, 700])
    expect(dips.ledger.map((r) => r.cashRmb)).toEqual([700, 700])
  })
})

describe('E3 results', () => {
  const rows = fromLevels(['2021-01-04', '2022-01-04', '2023-01-04'], [100, 110, 121])
  it('E3a final value, gain and yearly rate', () => {
    const r = lumpSum(rows, '2021-01-04', AMOUNT)
    expect(r.finalValue).toBeCloseTo(121_000, 6)
    expect(r.gain).toBeCloseTo(21_000, 6)
    expect(r.yearlyRate).toBe(0.1)
    expectInvariants(r)
  })
  it('E3e a huge but finite yearly rate is not turned into Infinity by rounding', () => {
    const r = lumpSum(consecutive([100, 670]), '2022-01-03', AMOUNT)
    expect(Number.isFinite(r.yearlyRate)).toBe(true)
    expect(r.yearlyRate).toBeGreaterThan(1e300)
  })
  it('E3b deepest fall is measured on the whole account value', () => {
    const days = consecutive([100, 120, 90, 110])
    const r = lumpSum(days, '2022-01-03', AMOUNT)
    expect(r.ledger.map((x) => x.valueRmb)).toEqual([100_000, 120_000, 90_000, 110_000])
    expect(r.deepestFall).toBe(0.25)
  })
  it('E3c US-dollar figure, fixed exchange rate result and exchange-rate effect', () => {
    const days = alignMarket(
      [
        { date: '2022-01-03', level: 100, priceLevel: 100 },
        { date: '2022-01-04', level: 110, priceLevel: 110 },
      ],
      rates([['2022-01-03', 7.0], ['2022-01-04', 7.5]]),
    )
    const r = lumpSum(days, '2022-01-03', AMOUNT)
    expect(r.finalValue).toBeCloseTo(117_857.142857, 6)
    expect(r.finalUsd).toBeCloseTo(15_714.285714, 6)
    expect(r.fixedRateFinal).toBeCloseTo(110_000, 6)
    expect(r.exchangeRateEffect).toBeCloseTo(7_857.142857, 6)
  })
  it('E3d start day is the last day: no yearly rate, no fall', () => {
    const days = consecutive([100])
    const r = lumpSum(days, '2022-01-03', AMOUNT)
    expect(r.finalValue).toBe(100_000)
    expect(r.yearlyRate).toBeNull()
    expect(r.deepestFall).toBe(0)
  })
})

describe('E4 lump sum', () => {
  it('E4 one purchase of the whole amount on the start day', () => {
    const rows = fromLevels(['2021-01-04', '2022-01-04', '2023-01-04'], [100, 110, 121], 7)
    const r = lumpSum(rows, '2021-01-04', AMOUNT)
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0]).toMatchObject({ date: '2021-01-04', rmb: 100_000, rate: 7, indexLevel: 100 })
    expect(r.purchases[0].usd).toBeCloseTo(100_000 / 7, 8)
  })
})

describe('E4b rounding of large amounts', () => {
  it('E4b a large amount already in whole cents is returned unchanged on flat prices', () => {
    const r = lumpSum(consecutive([100, 100]), '2022-01-03', 30000000000000.04)
    expect(r.finalValue).toBe(30000000000000.04)
    expect(r.gain).toBe(0)
  })
})

describe('E5 dollar-cost averaging', () => {
  const dates = (r: StrategyResult) => r.purchases.map((p) => p.date)
  it('E5a start on the 31st: month-end clamping and weekends', () => {
    const days = stepped('2022-01-31', '2022-04-29', {}, 100)
    const r = dollarCostAveraging(days, '2022-01-31', AMOUNT)
    expect(dates(r)).toEqual(['2022-01-31', '2022-02-28', '2022-03-31', '2022-04-29'])
    expect(r.purchases.map((p) => p.rmb)).toEqual([25_000, 25_000, 25_000, 25_000])
    expectInvariants(r)
  })
  it('E5b holiday on the purchase day, window ends before the data, rounding remainder', () => {
    const days = stepped('2022-03-15', '2022-06-30', { '2022-04-18': 110, '2022-05-16': 120 }, 100, ['2022-04-15'])
    const r = dollarCostAveraging(days, '2022-03-15', AMOUNT, { windowMonths: 3 })
    expect(dates(r)).toEqual(['2022-03-15', '2022-04-18', '2022-05-16'])
    expect(r.purchases.map((p) => p.rmb)).toEqual([33_333.33, 33_333.33, 33_333.34])
    expect(r.endDate).toBe('2022-06-30')
    expect(r.finalValue).toBeCloseTo(109_696.968727, 6)
    expect(r.cashLeft).toBe(0)
    expectInvariants(r)
  })
  it('E5d a month with no rows inside the data is skipped, later months still count', () => {
    const days = fromLevels(['2022-01-31', '2022-03-31', '2022-04-29'], [100, 100, 100])
    const r = dollarCostAveraging(days, '2022-01-31', AMOUNT)
    expect(dates(r)).toEqual(['2022-01-31', '2022-03-31', '2022-04-29'])
    expect(r.purchases.map((p) => p.rmb)).toEqual([33_333.33, 33_333.33, 33_333.34])
    expectInvariants(r)
  })
  it('E5e rows only in January and March (day 15): February is skipped, March buys once', () => {
    const days = fromLevels(['2022-01-15', '2022-03-15'], [100, 100])
    const r = dollarCostAveraging(days, '2022-01-15', AMOUNT)
    expect(dates(r)).toEqual(['2022-01-15', '2022-03-15'])
    expect(r.purchases.map((p) => p.rmb)).toEqual([50_000, 50_000])
    expectInvariants(r)
  })
  it('E5f a fixed 2-month window cannot skip an empty February', () => {
    const days = fromLevels(['2022-01-15', '2022-03-15'], [100, 100])
    expectCode(() => dollarCostAveraging(days, '2022-01-15', AMOUNT, { windowMonths: 2 }), 'window-exceeds-data')
  })
  it('E5g start month has no rows (start Feb 15, rows Jan 15 and Mar 15): skipped, March buys once', () => {
    const days = fromLevels(['2022-01-15', '2022-03-15'], [100, 100])
    const r = dollarCostAveraging(days, '2022-02-15', AMOUNT)
    expect(dates(r)).toEqual(['2022-03-15'])
    expect(r.purchases.map((p) => p.rmb)).toEqual([100_000])
    expectInvariants(r)
  })
  it('E5h same data, fixed 1-month window: the empty start month is an error', () => {
    const days = fromLevels(['2022-01-15', '2022-03-15'], [100, 100])
    expectCode(() => dollarCostAveraging(days, '2022-02-15', AMOUNT, { windowMonths: 1 }), 'window-exceeds-data')
  })
  it('E5i start month has rows but all before the start day: rollover stays accepted', () => {
    const days = fromLevels(['2022-01-10', '2022-02-15'], [100, 100])
    const r = dollarCostAveraging(days, '2022-01-20', AMOUNT, { windowMonths: 1 })
    expect(dates(r)).toEqual(['2022-02-15'])
  })
  it('E5c window longer than the data is an error', () => {
    const days = stepped('2022-01-31', '2022-04-29', {}, 100)
    expectCode(() => dollarCostAveraging(days, '2022-01-31', AMOUNT, { windowMonths: 12 }), 'window-exceeds-data')
  })
})

describe('E6 buying dips (parts 4, dip 10%, amount 100,000)', () => {
  const run = (closes: number[], options = {}) => buyDips(consecutive(closes), '2022-01-03', AMOUNT, options)
  it('E6a exactly one purchase, the day after the first close at or below 90', () => {
    const r = run([100, 89, 90, 81, 85])
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0]).toMatchObject({ date: '2022-01-05', rmb: 25_000, indexLevel: 90 })
    expect(r.finalValue).toBeCloseTo(98_611.111111, 6)
    expectInvariants(r)
  })
  it('E6b a fall through two levels at once buys two parts', () => {
    const r = run([100, 79, 90, 81, 85])
    expect(r.purchases.map((p) => [p.date, p.rmb])).toEqual([
      ['2022-01-05', 25_000],
      ['2022-01-05', 25_000],
    ])
    expect(r.finalValue).toBeCloseTo(97_222.222222, 6)
    expectInvariants(r)
  })
  it('E6c at or below 90, then at or below 80 (exactly on the line counts)', () => {
    const r = run([100, 90, 85, 80, 95])
    expect(r.purchases.map((p) => [p.date, p.indexLevel])).toEqual([
      ['2022-01-05', 85],
      ['2022-01-07', 95],
    ])
    expect(r.finalValue).toBeCloseTo(102_941.176471, 6)
    expectInvariants(r)
  })
  it('E6d a new high re-arms the levels', () => {
    const r = run([100, 90, 110, 98, 97, 100])
    expect(r.purchases.map((p) => p.indexLevel)).toEqual([110, 97])
    expect(r.finalValue).toBeCloseTo(98_500.4686, 4)
    expectInvariants(r)
  })
  it('E6e a signal on the last day buys nothing', () => {
    const r = run([100, 95, 90])
    expect(r.purchases).toHaveLength(0)
    expect(r.finalValue).toBe(100_000)
    expect(r.cashLeft).toBe(100_000)
    expectInvariants(r)
  })
  it('E6f the signal uses the price-only index, the valuation uses the other', () => {
    const dates = weekdays('2022-01-03', '2022-01-05')
    const days: Day[] = alignMarket(
      [
        { date: dates[0], level: 100, priceLevel: 100 },
        { date: dates[1], level: 100, priceLevel: 85 },
        { date: dates[2], level: 100, priceLevel: 85 },
      ],
      rates([[dates[0], 7]]),
    )
    const r = buyDips(days, dates[0], AMOUNT)
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0]).toMatchObject({ date: dates[2], rmb: 25_000, indexLevel: 100 })
  })
  it('E6h a zero threshold is never crossed (high 100, dip 50%, close near zero)', () => {
    const r = run([100, 0.00000005, 0.00000005], { dip: 0.5 })
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0].rmb).toBe(25_000)
    expectInvariants(r)
  })
  it('E6i a tiny positive threshold is still reachable', () => {
    const r = run([100, 1e-8, 1e-8], { dip: 0.9999999995, parts: 1 })
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0].date).toBe('2022-01-05')
    expectInvariants(r)
  })
  it('E6g once all parts are spent, later falls buy nothing', () => {
    const r = run([100, 90, 80, 70], { parts: 1 })
    expect(r.purchases).toHaveLength(1)
    expect(r.purchases[0]).toMatchObject({ rmb: 100_000, indexLevel: 80 })
    expect(r.finalValue).toBeCloseTo(87_500, 6)
    expectInvariants(r)
  })
})

describe('E7 invariants across strategies', () => {
  it('E7 holdings + cash = result; purchases add up, for the E5b and E6d data', () => {
    const days = stepped('2022-03-15', '2022-06-30', { '2022-04-18': 110, '2022-05-16': 120 }, 100, ['2022-04-15'])
    for (const r of Object.values(simulate(days, '2022-03-15', AMOUNT, { dca: { windowMonths: 3 } }))) expectInvariants(r)
    const dips = consecutive([100, 90, 110, 98, 97, 100])
    for (const r of Object.values(simulate(dips, '2022-01-03', AMOUNT))) expectInvariants(r)
  })
  it('all three strategies start from the same amount on the same day', () => {
    const days = consecutive([100, 90, 110, 98, 97, 100])
    const sim = simulate(days, '2022-01-03', AMOUNT)
    for (const r of Object.values(sim)) {
      expect(r.ledger[0].valueRmb).toBe(AMOUNT)
      expect(r.startDate).toBe('2022-01-03')
    }
  })
})

describe('E8 compound interest', () => {
  it('E8a 1,000 + 100 a month at 12% for 3 months', () => {
    const r = compoundInterest({ start: 1000, monthlyAddition: 100, yearlyRate: 0.12, years: 0.25 })
    expect(r.rows.map((x) => x.balance)).toEqual([1000, 1110, 1221.1, 1333.311])
    expect(r.paidIn).toBe(1300)
    expect(r.interest).toBeCloseTo(33.311, 8)
  })
  it('E8b zero rate', () => {
    const r = compoundInterest({ start: 1000, monthlyAddition: 100, yearlyRate: 0, years: 2 })
    expect(r.finalBalance).toBe(3400)
    expect(r.interest).toBe(0)
  })
  it('E8c negative rate', () => {
    const r = compoundInterest({ start: 1000, monthlyAddition: 0, yearlyRate: -0.12, years: 2 / 12 })
    expect(r.finalBalance).toBe(980.1)
  })
  it('E8d zero years', () => {
    const r = compoundInterest({ start: 500, monthlyAddition: 50, yearlyRate: 0.05, years: 0 })
    expect(r.rows).toHaveLength(1)
    expect(r.finalBalance).toBe(500)
    expect(r.paidIn).toBe(500)
  })
  it('E8e start 0, additions only', () => {
    const r = compoundInterest({ start: 0, monthlyAddition: 100, yearlyRate: 0, years: 1 })
    expect(r.finalBalance).toBe(1200)
  })
})

describe('E9 errors, never a number', () => {
  const days = consecutive([100, 100, 100])
  it('rejects bad dates and start dates', () => {
    expectCode(() => lumpSum(days, '2022-02-30', AMOUNT), 'invalid-input')
    expectCode(() => lumpSum(days, 'yesterday', AMOUNT), 'invalid-input')
    expectCode(() => lumpSum(days, '2021-12-31', AMOUNT), 'start-outside-data')
  })
  it('rejects a missing exchange rate and bad data', () => {
    const idx = [{ date: '2022-01-03', level: 100, priceLevel: 100 }]
    expectCode(() => alignMarket(idx, rates([['2022-01-04', 7]])), 'missing-rate')
    expectCode(() => alignMarket([], rates([['2022-01-04', 7]])), 'bad-data')
    expectCode(() => alignMarket([...idx, idx[0]], rates([['2022-01-03', 7]])), 'bad-data')
    expectCode(() => alignMarket([{ ...idx[0], level: 0 }], rates([['2022-01-03', 7]])), 'bad-data')
    expectCode(() => alignMarket(idx, rates([['2022-01-03', -7]])), 'bad-data')
  })
  it('rejects bad amounts and strategy settings', () => {
    for (const bad of [0, -5, Number.NaN, Infinity]) expectCode(() => lumpSum(days, '2022-01-03', bad), 'invalid-input')
    expectCode(() => buyDips(days, '2022-01-03', AMOUNT, { parts: 0 }), 'invalid-input')
    expectCode(() => buyDips(days, '2022-01-03', AMOUNT, { parts: 2.5 }), 'invalid-input')
    expectCode(() => buyDips(days, '2022-01-03', AMOUNT, { dip: 0 }), 'invalid-input')
    expectCode(() => buyDips(days, '2022-01-03', AMOUNT, { dip: 1 }), 'invalid-input')
    expectCode(() => dollarCostAveraging(days, '2022-01-03', AMOUNT, { windowMonths: 0 }), 'invalid-input')
    expectCode(() => dollarCostAveraging(days, '2022-01-03', AMOUNT, { windowMonths: 1.5 }), 'invalid-input')
  })
  it('rejects bad compound interest input', () => {
    const ok = { start: 1000, monthlyAddition: 100, yearlyRate: 0.05, years: 1 }
    expectCode(() => compoundInterest({ ...ok, start: -1 }), 'invalid-input')
    expectCode(() => compoundInterest({ ...ok, monthlyAddition: -1 }), 'invalid-input')
    expectCode(() => compoundInterest({ ...ok, yearlyRate: -1 }), 'invalid-input')
    expectCode(() => compoundInterest({ ...ok, years: -1 }), 'invalid-input')
    expectCode(() => compoundInterest({ ...ok, years: 0.1 }), 'invalid-input')
    expectCode(() => compoundInterest({ ...ok, start: Number.NaN }), 'invalid-input')
  })
})
