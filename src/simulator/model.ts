import type { Snapshot } from '../../scripts/types.ts'
import {
  CalcError,
  alignMarket,
  daysInMonth,
  formatDate,
  parseDate,
  simulate,
  type Day,
  type Purchase,
  type IsoDate,
  type Simulation,
  type StrategyResult,
} from '../calc/index.ts'
import { formatPctSigned, formatRmbPlain } from '../format.ts'

export type IndexMode = 'total' | 'price'
export type DcaWindow = 'whole' | '12' | '36'

export const INDEX_MODES: { id: IndexMode; label: string }[] = [
  { id: 'total', label: 'S&P 500 with dividends reinvested' },
  { id: 'price', label: 'S&P 500 price change only' },
]

export const DEFAULTS = { amount: '100000', dcaWindow: 'whole' as DcaWindow, dipPercent: '10', parts: '4', mode: 'total' as IndexMode }

/** What the person typed. Kept as text so an empty or half-typed box can be answered with a message. */
export interface SimInputs {
  amount: string
  start: string
  mode: IndexMode
  dcaWindow: DcaWindow
  dipPercent: string
  parts: string
}

export const STRATEGIES = [
  { key: 'lumpSum', name: 'Lump sum' },
  { key: 'dollarCostAveraging', name: 'Dollar-cost averaging' },
  { key: 'buyDips', name: 'Buying dips' },
] as const
export type StrategyKey = (typeof STRATEGIES)[number]['key']

/** The date ten years before the last data date (29 February becomes 28 February), but never before the first data date. */
export function defaultStartDate(snapshot: Snapshot): IsoDate | null {
  const first = snapshot.index[0]?.date
  const last = snapshot.index[snapshot.index.length - 1]?.date
  if (!first || !last) return null
  const { year, month, day } = parseDate(last)
  const target = formatDate(year - 10, month, Math.min(day, daysInMonth(year - 10, month)))
  return target < first ? first : target
}

/** Index closes joined with exchange rates; the holding is valued with the chosen index. */
export function buildDays(snapshot: Snapshot, mode: IndexMode): Day[] {
  const index = snapshot.index.map((r) => ({ date: r.date, level: mode === 'total' ? r.level : r.priceLevel, priceLevel: r.priceLevel }))
  return alignMarket(index, snapshot.fx)
}

const PLAIN_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/
const GROUPED_NUMBER = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/

/** The largest money amount accepted: 1,000,000,000,000 RMB, so that cents stay exactly representable. */
export const MAX_AMOUNT = 1_000_000_000_000

const cap = (what: string) => `${what.charAt(0).toUpperCase()}${what.slice(1)}`

/**
 * A number typed by a person. Accepts plain numbers (1000.5) and thousands grouping (1,000.50) where every
 * group has exactly 3 digits. Anything else with a comma or a space inside is refused: "7,5" is not 75.
 * Leading and trailing spaces are ignored. Returns a message instead of a number when it cannot be read.
 */
export function readNumber(text: string, what: string): { value: number } | { message: string } {
  const trimmed = text.trim()
  if (trimmed === '') return { message: `Enter ${what}.` }
  const plain = PLAIN_NUMBER.test(trimmed)
  const grouped = GROUPED_NUMBER.test(trimmed)
  if (!plain && !grouped) {
    if (/[,\s]/.test(trimmed)) {
      return { message: `${cap(what)} must be a number: use a dot for decimals, e.g. 7.5, and commas only for thousands in groups of 3 digits, e.g. 1,000.50. Spaces inside a number are not allowed.` }
    }
    return { message: `${cap(what)} must be a number (digits only), not "${trimmed}".` }
  }
  const value = Number(trimmed.replace(/,/g, ''))
  if (!Number.isFinite(value)) return { message: `${cap(what)} is too large.` }
  return { value }
}

/** A money amount in RMB: a number with at most 2 decimals (checked on the typed text) and at most 1,000,000,000,000. */
export function readMoney(text: string, what: string): { value: number } | { message: string } {
  const n = readNumber(text, what)
  if ('message' in n) return n
  const decimals = text.trim().split('.')[1] ?? ''
  if (decimals.length > 2) return { message: `${cap(what)} must be in whole cents (at most 2 decimals), e.g. 100.25.` }
  if (Math.abs(n.value) > MAX_AMOUNT) return { message: `${cap(what)} is too large: use at most 1,000,000,000,000 RMB.` }
  return n
}

