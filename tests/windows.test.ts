import { describe, expect, it } from 'vitest'
import {
  addYears,
  buyDips,
  buyDipsWithSignals,
  buyDipTiers,
  CalcError,
  comparePlans,
  dollarCostAveraging,
  EQUAL_TIERS,
  GROWING_TIERS,
  lumpSum,
  PLAN_KEYS,
  runDipPlan,
  separateWindows,
  simulateWindows,
  summariseWindows,
  windowSpans,
  type DipPlanSpec,
  type StrategyResult,
} from '../src/calc/index.ts'
import { fromLevels, stepped, weekdays } from './fixtures/make.ts'

const AMOUNT = 100_000
const EQUAL: DipPlanSpec = { kind: 'tiers', tiers: EQUAL_TIERS, startPercent: 0, afterNewHigh: 'again', high: 'start' }
const SETTINGS = { dca: { windowMonths: null }, dip: EQUAL }

const e11a = () => fromLevels(['2020-01-06', '2021-01-06', '2022-01-06', '2023-01-06'], [100, 110, 121, 133.1])

function expectCode(fn: () => unknown, code: string) {
  try {
    fn()
  } catch (e) {
    expect(e).toBeInstanceOf(CalcError)
    expect((e as CalcError).code).toBe(code)
    return
  }
  throw new Error('expected a CalcError but nothing was thrown')
}

/** Everything that identifies a result, compared whole. */
const withoutSignals = (r: StrategyResult) => {
  const { signals: _signals, ...rest } = r as StrategyResult & { signals?: unknown }
  return rest
}
const same = (a: StrategyResult, b: StrategyResult) => expect(withoutSignals(a)).toEqual(withoutSignals(b))

