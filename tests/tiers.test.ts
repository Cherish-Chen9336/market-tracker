import { describe, expect, it } from 'vitest'
import {
  alignMarket,
  buyDips,
  buyDipsWithSignals,
  buyDipTiers,
  CalcError,
  checkPurchasesFit,
  dollarCostAveraging,
  EQUAL_TIERS,
  fallFromHigh,
  GROWING_TIERS,
  lumpSum,
  simpleDipLevels,
  type StrategyResult,
  type Tier,
  type TierResult,
  type TierOptions,
} from '../src/calc/index.ts'
import { consecutive, fromLevels, weekdays } from './fixtures/make.ts'

const AMOUNT = 100_000
const START = '2022-01-03'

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

/** Section 7 invariants. */
function expectInvariants(r: StrategyResult) {
  const last = r.ledger[r.ledger.length - 1]
  expect(last.holdingRmb + last.cashRmb).toBeCloseTo(r.finalValue, 6)
  const sum = r.purchases.reduce((a, p) => a + Math.round(p.rmb * 100), 0)
  expect(sum).toBe(Math.round(r.invested * 100))
  expect(Math.round((r.invested + r.cashLeft) * 100)).toBe(Math.round(r.startAmount * 100))
  expect(r.ledger[0].valueRmb).toBe(r.startAmount)
  expect(r.ledger[0].date).toBe(r.startDate)
}

const run = (closes: number[], options: TierOptions = {}, amount = AMOUNT) =>
  buyDipTiers(consecutive(closes), START, amount, options)
const t = (pairs: [number, number][]): Tier[] => pairs.map(([fall, share]) => ({ fall, share }))
const spent = (r: StrategyResult) => r.purchases.map((p) => [p.date, p.rmb, p.indexLevel])

