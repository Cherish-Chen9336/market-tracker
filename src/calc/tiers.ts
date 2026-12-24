import { runAccount, type PlannedPurchase, type StrategyResult } from './account.ts'
import type { IsoDate } from './dates.ts'
import { CalcError } from './errors.ts'
import { resolveStart, type Day } from './market.ts'
import { splitCents } from './money.ts'
import { checkAmountCents } from './strategies.ts'

// Rules: docs/calculations.md, section 10 "Tiered dips".

/** One rung of the ladder. */
export interface Tier {
  /** Fall below the high, as a fraction: 0.15 = 15%. Above 0 and below 1. */
  fall: number
  /** Whole percent of the dip money, 1 or more. All shares add up to 100. */
  share: number
}

/** "again": every tier may buy again after a new high. "once": each tier buys at most once. */
export type AfterNewHigh = 'again' | 'once'
/** "start": the highest close since the start day. "rolling": the last 252 trading days. */
export type HighKind = 'start' | 'rolling'

export interface TierOptions {
  tiers?: Tier[]
  /** Whole percent (0-100) bought at the start day's close. Default 0. */
  startPercent?: number
  afterNewHigh?: AfterNewHigh
  high?: HighKind
  /** Length of the rolling high in trading days (default 252; the screen never changes it). Used with `high: 'rolling'`. */
  rollingDays?: number
}

export const EQUAL_TIERS: Tier[] = [
  { fall: 0.05, share: 20 },
  { fall: 0.1, share: 20 },
  { fall: 0.15, share: 20 },
  { fall: 0.2, share: 20 },
  { fall: 0.3, share: 20 },
]
export const GROWING_TIERS: Tier[] = [
  { fall: 0.05, share: 10 },
  { fall: 0.1, share: 15 },
  { fall: 0.15, share: 20 },
  { fall: 0.2, share: 25 },
  { fall: 0.3, share: 30 },
]

export const MAX_TIERS = 8
/** Length of the rolling high: today and up to 251 earlier closes. */
export const ROLLING_DAYS = 252

export type SignalOutcome = 'bought' | 'bought-part' | 'no-money' | 'data-ended'

/** One tier reaching its fall. */
export interface DipSignal {
  signalDate: IsoDate
  /** 1 = the first (shallowest) tier. */
  tier: number
  tierFall: number
  /** The earlier high the fall was measured from. */
  high: number
  close: number
  /** The actual fall that day, as a fraction. */
  fall: number
  outcome: SignalOutcome
  /** Null when nothing was bought. */
  purchaseDate: IsoDate | null
  /** RMB bought (0 when nothing was bought). */
  rmb: number
}

export interface TierResult extends StrategyResult {
  signals: DipSignal[]
}

const TOLERANCE = 1e-9

/** Check the high settings; shared by the strategy and `fallFromHigh`. Throws `invalid-input`. */
function checkHighSettings(high: unknown, rollingDays: unknown): void {
  if (typeof rollingDays !== 'number' || !Number.isInteger(rollingDays) || rollingDays < 1) {
    throw new CalcError('invalid-input', 'The rolling window must be a whole number of days, 1 or more.')
  }
  if (high !== 'start' && high !== 'rolling') {
    throw new CalcError('invalid-input', 'The high must be "since the start" or "the last 252 trading days".')
  }
}

/**
 * For each day after the start day (index i - s - 1): the earlier high (all closes from the start
 * day to yesterday, or at most the 251 closes before today, never before the start day). Since the
 * start, the maximum is carried forward day by day; a tie is not a new high, the value is the same.
 */
function earlierHighs(days: Day[], s: number, rollingDays: number | null): number[] {
  const out: number[] = []
  let running = days[s].priceLevel
  for (let i = s + 1; i < days.length; i++) {
    if (rollingDays === null) {
      out.push(running)
      running = Math.max(running, days[i].priceLevel)
    } else {
      let h = -Infinity
      for (let j = Math.max(s, i - (rollingDays - 1)); j < i; j++) h = Math.max(h, days[j].priceLevel)
      out.push(h)
    }
  }
  return out
}

