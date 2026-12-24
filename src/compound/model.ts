import { CalcError, compoundInterest, type CompoundResult } from '../calc/index.ts'
import { readNumber } from '../simulator/model.ts'

export interface CompoundInputs {
  start: string
  monthly: string
  ratePercent: string
  years: string
}

export const COMPOUND_DEFAULTS: CompoundInputs = { start: '10000', monthly: '1000', ratePercent: '5', years: '10' }
export const MAX_YEARS = 100

export interface CompoundOutput {
  result: CompoundResult
  start: number
  monthly: number
  yearlyRate: number
  years: number
}

/** Runs the compound interest calculation; anything wrong with the input comes back as a message, never a number. */
export function runCompound(input: CompoundInputs): { ok: true; output: CompoundOutput } | { ok: false; message: string } {
  const start = readNumber(input.start, 'the start amount')
  if ('message' in start) return { ok: false, message: start.message }
  const monthly = readNumber(input.monthly, 'the monthly addition')
  if ('message' in monthly) return { ok: false, message: monthly.message }
  const rate = readNumber(input.ratePercent, 'the yearly rate')
  if ('message' in rate) return { ok: false, message: rate.message }
  const years = readNumber(input.years, 'the number of years')
  if ('message' in years) return { ok: false, message: years.message }
  if (years.value > MAX_YEARS) return { ok: false, message: `Use ${MAX_YEARS} years or fewer.` }
  try {
    const result = compoundInterest({ start: start.value, monthlyAddition: monthly.value, yearlyRate: rate.value / 100, years: years.value })
    if (![result.finalBalance, result.paidIn, result.interest].every(Number.isFinite) || result.rows.some((r) => !Number.isFinite(r.balance))) {
      return { ok: false, message: 'The result is too large to show. Try a lower rate or fewer years.' }
    }
    return { ok: true, output: { result, start: start.value, monthly: monthly.value, yearlyRate: rate.value / 100, years: years.value } }
  } catch (e) {
    if (e instanceof CalcError) return { ok: false, message: e.message }
    throw e
  }
}

/** Growth chart data: the balance split into the money paid in (what is left of it), interest earned, and, for a negative rate, the part lost. */
export function compoundOption(output: CompoundOutput) {
  const rows = output.result.rows
  const kept = rows.map((r) => [r.month / 12, Math.min(r.paidIn, r.balance)])
  const earned = rows.map((r) => [r.month / 12, Math.max(r.interest, 0)])
  const lost = rows.map((r) => [r.month / 12, Math.max(-r.interest, 0)])
  const area = (name: string, colour: string, data: number[][]) => ({
    name,
    type: 'line' as const,
    stack: 'total',
    showSymbol: false,
    areaStyle: { opacity: 0.75, color: colour },
    lineStyle: { width: 1, color: colour },
    itemStyle: { color: colour },
    data,
  })
  const series = [area('Money paid in', '#1b5fbf', kept), area('Interest earned', '#d9730d', earned)]
  if (lost.some((p) => p[1] > 0)) series.push(area('Lost to a negative rate', '#8b9099', lost))
  return {
    animation: false,
    grid: { left: 64, right: 16, top: 48, bottom: 40 },
    legend: { top: 0 },
    tooltip: { trigger: 'axis' as const },
    xAxis: { type: 'value' as const, name: 'Years', nameLocation: 'middle' as const, nameGap: 24, min: 0, max: output.years },
    yAxis: { type: 'value' as const, name: 'RMB' },
    series,
  }
}