describe('E10 tiered dips (amount 100,000, equal tiers 5/10/15/20/30 unless stated)', () => {
  it('E10a five tiers, equal', () => {
    const r = run([100, 94, 96, 89, 84, 79, 69, 75])
    expect(r.signals.map((s) => [s.signalDate, s.tier, s.outcome])).toEqual([
      ['2022-01-04', 1, 'bought'],
      ['2022-01-06', 2, 'bought'],
      ['2022-01-07', 3, 'bought'],
      ['2022-01-10', 4, 'bought'],
      ['2022-01-11', 5, 'bought'],
    ])
    expect(r.purchases.map((p) => [p.rmb, p.indexLevel])).toEqual([
      [20_000, 96],
      [20_000, 84],
      [20_000, 79],
      [20_000, 69],
      [20_000, 75],
    ])
    expect(r.finalValue).toBeCloseTo(94_208.615064, 6)
    expectInvariants(r)
  })
  it('E10b growing shares', () => {
    const r = run([100, 94, 96, 89, 84, 79, 69, 75], { tiers: GROWING_TIERS })
    expect(r.purchases.map((p) => p.rmb)).toEqual([10_000, 15_000, 20_000, 25_000, 30_000])
    expect(r.finalValue).toBeCloseTo(97_366.611958, 6)
    expectInvariants(r)
  })
  it('E10c three tiers in one day', () => {
    const r = run([100, 84, 90, 95])
    expect(r.signals.map((s) => s.tier)).toEqual([1, 2, 3])
    expect(spent(r)).toEqual([
      ['2022-01-05', 20_000, 90],
      ['2022-01-05', 20_000, 90],
      ['2022-01-05', 20_000, 90],
    ])
    expect(r.finalValue).toBeCloseTo(103_333.333333, 6)
    expect(r.averageCashShare).toBeCloseTo(0.696774, 6)
    expectInvariants(r)
  })
  it('E10d buy again against buy once', () => {
    const closes = [100, 95, 101, 95, 90, 100]
    const again = run(closes, { afterNewHigh: 'again' })
    expect(again.purchases.map((p) => p.indexLevel)).toEqual([101, 90, 100])
    expect(again.finalValue).toBeCloseTo(102_024.20242, 5)
    expectInvariants(again)
    const once = run(closes, { afterNewHigh: 'once' })
    expect(once.purchases.map((p) => p.indexLevel)).toEqual([101, 100])
    expect(once.finalValue).toBeCloseTo(99_801.980198, 6)
    expectInvariants(once)
  })
  it('E10e reached with no money left', () => {
    const r = run([100, 95, 101, 95, 90, 95], { tiers: t([[0.05, 50], [0.1, 50]]) })
    expect(r.purchases.map((p) => [p.rmb, p.indexLevel])).toEqual([
      [50_000, 101],
      [50_000, 90],
    ])
    expect(r.signals.map((s) => [s.signalDate, s.tier, s.outcome])).toEqual([
      ['2022-01-04', 1, 'bought'],
      ['2022-01-06', 1, 'bought'],
      ['2022-01-07', 2, 'no-money'],
    ])
    expect(r.signals[2]).toMatchObject({ purchaseDate: null, rmb: 0 })
    expect(r.finalValue).toBeCloseTo(99_807.480748, 6)
    expectInvariants(r)
  })
  it('E10f half on the start day', () => {
    const r = run([100, 94, 96, 110], { startPercent: 50 })
    expect(r.purchases.map((p) => [p.date, p.rmb, p.indexLevel])).toEqual([
      ['2022-01-03', 50_000, 100],
      ['2022-01-05', 10_000, 96],
    ])
    expect(r.finalValue).toBeCloseTo(106_458.333333, 6)
    expectInvariants(r)
  })
  it('E10g the rolling high', () => {
    const days = consecutive([100, 94, 93, 92, 93.5, 88, 90, 99])
    const tiers = t([[0.05, 30], [0.1, 70]])
    // A 3-day window (today and the 2 before) is a setting of the code; the screen only offers 252.
    const rolling = buyDipTiers(days, START, AMOUNT, { tiers, high: 'rolling', rollingDays: 3 })
    expect(rolling.purchases.map((p) => [p.rmb, p.indexLevel])).toEqual([
      [30_000, 93],
      [30_000, 90],
    ])
    expect(rolling.signals.map((s) => [s.signalDate, s.tier, s.high])).toEqual([
      ['2022-01-04', 1, 100],
      ['2022-01-10', 1, 93.5],
    ])
    expect(rolling.finalValue).toBeCloseTo(104_935.483871, 6)
    expectInvariants(rolling)
    const fall = fallFromHigh(days, START, { high: 'rolling', rollingDays: 3 })
    expect(fall.map((f) => f.high)).toEqual([100, 100, 100, 94, 93.5, 93.5, 93.5, 99])
    const since = buyDipTiers(days, START, AMOUNT, { tiers })
    expect(since.purchases.map((p) => [p.rmb, p.indexLevel])).toEqual([
      [30_000, 93],
      [70_000, 90],
    ])
    expect(since.finalValue).toBeCloseTo(108_935.483871, 6)
    expectInvariants(since)
  })
  it('E10h never triggered', () => {
    const r = run([100, 95, 90, 70, 80], { tiers: t([[0.4, 100]]) })
    expect(r.purchases).toHaveLength(0)
    expect(r.signals).toHaveLength(0) // 70 stays above the 40% line (60)
    expect(r.finalValue).toBe(100_000)
    expect(r.cashLeft).toBe(100_000)
    expect(r.averageCashShare).toBe(1)
    expectInvariants(r)
  })
  it('E10i rebound before the purchase', () => {
    const r = run([100, 80, 99])
    expect(r.signals.map((s) => s.tier)).toEqual([1, 2, 3, 4])
    expect(r.purchases).toHaveLength(4)
    expect(r.purchases.every((p) => p.indexLevel === 99 && p.rmb === 20_000)).toBe(true)
    expect(r.finalValue).toBe(100_000)
    expectInvariants(r)
  })
  it('E10j part of a share', () => {
    const r = run([100, 95, 101, 95, 96], { tiers: t([[0.05, 60], [0.1, 40]]) })
    expect(r.purchases.map((p) => [p.date, p.rmb, p.indexLevel])).toEqual([
      ['2022-01-05', 60_000, 101],
      ['2022-01-07', 40_000, 96],
    ])
    expect(r.signals.map((s) => s.outcome)).toEqual(['bought', 'bought-part'])
    expect(r.finalValue).toBeCloseTo(97_029.70297, 5)
    expectInvariants(r)
  })
})