describe('E11 windows (docs/calculations.md, section 11)', () => {
  it('E11a three windows; lump sum 110,000, monthly 105,000, dips 100,000 in each', () => {
    const days = e11a()
    expect(windowSpans(days, 1).map((s) => [s.startDate, s.endDate])).toEqual([
      ['2020-01-06', '2021-01-06'],
      ['2021-01-06', '2022-01-06'],
      ['2022-01-06', '2023-01-06'],
    ])
    const rows = simulateWindows(days, 1, AMOUNT, SETTINGS)
    expect(rows).toHaveLength(3)
    for (const r of rows) {
      expect(r.lumpSum.finalValue).toBeCloseTo(110_000, 6)
      expect(r.dollarCostAveraging.finalValue).toBeCloseTo(105_000, 6)
      expect(r.dollarCostAveraging.purchases.map((p) => p.rmb)).toEqual([50_000, 50_000])
      expect(r.buyDips.finalValue).toBe(100_000)
      expect(r.buyDips.cashLeft).toBe(100_000)
    }
    expect(separateWindows(days, 1)).toBe(3)
    const s = summariseWindows(rows)
    expect(s.count).toBe(3)
    expect(s.lumpSum).toEqual({ lowest: 110_000, median: 110_000, highest: 110_000 })
    expect(s.dollarCostAveragingBelowLumpSum).toBe(3)
    expect(s.buyDipsBelowLumpSum).toBe(3)
    expect(s.buyDipsAboveLumpSum).toBe(0)
  })

  it('E11b a signal on the window\'s last day buys nothing; the full data would have bought', () => {
    const days = fromLevels(['2020-01-06', '2020-07-01', '2021-01-06', '2021-01-07'], [100, 110, 104, 120])
    const spans = windowSpans(days, 1)
    expect(spans.map((s) => [s.startDate, s.endDate])).toEqual([['2020-01-06', '2021-01-06']])
    const [w] = simulateWindows(days, 1, AMOUNT, SETTINGS)
    expect(w.lumpSum.finalValue).toBeCloseTo(104_000, 6)
    expect(w.buyDips.finalValue).toBe(100_000)
    expect(w.buyDips.purchases).toEqual([])
    const full = buyDipTiers(days, '2020-01-06', AMOUNT, { tiers: EQUAL_TIERS })
    expect(full.purchases.map((p) => [p.date, p.rmb])).toEqual([['2021-01-07', 20_000]])
    expect(buyDipTiers(days.slice(0, 3), '2020-01-06', AMOUNT, { tiers: EQUAL_TIERS }).signals.map((s) => s.outcome)).toEqual(['data-ended'])
  })

  it('E11c a window\'s end on a weekend moves back to the last trading day', () => {
    const dates = weekdays('2022-01-03', '2023-12-29')
    const days = fromLevels(dates, dates.map((_, i) => 100 + (i % 7)))
    const w = windowSpans(days, 1).find((s) => s.startDate === '2022-07-01')!
    expect(addYears('2022-07-01', 1)).toBe('2023-07-01') // a Saturday
    expect(new Date('2023-07-01T00:00:00Z').getUTCDay()).toBe(6)
    expect(w.endDate).toBe('2023-06-30')
  })

  it('E11c-1 a 29 February start ends on 28 February when that row exists; the 1 March row is outside', () => {
    const days = fromLevels(['2020-02-29', '2020-12-01', '2021-02-26', '2021-02-28', '2021-03-01'], [100, 105, 108, 110, 120])
    expect(addYears('2020-02-29', 1)).toBe('2021-02-28')
    expect(addYears('2020-02-29', 4)).toBe('2024-02-29')
    const spans = windowSpans(days, 1)
    expect(spans.map((s) => [s.startDate, s.endDate])).toEqual([['2020-02-29', '2021-02-28']])
    expect(spans[0].endIndex).toBe(3)
  })

  it('E11c-2 a 29 February start with no row on 28 February ends on the last row before it', () => {
    const days = fromLevels(['2020-02-29', '2020-12-01', '2021-02-26', '2021-03-01'], [100, 105, 108, 120])
    expect(addYears('2020-02-29', 1)).toBe('2021-02-28')
    expect(new Date('2021-02-28T00:00:00Z').getUTCDay()).toBe(0) // a Sunday
    const spans = windowSpans(days, 1)
    expect(spans.map((s) => [s.startDate, s.endDate])).toEqual([['2020-02-29', '2021-02-26']])
    expect(spans[0].endIndex).toBe(2)
  })

  it('E11d no window fits: an empty list and no summary', () => {
    const dates = weekdays('2022-01-03', '2023-12-29')
    const days = fromLevels(dates, dates.map(() => 100))
    expect(windowSpans(days, 5)).toEqual([])
    expect(simulateWindows(days, 5, AMOUNT, SETTINGS)).toEqual([])
    expect(separateWindows(days, 5)).toBe(0)
    expectCode(() => summariseWindows([]), 'invalid-input')
  })

  it('a window length must be a whole number of years, 1 or more', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expectCode(() => windowSpans(e11a(), bad), 'invalid-input')
  })

  it('the data\'s first month starts a window from its first row, and the last fitting month is the last one', () => {
    const dates = weekdays('2016-12-09', '2022-02-04')
    const days = fromLevels(dates, dates.map(() => 100))
    const spans = windowSpans(days, 5)
    expect(spans[0].startDate).toBe('2016-12-09')
    expect(spans[1].startDate).toBe('2017-01-02')
    // 2022-01-03 + 5 years is after 2022-02-04 only if the start is after 2017-02-04
    expect(spans[spans.length - 1].startDate).toBe('2017-02-01')
    expect(spans.every((s) => addYears(s.startDate, 5) <= '2022-02-04')).toBe(true)
  })

  it('window result = the strategy run on the data cut off at the window\'s last day (lump sum, DCA, dips)', () => {
    const days = stepped('2020-01-01', '2023-12-29', { '2020-04-01': 90, '2020-09-01': 120, '2021-03-01': 100, '2021-11-01': 80, '2022-05-02': 130, '2022-10-03': 95, '2023-04-03': 140 }, 100, ['2020-05-25'])
    const spans = windowSpans(days, 2)
    expect(spans.length).toBeGreaterThan(20)
    const rows = simulateWindows(days, 2, AMOUNT, { dca: { windowMonths: null }, dip: EQUAL })
    expect(rows).toHaveLength(spans.length)
    rows.forEach((r, k) => {
      // Cut the data by hand: every row up to the window's last date, nothing later.
      const cut = days.filter((d) => d.date <= spans[k].endDate)
      same(r.lumpSum, lumpSum(cut, spans[k].startDate, AMOUNT))
      same(r.dollarCostAveraging, dollarCostAveraging(cut, spans[k].startDate, AMOUNT, { windowMonths: null }))
      same(r.buyDips, buyDipTiers(cut, spans[k].startDate, AMOUNT, { tiers: EQUAL_TIERS }))
      expect(r.lumpSum.endDate).toBe(spans[k].endDate)
      expect(r.dollarCostAveraging.endDate).toBe(spans[k].endDate)
      expect(r.buyDips.endDate).toBe(spans[k].endDate)
      expect(r.buyDips.startDate).toBe(spans[k].startDate)
    })
  })

  it('the high starts afresh at the window\'s first day: an earlier peak is never looked at', () => {
    // Price 200 in January 2020, 100 from 3 February on. Windows starting in February or later see a flat 100 and no signal;
    // the window starting in January starts at 200 and sees a 50% fall.
    const days = stepped('2020-01-01', '2021-12-31', { '2020-02-03': 100 }, 200)
    const rows = simulateWindows(days, 1, AMOUNT, SETTINGS)
    const jan = rows.find((r) => r.span.startDate === '2020-01-01')!
    const mar = rows.find((r) => r.span.startDate === '2020-03-02')!
    expect(jan.buyDips.purchases.length).toBeGreaterThan(0)
    expect(mar.buyDips.purchases).toEqual([])
    expect(mar.buyDips.finalValue).toBe(100_000)
  })

  it('the Simple plan and a 12-month monthly window also equal their cut-off runs', () => {
    const days = stepped('2020-01-01', '2023-12-29', { '2020-04-01': 90, '2021-03-01': 120, '2021-11-01': 80, '2022-10-03': 95 }, 100)
    const simple: DipPlanSpec = { kind: 'simple', parts: 4, dip: 0.1 }
    const rows = simulateWindows(days, 2, AMOUNT, { dca: { windowMonths: 12 }, dip: simple })
    rows.forEach((r) => {
      const cut = days.filter((d) => d.date <= r.span.endDate)
      same(r.dollarCostAveraging, dollarCostAveraging(cut, r.span.startDate, AMOUNT, { windowMonths: 12 }))
      same(r.buyDips, buyDips(cut, r.span.startDate, AMOUNT, { parts: 4, dip: 0.1 }))
    })
  })

  it('a monthly window longer than a window is an engine message, not a number', () => {
    expectCode(() => simulateWindows(e11a(), 1, AMOUNT, { dca: { windowMonths: 36 }, dip: EQUAL }), 'window-exceeds-data')
  })

  it('the summary: lowest, median (even and odd counts), highest, and counts below and above lump sum', () => {
    const days = stepped('2020-01-01', '2023-12-29', { '2020-04-01': 90, '2020-09-01': 120, '2021-03-01': 100, '2021-11-01': 80, '2022-05-02': 130, '2022-10-03': 95, '2023-04-03': 140 }, 100)
    const rows = simulateWindows(days, 1, AMOUNT, SETTINGS)
    const s = summariseWindows(rows)
    const sorted = (k: 'lumpSum' | 'dollarCostAveraging' | 'buyDips') => rows.map((r) => r[k].finalValue).sort((a, b) => a - b)
    for (const k of ['lumpSum', 'dollarCostAveraging', 'buyDips'] as const) {
      const v = sorted(k)
      expect(s[k].lowest).toBe(v[0])
      expect(s[k].highest).toBe(v[v.length - 1])
      const n = v.length
      expect(s[k].median).toBeCloseTo(n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2, 6)
    }
    expect(s.buyDipsBelowLumpSum).toBe(rows.filter((r) => r.buyDips.finalValue < r.lumpSum.finalValue).length)
    expect(s.buyDipsAboveLumpSum).toBe(rows.filter((r) => r.buyDips.finalValue > r.lumpSum.finalValue).length)
    expect(s.dollarCostAveragingBelowLumpSum).toBe(rows.filter((r) => r.dollarCostAveraging.finalValue < r.lumpSum.finalValue).length)
    // Hand-checked median: three values 1, 2, 10 -> 2; four values 1, 2, 4, 10 -> 3
    const fake = (v: number[]) => v.map((x) => ({ span: rows[0].span, lumpSum: { finalValue: x }, dollarCostAveraging: { finalValue: x }, buyDips: { finalValue: x } }) as never)
    expect(summariseWindows(fake([10, 1, 2])).lumpSum.median).toBe(2)
    expect(summariseWindows(fake([10, 1, 4, 2])).lumpSum.median).toBe(3)
  })

  it('separate periods: ten years hold two five-year periods', () => {
    const dates = weekdays('2016-12-09', '2026-12-23')
    const days = fromLevels(dates, dates.map(() => 100))
    expect(separateWindows(days, 5)).toBe(2)
    expect(separateWindows(days, 10)).toBe(1)
    expect(separateWindows(days, 11)).toBe(0)
  })
})

