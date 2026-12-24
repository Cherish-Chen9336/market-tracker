import type { StrategyResult } from './account.ts'
import type { IsoDate } from './dates.ts'
import { CalcError } from './errors.ts'
import type { Day } from './market.ts'
import { buyDips, dollarCostAveraging, lumpSum } from './strategies.ts'
import {
  buyDipTiers,
  checkPurchasesFit,
  buyDipsWithSignals,
  EQUAL_TIERS,
  GROWING_TIERS,
  type AfterNewHigh,
  type HighKind,
  type Tier,
} from './tiers.ts'

// Rules: docs/calculations.md, section 11 "Windows" (the plan table: "The same period with other dip plans").

/** The dip plan a screen has chosen: the Simple plan of section 6, or the Tiers plan of section 10. */
export type DipPlanSpec =
  | { kind: 'simple'; parts: number; dip: number }
  | { kind: 'tiers'; tiers: Tier[]; startPercent: number; afterNewHigh: AfterNewHigh; high: HighKind }

/** One run of a dip plan. The Simple plan uses the original `buyDips`; the Tiers plan uses `buyDipTiers`. */
export function runDipPlan(days: Day[], startDate: IsoDate, amount: number, spec: DipPlanSpec): StrategyResult {
  if (spec.kind === 'simple') return buyDips(days, startDate, amount, { parts: spec.parts, dip: spec.dip })
  return buyDipTiers(days, startDate, amount, {
    tiers: spec.tiers,
    startPercent: spec.startPercent,
    afterNewHigh: spec.afterNewHigh,
    high: spec.high,
  })
}

/** The rows of the comparison table, always in this order. */
export const PLAN_KEYS = [
  'lumpSum',
  'monthly',
  'screenPlan',
  'simple10x4',
  'equalAgain',
  'equalOnce',
  'growingAgain',
  'growingOnce',
  'equalOnceHalf',
] as const
export type PlanKey = (typeof PLAN_KEYS)[number]

export interface PlanRow {
  key: PlanKey
  /** Null when this row could not be run (the message says why). */
  result: StrategyResult | null
  message: string | null
}

/** What the comparison takes from the screen: the monthly-buying window and the dip plan; the preset rows use the screen's "high". */
export interface CompareSettings {
  windowMonths: number | null
  dip: DipPlanSpec
  high: HighKind
}

/**
 * The nine plans of the table "The same period with other dip plans", each from its own engine run on the same data, start
 * date as entered (the engines move it to a trading day themselves, so monthly buying keeps the entered day of the month, as in the
 * headline) and amount. Rows that cannot run (for example an amount too small to cut into 100 parts) carry a message, never a number.
 */
export function comparePlans(days: Day[], startDate: IsoDate, amount: number, settings: CompareSettings): PlanRow[] {
  const preset = (tiers: Tier[], afterNewHigh: AfterNewHigh, startPercent: number): DipPlanSpec => ({
    kind: 'tiers',
    tiers,
    startPercent,
    afterNewHigh,
    high: settings.high,
  })
  const runs: Record<PlanKey, () => StrategyResult> = {
    lumpSum: () => lumpSum(days, startDate, amount),
    monthly: () => {
      const r = dollarCostAveraging(days, startDate, amount, { windowMonths: settings.windowMonths })
      checkPurchasesFit(amount, r.purchases.length)
      return r
    },
    screenPlan: () => {
      if (settings.dip.kind === 'simple') checkPurchasesFit(amount, settings.dip.parts)
      return runDipPlan(days, startDate, amount, settings.dip)
    },
    // Simple 10% x 4, with the screen's "high": the same loop as `buyDips` (E10k), which has no other high. Four parts need 4 cents.
    simple10x4: () => {
      checkPurchasesFit(amount, 4)
      return buyDipsWithSignals(days, startDate, amount, { parts: 4, dip: 0.1, high: settings.high })
    },
    equalAgain: () => runDipPlan(days, startDate, amount, preset(EQUAL_TIERS, 'again', 0)),
    equalOnce: () => runDipPlan(days, startDate, amount, preset(EQUAL_TIERS, 'once', 0)),
    growingAgain: () => runDipPlan(days, startDate, amount, preset(GROWING_TIERS, 'again', 0)),
    growingOnce: () => runDipPlan(days, startDate, amount, preset(GROWING_TIERS, 'once', 0)),
    equalOnceHalf: () => runDipPlan(days, startDate, amount, preset(EQUAL_TIERS, 'once', 50)),
  }
  return PLAN_KEYS.map((key) => {
    try {
      return { key, result: runs[key](), message: null }
    } catch (e) {
      if (e instanceof CalcError) return { key, result: null, message: e.message }
      throw e
    }
  })
}