describe('E10n a later price changes nothing earlier', () => {
  // Invented closes with a clear fall and a rebound. D is any day; everything after D is replaced.
  const BASE = [100, 96, 92, 97, 88, 85, 90, 80, 84, 95, 110, 70, 75, 72]
  const days = (closes: number[]) => consecutive(closes)
  const after = (closes: number[], d: number, replacement: number[]) => [...closes.slice(0, d + 1), ...replacement]
  /** Ways to replace the closes after day d: the first day alone, then all later days. */
  const variants = (d: number): { name: string; closes: number[] }[] => {
    const n = BASE.length - d - 1
    const fill = (f: (k: number) => number) => Array.from({ length: n }, (_, k) => f(k))
    const out = [
      { name: 'D+1 alone: spike', closes: after(BASE, d, [1000, ...BASE.slice(d + 2)]) },
      { name: 'D+1 alone: crash', closes: after(BASE, d, [1, ...BASE.slice(d + 2)]) },
      { name: 'D+1 alone: same as D', closes: after(BASE, d, [BASE[d], ...BASE.slice(d + 2)]) },
      { name: 'all later: spike far above every earlier close', closes: after(BASE, d, fill((k) => 1000 + k)) },
      { name: 'all later: crash', closes: after(BASE, d, fill((k) => 1 + k)) },
      { name: 'all later: rise then fall', closes: after(BASE, d, fill((k) => (k % 2 === 0 ? 300 : 50))) },
      { name: 'all later: flat at D', closes: after(BASE, d, fill(() => BASE[d])) },
    ]
    return out
  }
  const tiers = t([[0.05, 30], [0.1, 30], [0.2, 40]])
  const cases: { name: string; options: TierOptions }[] = [
    { name: 'Tiers, high since the start, buy again', options: { tiers, afterNewHigh: 'again' } },
    { name: 'Tiers, high since the start, buy once, 20% on the start day', options: { tiers, afterNewHigh: 'once', startPercent: 20 } },
    { name: 'Tiers, rolling high (4 days), buy again', options: { tiers, high: 'rolling', rollingDays: 4, afterNewHigh: 'again' } },
    { name: 'Tiers, rolling high (4 days), buy once', options: { tiers, high: 'rolling', rollingDays: 4, afterNewHigh: 'once' } },
  ]
  /** What may be compared for a day d and the day after it (d + 1). */
  function expectSameUpTo(a: StrategyResult, b: StrategyResult, d: number, label: string) {
    const dDate = days(BASE)[d].date
    const nextDate = days(BASE)[d + 1].date
    expect(b.ledger.slice(0, d + 1), `${label}: ledger rows up to D`).toEqual(a.ledger.slice(0, d + 1))
    const upToD = (r: StrategyResult) => r.purchases.filter((p) => p.date <= dDate)
    expect(upToD(b), `${label}: purchases up to D`).toEqual(upToD(a))
    // D+1's own purchases: the date and the RMB are fixed on D; the price paid and the units belong to D+1's close.
    const upToNext = (r: StrategyResult) => r.purchases.filter((p) => p.date <= nextDate).map((p) => [p.date, p.rmb])
    expect(upToNext(b), `${label}: purchase dates and RMB up to D+1`).toEqual(upToNext(a))
  }
  for (let d = 0; d < BASE.length - 1; d++) {
    it(`E10n Tiers: every later price replaced, D = day ${d}`, () => {
      for (const { name: caseName, options } of cases) {
        const a = buyDipTiers(days(BASE), START, AMOUNT, options)
        const fallsA = fallFromHigh(days(BASE), START, options)
        for (const v of variants(d)) {
          const label = `${caseName}; ${v.name}`
          const b = buyDipTiers(days(v.closes), START, AMOUNT, options)
          const dDate = days(BASE)[d].date
          const upToD = <T extends { date: string }>(rows: T[]) => rows.filter((r) => r.date <= dDate)
          expect(b.signals.filter((s) => s.signalDate <= dDate), `${label}: signals up to D`).toEqual(a.signals.filter((s) => s.signalDate <= dDate))
          expect(upToD(fallFromHigh(days(v.closes), START, options)), `${label}: falls up to D`).toEqual(upToD(fallsA))
          expectSameUpTo(a, b, d, label)
        }
      }
    })
    it(`E10n Simple plan, both code paths: every later price replaced, D = day ${d}`, () => {
      for (const high of ['start', 'rolling'] as const) {
        const options = { parts: 4, dip: 0.05, high, rollingDays: 4 }
        const withSignals = buyDipsWithSignals(days(BASE), START, AMOUNT, options)
        const original = buyDips(days(BASE), START, AMOUNT, { parts: 4, dip: 0.05 })
        const dDate = days(BASE)[d].date
        for (const v of variants(d)) {
          const label = `Simple, ${high}; ${v.name}`
          const b = buyDipsWithSignals(days(v.closes), START, AMOUNT, options)
          expect(b.signals.filter((s) => s.signalDate <= dDate), `${label}: signals up to D`).toEqual(withSignals.signals.filter((s) => s.signalDate <= dDate))
          expectSameUpTo(withSignals, b, d, label)
          if (high === 'start') expectSameUpTo(original, buyDips(days(v.closes), START, AMOUNT, { parts: 4, dip: 0.05 }), d, `buyDips; ${v.name}`)
        }
      }
    })
  }
  describe('an interior start: rows before the start day, then the same closes', () => {
    // Three rows before the start (far from the later closes), then BASE. A bug that peeks only when the start is partway
    // through the history, or that lets the rows before the start in, would show here.
    const PREFIX = [300, 40, 250]
    const full = [...PREFIX, ...BASE]
    const all = consecutive(full)
    const startDate = all[PREFIX.length].date
    const rebuilt = (closes: number[]) => consecutive(closes)
    const names = (d: number) => variants(d).map((v) => v.name)
    const sameUpTo = (a: StrategyResult, b: StrategyResult, dDate: string, nextDate: string, label: string) => {
      const upTo = <T extends { date: string }>(rows: T[], last: string) => rows.filter((r) => r.date <= last)
      expect(upTo(b.ledger, dDate), `${label}: ledger up to D`).toEqual(upTo(a.ledger, dDate))
      expect(upTo(b.purchases, dDate), `${label}: purchases up to D`).toEqual(upTo(a.purchases, dDate))
      const dated = (r: StrategyResult) => upTo(r.purchases, nextDate).map((x) => [x.date, x.rmb])
      expect(dated(b), `${label}: purchase dates and RMB up to D+1`).toEqual(dated(a))
    }
    it('has a known purchase after the start, and the rows before the start change nothing', () => {
      const a = buyDipTiers(all, startDate, AMOUNT, { tiers })
      expect(spent(a).find((x) => x[0] === all[PREFIX.length + 3].date)).toEqual([all[PREFIX.length + 3].date, 30_000, 97])
      for (const other of [[1, 1, 1], [9999, 5, 700]]) {
        const b = buyDipTiers(rebuilt([...other, ...BASE]), startDate, AMOUNT, { tiers })
        expect(b.purchases).toEqual(a.purchases)
        expect(b.signals).toEqual(a.signals)
      }
    })
    for (let d = 0; d < BASE.length - 1; d++) {
      it(`E10n interior start, Tiers and both Simple code paths: every later price replaced, D = day ${d} after the start`, () => {
        const dDate = all[PREFIX.length + d].date
        const nextDate = all[PREFIX.length + d + 1].date
        const vs = variants(d).map((v) => ({ name: v.name, closes: [...PREFIX, ...v.closes] }))
        expect(vs.map((v) => v.name)).toEqual(names(d))
        for (const { name: caseName, options } of cases) {
          const a = buyDipTiers(all, startDate, AMOUNT, options)
          const fallsA = fallFromHigh(all, startDate, options)
          for (const v of vs) {
            const label = `interior; ${caseName}; ${v.name}`
            const b = buyDipTiers(rebuilt(v.closes), startDate, AMOUNT, options)
            expect(b.signals.filter((x) => x.signalDate <= dDate), `${label}: signals up to D`).toEqual(a.signals.filter((x) => x.signalDate <= dDate))
            const fb = fallFromHigh(rebuilt(v.closes), startDate, options)
            expect(fb.filter((x) => x.date <= dDate), `${label}: falls up to D`).toEqual(fallsA.filter((x) => x.date <= dDate))
            sameUpTo(a, b, dDate, nextDate, label)
          }
        }
        for (const high of ['start', 'rolling'] as const) {
          const options = { parts: 4, dip: 0.05, high, rollingDays: 4 }
          const withSignals = buyDipsWithSignals(all, startDate, AMOUNT, options)
          const original = buyDips(all, startDate, AMOUNT, { parts: 4, dip: 0.05 })
          for (const v of vs) {
            const label = `interior; Simple, ${high}; ${v.name}`
            const b = buyDipsWithSignals(rebuilt(v.closes), startDate, AMOUNT, options)
            expect(b.signals.filter((x) => x.signalDate <= dDate), `${label}: signals up to D`).toEqual(withSignals.signals.filter((x) => x.signalDate <= dDate))
            sameUpTo(withSignals, b, dDate, nextDate, label)
            if (high === 'start') sameUpTo(original, buyDips(rebuilt(v.closes), startDate, AMOUNT, { parts: 4, dip: 0.05 }), dDate, nextDate, `interior; buyDips; ${v.name}`)
          }
        }
      })
    }
  })
  it('E10n the document example: the signal on D is the same, the purchase on D+1 pays D+1\'s own close', () => {
    const closes = [100, 96, 92, 97, 88]
    const options = { tiers, afterNewHigh: 'again' } as const
    const plain = buyDipTiers(days([...closes, 85, 80]), START, AMOUNT, options)
    const spike = buyDipTiers(days([...closes, 1000, 80]), START, AMOUNT, options)
    const signalsOn = (r: TierResult, date: string) => r.signals.filter((s) => s.signalDate === date)
    expect(signalsOn(plain, '2022-01-07').map((x) => [x.tier, x.high, x.close])).toEqual([[2, 100, 88]])
    expect(signalsOn(spike, '2022-01-07')).toEqual(signalsOn(plain, '2022-01-07'))
    expect(spent(plain).filter((p) => p[0] <= '2022-01-06')).toEqual([['2022-01-06', 30_000, 97]])
    expect(spent(spike).filter((p) => p[0] <= '2022-01-06')).toEqual([['2022-01-06', 30_000, 97]])
    expect(spent(plain).find((p) => p[0] === '2022-01-10')).toEqual(['2022-01-10', 30_000, 85])
    expect(spent(spike).find((p) => p[0] === '2022-01-10')).toEqual(['2022-01-10', 30_000, 1000])
  })
})