describe('E11e the table "The same period with other dip plans"', () => {
  const days = stepped('2020-01-01', '2022-12-30', { '2020-04-01': 90, '2020-09-01': 120, '2021-03-01': 100, '2021-11-01': 80, '2022-05-02': 130, '2022-10-03': 95 }, 100)
  const start = '2020-01-01'

  it('has the nine rows in the fixed order, and each row equals a separate engine run', () => {
    const rows = comparePlans(days, start, AMOUNT, { windowMonths: 12, dip: EQUAL, high: 'start' })
    expect(rows.map((r) => r.key)).toEqual([...PLAN_KEYS])
    expect(PLAN_KEYS).toEqual(['lumpSum', 'monthly', 'screenPlan', 'simple10x4', 'equalAgain', 'equalOnce', 'growingAgain', 'growingOnce', 'equalOnceHalf'])
    expect(rows.every((r) => r.result && r.message === null)).toBe(true)
    const get = (k: string) => rows.find((r) => r.key === k)!.result!
    same(get('lumpSum'), lumpSum(days, start, AMOUNT))
    same(get('monthly'), dollarCostAveraging(days, start, AMOUNT, { windowMonths: 12 }))
    same(get('screenPlan'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, startPercent: 0, afterNewHigh: 'again', high: 'start' }))
    same(get('simple10x4'), buyDips(days, start, AMOUNT, { parts: 4, dip: 0.1 }))
    same(get('equalAgain'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, afterNewHigh: 'again' }))
    same(get('equalOnce'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, afterNewHigh: 'once' }))
    same(get('growingAgain'), buyDipTiers(days, start, AMOUNT, { tiers: GROWING_TIERS, afterNewHigh: 'again' }))
    same(get('growingOnce'), buyDipTiers(days, start, AMOUNT, { tiers: GROWING_TIERS, afterNewHigh: 'once' }))
    same(get('equalOnceHalf'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, afterNewHigh: 'once', startPercent: 50 }))
  })

  it('the row for the screen\'s own plan equals the headline engine, for a Simple screen plan and an odd Tiers plan', () => {
    const simple: DipPlanSpec = { kind: 'simple', parts: 6, dip: 0.075 }
    const odd: DipPlanSpec = { kind: 'tiers', tiers: [{ fall: 0.07, share: 60 }, { fall: 0.2, share: 40 }], startPercent: 30, afterNewHigh: 'once', high: 'rolling' }
    for (const dip of [simple, odd]) {
      const rows = comparePlans(days, start, AMOUNT, { windowMonths: null, dip, high: 'start' })
      same(rows.find((r) => r.key === 'screenPlan')!.result!, runDipPlan(days, start, AMOUNT, dip))
    }
    same(runDipPlan(days, start, AMOUNT, simple), buyDips(days, start, AMOUNT, { parts: 6, dip: 0.075 }))
  })

  it('the preset rows follow the screen\'s "high" setting; the Simple 10% x 4 row too', () => {
    const rows = comparePlans(days, start, AMOUNT, { windowMonths: null, dip: EQUAL, high: 'rolling' })
    const get = (k: string) => rows.find((r) => r.key === k)!.result!
    same(get('equalAgain'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, afterNewHigh: 'again', high: 'rolling' }))
    same(get('equalOnceHalf'), buyDipTiers(days, start, AMOUNT, { tiers: EQUAL_TIERS, afterNewHigh: 'once', startPercent: 50, high: 'rolling' }))
    same(get('simple10x4'), buyDipsWithSignals(days, start, AMOUNT, { parts: 4, dip: 0.1, high: 'rolling' }))
  })

  it('buyDipsWithSignals with the default high is unchanged (E10k)', () => {
    const a = buyDipsWithSignals(days, start, AMOUNT, { parts: 4, dip: 0.1 })
    const b = buyDipsWithSignals(days, start, AMOUNT, { parts: 4, dip: 0.1, high: 'start' })
    same(a, b)
    expect(a.purchases).toEqual(buyDips(days, start, AMOUNT, { parts: 4, dip: 0.1 }).purchases)
  })

  it('a row that cannot run carries a message and no numbers; the others still run', () => {
    // 1.50 RMB: 50% on the start day leaves 0.75 RMB of dip money, too small to cut into 100 parts.
    const tiny = comparePlans(days, start, 1.5, { windowMonths: null, dip: EQUAL, high: 'start' })
    const t = tiny.find((r) => r.key === 'equalOnceHalf')!
    expect(t.result).toBeNull()
    expect(t.message).toMatch(/under 1 RMB/)
    expect(tiny.find((r) => r.key === 'lumpSum')!.result).not.toBeNull()
  })
})