export const MAX_PARTS = 100

export interface SimOutput {
  days: Day[]
  sim: Simulation
  amount: number
  startDay: IsoDate
  endDay: IsoDate
  windowMonths: number | null
  dipPercent: number
  parts: number
  mode: IndexMode
  /** Purchases that actually spent money (more than 0 RMB), per strategy: what the sentences, chart and tables use. */
  purchases: Record<StrategyKey, Purchase[]>
}

/** Runs the three strategies through the calculation code. Anything wrong with the input comes back as a plain-English message, never a number. */
export function runSimulation(snapshot: Snapshot, input: SimInputs): { ok: true; output: SimOutput } | { ok: false; message: string } {
  const amount = readMoney(input.amount, 'the amount')
  if ('message' in amount) return { ok: false, message: amount.message }
  if (input.start.trim() === '') return { ok: false, message: 'Enter a start date.' }
  const dip = readNumber(input.dipPercent, 'the dip size')
  if ('message' in dip) return { ok: false, message: dip.message }
  const parts = readNumber(input.parts, 'the number of parts')
  if ('message' in parts) return { ok: false, message: parts.message }
  if (!Number.isInteger(parts.value) || parts.value < 1 || parts.value > MAX_PARTS) {
    return { ok: false, message: `The number of parts must be a whole number from 1 to ${MAX_PARTS}.` }
  }
  const windowMonths = input.dcaWindow === 'whole' ? null : Number(input.dcaWindow)
  try {
    const days = buildDays(snapshot, input.mode)
    const sim = simulate(days, input.start.trim(), amount.value, { dca: { windowMonths }, dips: { parts: parts.value, dip: dip.value / 100 } })
    const tooSmall = Math.round(amount.value * 100) < Math.max(sim.dollarCostAveraging.purchases.length, parts.value)
    if (tooSmall) {
      return { ok: false, message: 'This amount is too small: it cannot be split so that every purchase is at least 0.01 RMB. Use a larger amount, fewer parts or a shorter period.' }
    }
    const executed = (r: StrategyResult) => r.purchases.filter((p) => p.rmb > 0)
    return {
      ok: true,
      output: {
        days,
        sim,
        amount: amount.value,
        startDay: sim.lumpSum.startDate,
        endDay: sim.lumpSum.endDate,
        windowMonths,
        dipPercent: dip.value,
        parts: parts.value,
        mode: input.mode,
        purchases: { lumpSum: executed(sim.lumpSum), dollarCostAveraging: executed(sim.dollarCostAveraging), buyDips: executed(sim.buyDips) },
      },
    }
  } catch (e) {
    if (e instanceof CalcError) return { ok: false, message: e.message }
    throw e
  }
}

/** One plain sentence per strategy: what happened in the stated past period. No ranking, no forecast. */
export function sentence(key: StrategyKey, r: StrategyResult, output: SimOutput): string {
  const lead = `In this period (${r.startDate} to ${r.endDate}), `
  const rate = r.yearlyRate === null ? '' : `, a yearly rate of ${formatPctSigned(r.yearlyRate)}`
  const start = formatRmbPlain(r.startAmount)
  const end = formatRmbPlain(r.finalValue)
  switch (key) {
    case 'lumpSum':
      return `${lead}lump sum turned ${start} into ${end}${rate}.`
    case 'dollarCostAveraging': {
      const n = output.purchases[key].length
      const how = output.windowMonths === null ? 'over the whole period' : `over ${output.windowMonths} months`
      return `${lead}dollar-cost averaging (${n} monthly purchase${n === 1 ? '' : 's'} ${how}) turned ${start} into ${end}${rate}.`
    }
    case 'buyDips': {
      const n = output.purchases[key].length
      const cash = r.cashLeft > 0 ? `; ${formatRmbPlain(r.cashLeft)} was still waiting as cash at the end` : ''
      return `${lead}buying dips (${n} of ${output.parts} parts bought, one for each ${output.dipPercent}% fall from the highest close) turned ${start} into ${end}${rate}${cash}.`
    }
  }
}