describe('E10k the Simple plan through the shared loop equals the original function', () => {
  const same = (closes: number[], amount: number, options: { parts?: number; dip?: number } = {}) => {
    const days = consecutive(closes)
    const a = buyDips(days, START, amount, options)
    const { signals, ...b } = buyDipsWithSignals(days, START, amount, options)
    expect(b).toEqual(a)
    return { a, signals }
  }
  it('E10k the data of E6a-E6i, every purchase, ledger row and the summary', () => {
    same([100, 89, 90, 81, 85], AMOUNT)
    same([100, 79, 90, 81, 85], AMOUNT)
    same([100, 90, 85, 80, 95], AMOUNT)
    same([100, 90, 110, 98, 97, 100], AMOUNT)
    same([100, 95, 90], AMOUNT)
    same([100, 0.00000005, 0.00000005], AMOUNT, { dip: 0.5 })
    same([100, 1e-8, 1e-8], AMOUNT, { dip: 0.9999999995, parts: 1 })
    same([100, 90, 80, 70], AMOUNT, { parts: 1 })
  })
  it('E10k the data of E6f (price-only and valuation levels diverge)', () => {
    const dates = weekdays('2022-01-03', '2022-01-05')
    const days = alignMarket(
      [
        { date: dates[0], level: 100, priceLevel: 100 },
        { date: dates[1], level: 100, priceLevel: 85 },
        { date: dates[2], level: 100, priceLevel: 85 },
      ],
      [{ date: dates[0], rate: 7 }],
    )
    const a = buyDips(days, dates[0], AMOUNT)
    const { signals, ...b } = buyDipsWithSignals(days, dates[0], AMOUNT)
    expect(b).toEqual(a)
    expect(a.purchases).toHaveLength(1)
    expect(signals).toHaveLength(1)
  })
  it('E10k odd amounts, purchase by purchase (amounts recorded from the code before the change)', () => {
    const closes = [100, 90, 110, 98, 97, 100, 80, 70, 95]
    const one = same(closes, 101.03, { parts: 4 })
    expect(one.a.purchases.map((p) => p.rmb)).toEqual([25.25, 25.25, 25.25, 25.28])
    const two = same(closes, 100_000.01, { parts: 3 })
    expect(two.a.purchases.map((p) => p.rmb)).toEqual([33_333.33, 33_333.33, 33_333.35])
  })
  it('E10k a range of inputs: amounts, parts, dip sizes, seeded random closes', () => {
    let seed = 12345
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    let compared = 0
    for (let run = 0; run < 40; run++) {
      const closes = [100]
      for (let i = 1; i < 80; i++) closes.push(Math.max(1, closes[i - 1] * (1 + (next() - 0.5) * 0.12)))
      for (const amount of [100_000, 101.03, 100_000.01, 12_345.67, 0.07]) {
        for (const parts of [1, 3, 4, 6, 10, 100]) {
          for (const dip of [0.01, 0.05, 0.1, 0.25, 0.5, 0.9]) {
            same(closes, amount, { parts, dip })
            compared++
          }
        }
      }
    }
    expect(compared).toBe(40 * 5 * 6 * 6)
  })
  it('E10k the defaults agree too', () => {
    same([100, 90, 110, 98, 97, 100], AMOUNT)
  })
  it('E10k 100% on the start day equals lump sum (E3a data)', () => {
    const closes = [100, 90, 120, 110]
    const days = consecutive(closes)
    const r = buyDipTiers(days, START, AMOUNT, { startPercent: 100 })
    const { signals, ...rest } = r
    expect(signals.every((s) => s.outcome === 'no-money' || s.outcome === 'data-ended')).toBe(true)
    expect(rest).toEqual(lumpSum(days, START, AMOUNT))
  })
})

