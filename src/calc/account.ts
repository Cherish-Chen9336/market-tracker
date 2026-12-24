import { yearsBetween, type Day } from './market.ts'
import { fromCents, round8 } from './money.ts'
import type { IsoDate } from './dates.ts'

/** A purchase decided by a strategy: whole cents of RMB spent at the close of day `dayIndex`. */
export interface PlannedPurchase {
  dayIndex: number
  cents: number
}

export interface Purchase {
  date: IsoDate
  rmb: number
  rate: number
  indexLevel: number
  usd: number
  units: number
  /** The account's cash right after this purchase (whole cents), so purchases made on the same day each show their own balance. */
  cashAfterRmb: number
}

export interface LedgerRow {
  date: IsoDate
  holdingRmb: number
  cashRmb: number
  valueRmb: number
}

export interface StrategyResult {
  purchases: Purchase[]
  ledger: LedgerRow[]
  startDate: IsoDate
  endDate: IsoDate
  startAmount: number
  invested: number
  cashLeft: number
  finalValue: number
  gain: number
  /** null when the start day is the last day (no time has passed). */
  yearlyRate: number | null
  /** 0.25 = the account fell 25% from an earlier high at its worst. */
  deepestFall: number
  finalUsd: number
  /** Result had the rate stayed at its start-day value. */
  fixedRateFinal: number
  exchangeRateEffect: number
  /**
   * The average, over every trading day from the start day to the last day (both included), of
   * cash divided by account value at that day's close, after that day's purchases (0 to 1).
   */
  averageCashShare: number
}

/** Turn planned purchases into the full account history and summary. */
export function runAccount(days: Day[], startIndex: number, totalCents: number, planned: PlannedPurchase[]): StrategyResult {
  const sorted = [...planned].sort((a, b) => a.dayIndex - b.dayIndex)
  let spentCents = 0
  const purchases: Purchase[] = sorted.map((p) => {
    const day = days[p.dayIndex]
    const rmb = fromCents(p.cents)
    const usd = rmb / day.rate
    spentCents += p.cents
    return { date: day.date, rmb, rate: day.rate, indexLevel: day.level, usd, units: usd / day.level, cashAfterRmb: fromCents(totalCents - spentCents) }
  })

  const startAmount = fromCents(totalCents)
  const ledger: LedgerRow[] = []
  let boughtCents = 0
  let next = 0
  let peak = 0
  let deepestFall = 0
  let cashShareSum = 0
  for (let i = startIndex; i < days.length; i++) {
    while (next < sorted.length && sorted[next].dayIndex <= i) {
      boughtCents += sorted[next].cents
      next++
    }
    const day = days[i]
    let holding = 0
    for (let j = 0; j < next; j++) {
      const buyDay = days[sorted[j].dayIndex]
      holding += fromCents(sorted[j].cents) * (day.level / buyDay.level) * (day.rate / buyDay.rate)
    }
    const cash = fromCents(totalCents - boughtCents)
    const value = round8(holding + cash)
    ledger.push({ date: day.date, holdingRmb: round8(holding), cashRmb: round8(cash), valueRmb: value })
    const total = holding + cash
    cashShareSum += total > 0 ? cash / total : 0
    peak = Math.max(peak, value)
    deepestFall = Math.max(deepestFall, (peak - value) / peak)
  }

  const last = days[days.length - 1]
  const finalRow = ledger[ledger.length - 1]
  const years = yearsBetween(days[startIndex].date, last.date)
  const finalValue = finalRow.valueRmb
  let fixed = fromCents(totalCents - boughtCents)
  for (const p of sorted) fixed += fromCents(p.cents) * (last.level / days[p.dayIndex].level)
  const invested = fromCents(boughtCents)

  return {
    purchases,
    ledger,
    startDate: days[startIndex].date,
    endDate: last.date,
    startAmount,
    invested: round8(invested),
    // From whole cents, so no arithmetic dust is left behind (total cents minus bought cents).
    cashLeft: fromCents(totalCents - boughtCents),
    finalValue,
    gain: round8(finalValue - startAmount),
    yearlyRate: years > 0 ? round8(Math.pow(finalValue / startAmount, 1 / years) - 1) : null,
    deepestFall: round8(deepestFall),
    finalUsd: round8(finalValue / last.rate),
    fixedRateFinal: round8(fixed),
    exchangeRateEffect: round8(finalValue - fixed),
    averageCashShare: round8(cashShareSum / ledger.length),
  }
}