/** Fall below the high on each day from the start day (0 on the start day and on new-high days). */
export function fallFromHigh(
  days: Day[],
  startDate: IsoDate,
  options: { high?: HighKind; rollingDays?: number } = {},
): { date: IsoDate; high: number; fall: number }[] {
  const high = options.high ?? 'start'
  const rollingDays = options.rollingDays ?? ROLLING_DAYS
  checkHighSettings(high, rollingDays)
  const s = resolveStart(days, startDate)
  const highs = earlierHighs(days, s, high === 'rolling' ? rollingDays : null)
  const out = [{ date: days[s].date, high: days[s].priceLevel, fall: 0 }]
  for (let i = s + 1; i < days.length; i++) {
    const close = days[i].priceLevel
    const h = highs[i - s - 1]
    out.push(close > h ? { date: days[i].date, high: close, fall: 0 } : { date: days[i].date, high: h, fall: (h - close) / h })
  }
  return out
}

interface Rung {
  fall: number
  /** Number of parts this tier takes. */
  parts: number
}

interface Core {
  cents: number
  startCents: number
  partCount: number
  rungs: Rung[]
  again: boolean
  rollingDays: number | null
}

/** The one signal loop. Parts are handed out in order; each signal buys at the next close. */
function runCore(days: Day[], s: number, core: Core): TierResult {
  const dipCents = core.cents - core.startCents
  const partCents = dipCents > 0 ? splitCents(dipCents, core.partCount) : []
  const planned: PlannedPurchase[] = []
  if (core.startCents > 0) planned.push({ dayIndex: s, cents: core.startCents })
  const signals: DipSignal[] = []
  const available = core.rungs.map(() => true)
  const partTotal = dipCents > 0 ? core.partCount : 0 // no dip money: no parts, every signal finds nothing
  let nextPart = 0
  const highs = earlierHighs(days, s, core.rollingDays)
  for (let i = s + 1; i < days.length; i++) {
    const close = days[i].priceLevel
    const high = highs[i - s - 1]
    if (close > high) {
      if (core.again) available.fill(true)
      continue
    }
    for (let t = 0; t < core.rungs.length; t++) {
      if (!available[t]) continue
      const threshold = high * (1 - core.rungs[t].fall)
      if (close > threshold * (1 + TOLERANCE)) break
      available[t] = false
      const take = Math.min(core.rungs[t].parts, partTotal - nextPart)
      let cents = 0
      for (let k = 0; k < take; k++) cents += partCents[nextPart + k]
      nextPart += take
      const last = i + 1 >= days.length
      const outcome: SignalOutcome = last
        ? 'data-ended'
        : take === 0
          ? 'no-money'
          : take < core.rungs[t].parts
            ? 'bought-part'
            : 'bought'
      const buys = !last && take > 0
      if (buys) planned.push({ dayIndex: i + 1, cents })
      signals.push({
        signalDate: days[i].date,
        tier: t + 1,
        tierFall: core.rungs[t].fall,
        high,
        close,
        fall: (high - close) / high,
        outcome,
        purchaseDate: buys ? days[i + 1].date : null,
        rmb: buys ? cents / 100 : 0,
      })
      // A signal on the last day still uses up its parts: the money stays as cash either way.
    }
  }
  return { ...runAccount(days, s, core.cents, planned), signals }
}

/** Check the tier list; throws `invalid-input` with a plain message. */
export function checkTiers(tiers: Tier[]): void {
  if (!Array.isArray(tiers) || tiers.length < 1 || tiers.length > MAX_TIERS) {
    throw new CalcError('invalid-input', `There must be 1 to ${MAX_TIERS} tiers.`)
  }
  let shares = 0
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i]
    if (!t || typeof t.fall !== 'number' || !(t.fall > 0 && t.fall < 1)) {
      throw new CalcError('invalid-input', `The fall of tier ${i + 1} must be above 0% and below 100%.`)
    }
    if (i > 0 && !(t.fall > tiers[i - 1].fall)) {
      throw new CalcError('invalid-input', `The falls must get larger from one tier to the next (problem at tier ${i + 1}).`)
    }
    if (typeof t.share !== 'number' || !Number.isInteger(t.share) || t.share < 1) {
      throw new CalcError('invalid-input', `The share of tier ${i + 1} must be a whole number of percent, 1 or more.`)
    }
    shares += t.share
  }
  if (shares !== 100) {
    throw new CalcError('invalid-input', `The shares must add up to exactly 100% (they add up to ${shares}%).`)
  }
}