describe('E10l small cases', () => {
  it('E10l a tie with the high is not a new high', () => {
    // Tiers 5/10; the 5% tier is used on D1. D2 ties the high (100): no reset, so D3 at 95 buys nothing.
    const r = run([100, 95, 100, 95, 95], { tiers: t([[0.05, 50], [0.1, 50]]) })
    expect(r.signals).toHaveLength(1)
    expect(r.purchases).toHaveLength(1)
    // 101 is a new high: the same path resets the tiers.
    const reset = run([100, 95, 101, 95, 95], { tiers: t([[0.05, 50], [0.1, 50]]) })
    expect(reset.signals).toHaveLength(2)
    expect(fallFromHigh(consecutive([100, 100]), START)[1].fall).toBe(0)
  })
  it('E10l a peak leaving the 252-day window lowers the high without making tiers available', () => {
    const dates = weekdays('2022-01-03', '2023-12-29')
    const closes = dates.map((_, i) => (i === 0 ? 100 : i === 259 ? 89 : 94))
    const days = fromLevels(dates, closes)
    const tiers = t([[0.05, 50], [0.1, 50]])
    const fall = fallFromHigh(days, START, { high: 'rolling' })
    expect(fall[251].high).toBe(100) // D0 is still inside the window
    expect(fall[252].high).toBe(94) // D0 has left it
    expect(fall[252].fall).toBe(0)
    const rolling = buyDipTiers(days, START, AMOUNT, { tiers, high: 'rolling' })
    expect(rolling.signals.map((s) => s.signalDate)).toEqual([dates[1]]) // 89 <= 94 x 0.95, but that tier is used
    const since = buyDipTiers(days, START, AMOUNT, { tiers })
    expect(since.signals.map((s) => [s.signalDate, s.tier])).toEqual([[dates[1], 1], [dates[259], 2]])
  })
  it('E10l a close just inside and just outside the tolerance', () => {
    const tiers = t([[0.05, 100]])
    expect(run([100, 95 * (1 + 5e-10), 100], { tiers }).signals).toHaveLength(1)
    expect(run([100, 95 * (1 + 2e-9), 100], { tiers }).signals).toHaveLength(0)
  })
  it('E10l a signal on the last day, with money left and without: data ended, nothing bought', () => {
    const withMoney = run([100, 95, 90], { tiers: t([[0.05, 50], [0.1, 50]]) })
    expect(withMoney.signals.map((s) => s.outcome)).toEqual(['bought', 'data-ended'])
    expect(withMoney.purchases).toHaveLength(1)
    expect(withMoney.signals[1]).toMatchObject({ purchaseDate: null, rmb: 0 })
    const without = run([100, 95, 101, 95, 90], { tiers: t([[0.05, 50], [0.1, 50]]) })
    expect(without.signals.map((s) => s.outcome)).toEqual(['bought', 'bought', 'data-ended'])
    expect(without.purchases).toHaveLength(2)
    expect(without.cashLeft).toBe(0)
    expectInvariants(withMoney)
    expectInvariants(without)
  })
  it('E10l dip money of 0 is allowed; 0.50 RMB is a message', () => {
    const none = run([100, 90, 80], { startPercent: 100 })
    expect(none.signals.map((s) => s.outcome)).toEqual(['no-money', 'no-money', 'data-ended', 'data-ended'])
    expect(none.purchases).toHaveLength(1)
    expect(run([100, 90], { startPercent: 100 }, 0.5).purchases).toHaveLength(1)
    expectCode(() => run([100, 90], {}, 0.5), 'invalid-input')
    expectCode(() => run([100, 90], { startPercent: 50 }, 1), 'invalid-input') // 0.50 RMB of dip money
    expect(run([100, 90, 100], {}, 1).purchases.map((p) => p.rmb)).toEqual([0.2, 0.2]) // exactly 1 RMB: 100 parts of 1 cent
  })
  it('E10l the start percent rounds down to a cent', () => {
    const r = run([100, 100], { startPercent: 33 }, 100.01)
    expect(r.purchases[0].rmb).toBe(33.0) // 10001 x 33 / 100 = 3300.33 cents -> 3300
  })
  it('E10l the fall series: 0 at the start and on new-high days, else the fall below the earlier high', () => {
    const f = fallFromHigh(consecutive([100, 90, 110, 99]), START)
    expect(f.map((x) => x.fall)).toEqual([0, 0.1, 0, 0.1])
    expect(f.map((x) => x.high)).toEqual([100, 100, 110, 110])
  })
})

