import type { Snapshot } from '../../scripts/types.ts'
import {
  CalcError,
  alignMarket,
  daysInMonth,
  formatDate,
  parseDate,
  simulate,
  type Day,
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

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/

/** A number typed by a person: spaces and thousands commas are ignored. Returns a message instead of a number when it cannot be read. */
export function readNumber(text: string, what: string): { value: number } | { message: string } {
  const cleaned = text.replace(/[\s,]/g, '')
  if (cleaned === '') return { message: `Enter ${what}.` }
  if (!NUMBER.test(cleaned)) return { message: `${what.charAt(0).toUpperCase()}${what.slice(1)} must be a number (digits only), not "${text.trim()}".` }
  const value = Number(cleaned)
  if (!Number.isFinite(value)) return { message: `${what.charAt(0).toUpperCase()}${what.slice(1)} is too large.` }
  return { value }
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
}

/** Runs the three strategies through the calculation code. Anything wrong with the input comes back as a plain-English message, never a number. */
export function runSimulation(snapshot: Snapshot, input: SimInputs): { ok: true; output: SimOutput } | { ok: false; message: string } {
  const amount = readNumber(input.amount, 'the amount')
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
      const n = r.purchases.length
      const how = output.windowMonths === null ? 'over the whole period' : `over ${output.windowMonths} months`
      return `${lead}dollar-cost averaging (${n} monthly purchase${n === 1 ? '' : 's'} ${how}) turned ${start} into ${end}${rate}.`
    }
    case 'buyDips': {
      const n = r.purchases.length
      const cash = r.cashLeft > 0 ? `; ${formatRmbPlain(r.cashLeft)} was still waiting as cash at the end` : ''
      return `${lead}buying dips (${n} of ${output.parts} parts bought, one for each ${output.dipPercent}% fall from the highest close) turned ${start} into ${end}${rate}${cash}.`
    }
  }
}