/** Tiered dip plan: see docs/calculations.md, section 10. */
export function buyDipTiers(days: Day[], startDate: IsoDate, amount: number, options: TierOptions = {}): TierResult {
  const cents = checkAmountCents(amount)
  const tiers = options.tiers ?? EQUAL_TIERS
  const startPercent = options.startPercent ?? 0
  const afterNewHigh = options.afterNewHigh ?? 'again'
  const high = options.high ?? 'start'
  checkTiers(tiers)
  if (typeof startPercent !== 'number' || !Number.isInteger(startPercent) || startPercent < 0 || startPercent > 100) {
    throw new CalcError('invalid-input', 'The share bought on the start day must be a whole number from 0 to 100.')
  }
  if (afterNewHigh !== 'again' && afterNewHigh !== 'once') {
    throw new CalcError('invalid-input', 'After a new high, choose "buy again" or "buy once".')
  }
  const rollingDays = options.rollingDays ?? ROLLING_DAYS
  checkHighSettings(high, rollingDays)
  const s = resolveStart(days, startDate)
  // Exact for large amounts: split the cents into whole RMB and a remainder of 0-99 cents.
  const startCents = Math.floor(cents / 100) * startPercent + Math.floor(((cents % 100) * startPercent) / 100)
  const dipCents = cents - startCents
  if (dipCents > 0 && dipCents < 100) {
    throw new CalcError('invalid-input', 'The money kept for dips is under 1 RMB, too small to cut into 100 parts.')
  }
  return runCore(days, s, {
    cents,
    startCents,
    partCount: 100,
    rungs: tiers.map((t) => ({ fall: t.fall, parts: t.share })),
    again: afterNewHigh === 'again',
    rollingDays: high === 'rolling' ? rollingDays : null,
  })
}

/**
 * The falls at which the Simple plan buys: 1, 2, ... times the dip size, one per part, leaving out a
 * level at or below zero (it can never be reached). The one place this is worked out; the screen only shows it.
 */
export function simpleDipLevels(dip: number, parts: number): number[] {
  const out: number[] = []
  for (let k = 1; k <= parts; k++) {
    if (1 - k * dip <= 0) break
    out.push(k * dip)
  }
  return out
}

/**
 * Every purchase must be at least 0.01 RMB: the amount, in whole cents, must cover the number of
 * purchases. Throws `invalid-input` with a plain message when it does not.
 */
export function checkPurchasesFit(amount: number, purchaseCount: number): void {
  if (Math.round(amount * 100) < purchaseCount) {
    throw new CalcError(
      'invalid-input',
      'This amount is too small: it cannot be split so that every purchase is at least 0.01 RMB. Use a larger amount, fewer parts or a shorter period.',
    )
  }
}

/**
 * The Simple plan (`buyDips`) run through the same signal loop, with its own cut into `parts`
 * parts, one part per level at 1, 2, ... times the dip size. Same purchases as `buyDips`, plus the
 * signal list. Tests compare the two on many inputs.
 */
export function buyDipsWithSignals(
  days: Day[],
  startDate: IsoDate,
  amount: number,
  options: { parts?: number; dip?: number; high?: HighKind; rollingDays?: number } = {},
): TierResult {
  const cents = checkAmountCents(amount)
  const parts = options.parts ?? 4
  const dip = options.dip ?? 0.1
  if (!Number.isInteger(parts) || parts < 1) {
    throw new CalcError('invalid-input', 'The number of parts must be a whole number, 1 or more.')
  }
  if (typeof dip !== 'number' || !(dip > 0 && dip < 1)) {
    throw new CalcError('invalid-input', 'The dip size must be above 0% and below 100%.')
  }
  const high = options.high ?? 'start'
  const rollingDays = options.rollingDays ?? ROLLING_DAYS
  checkHighSettings(high, rollingDays)
  const s = resolveStart(days, startDate)
  const rungs: Rung[] = simpleDipLevels(dip, parts).map((fall) => ({ fall, parts: 1 }))
  return runCore(days, s, { cents, startCents: 0, partCount: parts, rungs, again: true, rollingDays: high === 'rolling' ? rollingDays : null })
}