describe('E10m errors, never a number', () => {
  const bad = (options: TierOptions) => expectCode(() => run([100, 90], options), 'invalid-input')
  it('E10m no tiers', () => bad({ tiers: [] }))
  it('E10m more than 8 tiers', () =>
    bad({ tiers: Array.from({ length: 9 }, (_, i) => ({ fall: 0.05 * (i + 1), share: i === 0 ? 12 : 11 })) }))
  it('E10m a fall of 0', () => bad({ tiers: t([[0, 50], [0.1, 50]]) }))
  it('E10m a fall of 100% or more', () => {
    bad({ tiers: t([[0.1, 50], [1, 50]]) })
    bad({ tiers: t([[0.1, 50], [1.2, 50]]) })
  })
  it('E10m falls not increasing', () => {
    bad({ tiers: t([[0.1, 50], [0.1, 50]]) })
    bad({ tiers: t([[0.2, 50], [0.1, 50]]) })
  })
  it('E10m a share that is not a whole number of 1 or more', () => {
    bad({ tiers: t([[0.05, 0], [0.1, 100]]) })
    bad({ tiers: t([[0.05, 50.5], [0.1, 49.5]]) })
    bad({ tiers: t([[0.05, -10], [0.1, 110]]) })
  })
  it('E10m shares not adding to 100', () => {
    bad({ tiers: t([[0.05, 50], [0.1, 40]]) })
    bad({ tiers: t([[0.05, 60], [0.1, 50]]) })
  })
  it('E10m start-day percent not a whole number from 0 to 100', () => {
    bad({ startPercent: -1 })
    bad({ startPercent: 101 })
    bad({ startPercent: 12.5 })
    bad({ startPercent: Number.NaN })
  })
  it('E10m other settings and amount', () => {
    bad({ afterNewHigh: 'sometimes' as never })
    bad({ high: 'forever' as never })
    bad({ high: 'rolling', rollingDays: 0 })
    expectCode(() => run([100, 90], {}, 0), 'invalid-input')
    expectCode(() => buyDipTiers(consecutive([100, 90]), '2023-05-01', AMOUNT), 'start-outside-data')
  })
})

describe('E10 invariants and average cash share', () => {
  it('E7 holdings + cash = result; purchases add up; first row = start amount (three tier plans)', () => {
    const closes = [100, 94, 96, 89, 101, 84, 79, 69, 75, 120, 90]
    for (const o of [
      {},
      { tiers: GROWING_TIERS, afterNewHigh: 'once' as const },
      { startPercent: 40, high: 'rolling' as const, rollingDays: 4 },
    ]) {
      const r = run(closes, o)
      expectInvariants(r)
      expect(r.averageCashShare).toBeGreaterThanOrEqual(0)
      expect(r.averageCashShare).toBeLessThanOrEqual(1)
    }
  })
  it('E10 average cash share: lump sum 0, never-bought 1, and every strategy has one', () => {
    const days = consecutive([100, 90, 110])
    expect(lumpSum(days, START, AMOUNT).averageCashShare).toBe(0)
    expect(dollarCostAveraging(days, START, AMOUNT, { windowMonths: 1 }).averageCashShare).toBe(0)
    expect(buyDips(days, START, AMOUNT).averageCashShare).toBeGreaterThan(0)
    expect(EQUAL_TIERS.reduce((a, x) => a + x.share, 0)).toBe(100)
  })
})