describe('step 6.3 fix round', () => {
  const days = stepped('2020-01-01', '2022-12-30', { '2020-04-01': 90, '2020-09-01': 120, '2021-03-01': 100, '2021-11-01': 80 }, 100)

  it('a weekend start: the plans table schedules monthly buying like the headline (entered day of the month)', () => {
    // Saturday 2020-02-29: the start day is Monday 2020-03-02, but the monthly day stays the 29th (30 March, not 2 April).
    const entered = '2020-02-29'
    const headline = dollarCostAveraging(days, entered, AMOUNT, { windowMonths: 12 })
    const row = comparePlans(days, entered, AMOUNT, { windowMonths: 12, dip: EQUAL, high: 'start' }).find((r) => r.key === 'monthly')!.result!
    expect(row.purchases.map((p) => p.date)).toEqual(headline.purchases.map((p) => p.date))
    expect(row.finalValue).toBe(headline.finalValue)
    expect(headline.purchases[0].date).toBe('2020-03-02')
    expect(headline.purchases[1].date).toBe('2020-03-30')
    // Run from the resolved day the schedule is different (the second purchase on 2 April): the fault this guards against.
    const fromResolved = dollarCostAveraging(days, '2020-03-02', AMOUNT, { windowMonths: 12 })
    expect(fromResolved.purchases[1].date).toBe('2020-04-02')
    expect(fromResolved.finalValue).not.toBe(headline.finalValue)
  })

  it('E11e hand-worked preset example: the figures of the document', () => {
    const d = fromLevels(['2022-01-03', '2022-01-04', '2022-01-05', '2022-01-06'], [100, 94, 94, 100])
    const rows = comparePlans(d, '2022-01-03', AMOUNT, { windowMonths: null, dip: { kind: 'simple', parts: 4, dip: 0.1 }, high: 'start' })
    const get = (k: string) => rows.find((r) => r.key === k)!.result!
    const figures = (k: string) => [get(k).finalValue, get(k).cashLeft, get(k).purchases.filter((p) => p.rmb > 0).length]
    expect(figures('lumpSum')).toEqual([100_000, 0, 1])
    expect(figures('monthly')).toEqual([100_000, 0, 1])
    expect(figures('screenPlan')).toEqual([100_000, 100_000, 0])
    expect(figures('simple10x4')).toEqual([100_000, 100_000, 0])
    expect(figures('equalAgain')).toEqual([101_276.59574468, 80_000, 1])
    expect(figures('equalOnce')).toEqual([101_276.59574468, 80_000, 1])
    expect(figures('growingAgain')).toEqual([100_638.29787234, 90_000, 1])
    expect(figures('growingOnce')).toEqual([100_638.29787234, 90_000, 1])
    expect(figures('equalOnceHalf')).toEqual([100_638.29787234, 40_000, 2])
    expect(get('equalOnceHalf').purchases.map((p) => [p.date, p.rmb])).toEqual([['2022-01-03', 50_000], ['2022-01-05', 10_000]])
  })

  it('one cent per purchase: every window is checked, and the whole set fails with the engine message', () => {
    const SIMPLE1: DipPlanSpec = { kind: 'simple', parts: 1, dip: 0.1 }
    // 0.01 RMB, one part: fine as a headline on a one-month run, but a one-year window buys monthly more than once.
    expect(() => dollarCostAveraging(days.slice(0, 3), days[0].date, 0.01, { windowMonths: null })).not.toThrow()
    expectCode(() => simulateWindows(days, 1, 0.01, { dca: { windowMonths: null }, dip: SIMPLE1 }), 'invalid-input')
    expect(() => simulateWindows(days, 1, 0.01, { dca: { windowMonths: null }, dip: SIMPLE1 })).toThrow(/at least 0\.01 RMB/)
    // 0.12 RMB covers 12 monthly purchases of one year-long windows only if every window has at most 12.
    expect(() => simulateWindows(days, 1, 0.12, { dca: { windowMonths: 12 }, dip: SIMPLE1 })).not.toThrow()
    expectCode(() => simulateWindows(days, 1, 0.11, { dca: { windowMonths: 12 }, dip: SIMPLE1 }), 'invalid-input')
    // The Simple plan's own part count counts too: 0.03 RMB cannot fund 4 parts, with a single monthly purchase.
    expectCode(() => simulateWindows(days, 1, 0.03, { dca: { windowMonths: 1 }, dip: { kind: 'simple', parts: 4, dip: 0.1 } }), 'invalid-input')
  })

  it('one cent per purchase in the plans table: monthly and Simple 10% x 4 show the message, the other rows stay', () => {
    const rows = comparePlans(days, '2020-01-01', 0.03, { windowMonths: 12, dip: { kind: 'simple', parts: 1, dip: 0.1 }, high: 'start' })
    const get = (k: string) => rows.find((r) => r.key === k)!
    expect(get('monthly').result).toBeNull()
    expect(get('monthly').message).toMatch(/at least 0\.01 RMB/)
    expect(get('simple10x4').result).toBeNull()
    expect(get('simple10x4').message).toMatch(/at least 0\.01 RMB/)
    expect(get('lumpSum').result).not.toBeNull()
    // Exactly four cents is enough for four parts.
    expect(comparePlans(days, '2020-01-01', 0.04, { windowMonths: null, dip: EQUAL, high: 'start' }).find((r) => r.key === 'simple10x4')!.result).not.toBeNull()
    // The screen's own Simple plan row follows the same rule.
    const own = comparePlans(days, '2020-01-01', 0.03, { windowMonths: null, dip: { kind: 'simple', parts: 4, dip: 0.1 }, high: 'start' })
    expect(own.find((r) => r.key === 'screenPlan')!.result).toBeNull()
  })

  it('an oversized length (a target year past 9999) fits no window and counts no separate period; no wrong text comparison', () => {
    const dates = weekdays('2016-12-09', '2026-12-23')
    const d = fromLevels(dates, dates.map(() => 100))
    expect(windowSpans(d, 9_990)).toEqual([])
    expect(windowSpans(d, 100_000)).toEqual([])
    expect(separateWindows(d, 9_990)).toBe(0)
    expect(separateWindows(d, 100_000)).toBe(0)
    // Near the end of year 9999 a year past 9999 is still compared as a number.
    const late = fromLevels(['9990-01-03', '9999-12-30'], [100, 100])
    expect(windowSpans(late, 9)).toHaveLength(1)
    expect(windowSpans(late, 10)).toHaveLength(0)
    expect(separateWindows(late, 9)).toBe(1)
    expect(separateWindows(late, 10)).toBe(0)
  })
})