describe('E10 fix round: speed, validation, exact cents, cash share', () => {
  const naiveHigh = (levels: number[], i: number, rolling: number | null) => {
    let h = -Infinity
    for (let j = rolling === null ? 0 : Math.max(0, i - (rolling - 1)); j < i; j++) h = Math.max(h, levels[j])
    return h
  }
  const walk = (n: number, seed: number) => {
    let x = seed
    const next = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648)
    const c = [100]
    for (let i = 1; i < n; i++) c.push(Math.max(1, Math.round(c[i - 1] * (1 + (next() - 0.5) * 0.1))))
    return c // rounded: plenty of ties
  }
  it('a 20,000-day series finishes quickly in both signal loop and fall series', () => {
    const closes = walk(20_000, 7)
    const days = fromLevels(weekdays('2022-01-03', '2100-12-31').slice(0, 20_000), closes)
    const t0 = Date.now()
    buyDipTiers(days, START, AMOUNT)
    fallFromHigh(days, START)
    expect(Date.now() - t0).toBeLessThan(1000)
  })
  it('results equal the naive full rescan on random walks (since start and rolling)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const closes = walk(300, seed)
      const days = consecutive(closes.slice(0, 250))
      const c = closes.slice(0, 250)
      for (const rolling of [null, 5, 252]) {
        const series = fallFromHigh(days, START, rolling === null ? {} : { high: 'rolling', rollingDays: rolling })
        for (let i = 1; i < c.length; i++) {
          const h = naiveHigh(c, i, rolling)
          const expected = c[i] > h ? { high: c[i], fall: 0 } : { high: h, fall: (h - c[i]) / h }
          expect(series[i]).toMatchObject(expected)
        }
        const r = buyDipTiers(days, START, AMOUNT, rolling === null ? {} : { high: 'rolling', rollingDays: rolling })
        for (const sg of r.signals) {
          const i = c.findIndex((_, k) => days[k].date === sg.signalDate)
          expect(sg.high).toBe(naiveHigh(c, i, rolling))
        }
      }
    }
  })
  it('fallFromHigh checks the high settings like the strategy', () => {
    const days = consecutive([100, 90, 95])
    for (const rollingDays of [NaN, 1.5, 0, -3]) {
      expectCode(() => fallFromHigh(days, START, { high: 'rolling', rollingDays }), 'invalid-input')
      expectCode(() => buyDipTiers(days, START, AMOUNT, { high: 'rolling', rollingDays }), 'invalid-input')
    }
    expectCode(() => fallFromHigh(days, START, { high: 'weekly' as never }), 'invalid-input')
    expectCode(() => buyDipTiers(days, START, AMOUNT, { high: 'weekly' as never }), 'invalid-input')
  })
  it('array holes in tiers give invalid-input', () => {
    const days = consecutive([100, 90, 95])
    // eslint-disable-next-line no-sparse-arrays
    const holey = [{ fall: 0.05, share: 50 }, , { fall: 0.1, share: 50 }] as Tier[]
    expectCode(() => buyDipTiers(days, START, AMOUNT, { tiers: holey }), 'invalid-input')
    const lead = Array<Tier>(2)
    lead[1] = { fall: 0.1, share: 100 }
    expectCode(() => buyDipTiers(days, START, AMOUNT, { tiers: lead }), 'invalid-input')
  })
  it('start-day percent of cents is exact for large amounts', () => {
    const r = buyDipTiers(consecutive([100, 100, 100]), START, 1_000_000_000_000.01, { startPercent: 99 })
    expect(r.purchases[0].rmb).toBe(990_000_000_000)
    expect(r.cashLeft).toBeCloseTo(10_000_000_000.01, 2)
    expectCode(() => buyDipTiers(consecutive([100, 100]), START, 1e17, { startPercent: 50 }), 'invalid-input')
  })
  it('average cash share: daily ratio unrounded, one rounding at the end', () => {
    const days = consecutive([100, 50.04576043068641])
    const r = buyDipTiers(days, START, 2, { startPercent: 50 })
    expect(r.averageCashShare).toBe(0.58323167)
  })
  it('Simple and Tiers refuse the same unsafe amounts, with their own "too large" message', () => {
    const days = consecutive([100, 90, 95])
    const tooLarge = /too large/
    const run: [string, (a: number) => unknown][] = [
      ['buyDips', (a) => buyDips(days, START, a)],
      ['buyDipsWithSignals', (a) => buyDipsWithSignals(days, START, a)],
      ['buyDipTiers', (a) => buyDipTiers(days, START, a)],
      ['lumpSum', (a) => lumpSum(days, START, a)],
      ['dollarCostAveraging', (a) => dollarCostAveraging(days, START, a)],
    ]
    for (const [name, fn] of run) {
      for (const a of [1e14, 1e15, 1e17, 9.1e13]) {
        try {
          fn(a)
          throw new Error(`${name} accepted ${a}`)
        } catch (e) {
          expect(e, `${name} ${a}`).toBeInstanceOf(CalcError)
          expect((e as CalcError).code).toBe('invalid-input')
          expect((e as CalcError).message, `${name} ${a}`).toMatch(tooLarge)
          expect((e as CalcError).message).not.toMatch(/2 decimals/)
        }
      }
      // A small amount with too many decimals still gets the decimals message, and a safe large amount still works.
      expect(() => fn(100.001), name).toThrow(/at most 2 decimals/)
      expect(() => fn(5e12), name).not.toThrow()
    }
  })
  it('cash left comes from whole cents, with no float residue (both plans)', () => {
    const days = consecutive([100, 100, 100])
    // 123,456,789.07 less the start-day 33% (4,074,074,039 cents) is exactly 82,716,048.68
    expect(buyDipTiers(days, START, 123456789.07, { startPercent: 33 }).cashLeft).toBe(82716048.68)
    expect(buyDipTiers(days, START, 100000000.01, { startPercent: 33 }).cashLeft).toBe(67000000.01)
    // Nothing bought: the cash left is the whole amount, exactly.
    expect(buyDipsWithSignals(days, START, 123456789.07).cashLeft).toBe(123456789.07)
    expect(buyDips(days, START, 100000000.01).cashLeft).toBe(100000000.01)
  })
})

describe('cash after each purchase, and the Simple levels and the minimum-purchase check', () => {
  it('E10c: three purchases on one day each show their own balance (hand-worked 80,000 / 60,000 / 40,000)', () => {
    const r = run([100, 84, 90, 95])
    expect(r.purchases.map((p) => p.rmb)).toEqual([20_000, 20_000, 20_000])
    expect(r.purchases.map((p) => p.cashAfterRmb)).toEqual([80_000, 60_000, 40_000])
    // The daily ledger still has one end-of-day balance for that day.
    expect(r.ledger.find((row) => row.date === r.purchases[0].date)!.cashRmb).toBe(40_000)
  })
  it('E10a: the balance falls by each purchase, and the last one equals the cash left', () => {
    const r = run([100, 94, 96, 89, 84, 79, 69, 75])
    expect(r.purchases.map((p) => p.cashAfterRmb)).toEqual([80_000, 60_000, 40_000, 20_000, 0])
    expect(r.purchases[r.purchases.length - 1].cashAfterRmb).toBe(r.cashLeft)
  })
  it('a start-day part, whole cents, lump sum and monthly purchases', () => {
    const days = consecutive([100, 100, 100])
    expect(buyDipTiers(days, START, 100000.01, { startPercent: 33 }).purchases[0].cashAfterRmb).toBe(67000.01)
    expect(lumpSum(days, START, 5).purchases.map((p) => p.cashAfterRmb)).toEqual([0])
    const dca = dollarCostAveraging(fromLevels(['2022-01-03', '2022-02-03', '2022-03-03'], [100, 100, 100]), START, 90)
    expect(dca.purchases.map((p) => p.cashAfterRmb)).toEqual([60, 30, 0])
  })
  it('the Simple levels come from the calculation code: 1, 2, ... times the dip, none at or below zero', () => {
    expect(simpleDipLevels(0.1, 4)).toEqual([0.1, 0.2, 0.30000000000000004, 0.4])
    expect(simpleDipLevels(0.4, 4)).toEqual([0.4, 0.8])
    expect(simpleDipLevels(0.5, 3)).toEqual([0.5])
    // The old screen formula gave the same list for these (k times the dip, stopping when 1 - k * dip <= 0).
    for (const [dip, parts] of [[0.075, 6], [0.1, 10], [0.33, 5], [0.05, 100]] as [number, number][]) {
      const old: number[] = []
      for (let k = 1; k <= parts; k++) {
        if (1 - k * dip <= 0) break
        old.push(k * dip)
      }
      expect(simpleDipLevels(dip, parts)).toEqual(old)
    }
  })
  it('the engine buys at the levels it reports (Simple plan)', () => {
    const r = buyDipsWithSignals(consecutive([100, 89, 79, 69, 59]), START, 100000, { parts: 4, dip: 0.1 })
    expect(r.signals.map((x) => x.tierFall)).toEqual(simpleDipLevels(0.1, 4))
  })
  it('minimum purchase: every purchase must be at least 0.01 RMB', () => {
    expect(() => checkPurchasesFit(0.03, 3)).not.toThrow()
    expectCode(() => checkPurchasesFit(0.03, 4), 'invalid-input')
    expectCode(() => checkPurchasesFit(0.01, 100), 'invalid-input')
    expect(() => checkPurchasesFit(1, 100)).not.toThrow()
  })
})
