import { CalcError, compoundInterest, type CompoundResult, type CompoundRow } from '../calc/index.ts'
import { formatAxis } from '../format.ts'
import { readMoney, readNumber } from '../simulator/model.ts'
import { PALETTES, axisLook, tooltipLook, type Scheme } from '../ui/theme.ts'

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
  const start = readMoney(input.start, 'the start amount')
  if ('message' in start) return { ok: false, message: start.message }
  const monthly = readMoney(input.monthly, 'the monthly addition')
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

/** The yearly table: one row per full year, plus the final part of a year when the run does not end on a year (for example "Year 1 (6 months)"). */
export function yearRows(output: CompoundOutput): { label: string; row: CompoundRow }[] {
  const rows = output.result.rows
  const out: { label: string; row: CompoundRow }[] = []
  for (const r of rows) {
    if (r.month > 0 && r.month % 12 === 0) out.push({ label: String(r.month / 12), row: r })
  }
  const last = rows[rows.length - 1]
  if (last.month % 12 !== 0) {
    const part = last.month % 12
    out.push({ label: `Year ${Math.floor(last.month / 12) + 1} (${part} month${part === 1 ? '' : 's'})`, row: last })
  }
  return out
}

/**
 * Growth chart data, straight from the engine: money paid in, the balance (an ordinary line, not stacked) and the signed interest.
 * With a negative rate the interest is below zero and is called a loss.
 */
export function compoundOption(output: CompoundOutput, scheme: Scheme = 'light', selected?: Record<string, boolean>) {
  const p = PALETTES[scheme]
  const rows = output.result.rows
  const loss = rows.some((r) => r.interest < 0)
  const line = (name: string, colour: string, pattern: 'solid' | 'dashed' | 'dotted', pick: (r: CompoundRow) => number, width = 2) => ({
    name,
    type: 'line' as const,
    showSymbol: false,
    lineStyle: { width, color: colour, type: pattern },
    itemStyle: { color: colour },
    data: rows.map((r) => [r.month / 12, pick(r)]),
  })
  const series = [
    line('Money paid in', p.lines[1], 'dashed', (r) => r.paidIn),
    line('Balance', p.lines[0], 'solid', (r) => r.balance, 3),
    line(loss ? 'Interest (loss)' : 'Interest earned', p.lines[2], 'dotted', (r) => r.interest),
  ]
  return {
    animation: false,
    textStyle: { fontSize: 12, color: p.text },
    grid: { left: 64, right: 16, top: 64, bottom: 40 },
    legend: { top: 0, left: 0, itemWidth: 28, textStyle: { fontSize: 12, color: p.text }, ...(selected && Object.keys(selected).length > 0 ? { selected } : {}) },
    tooltip: { ...tooltipLook(p), trigger: 'axis' as const },
    xAxis: { type: 'value' as const, name: 'Years', nameLocation: 'middle' as const, nameGap: 24, min: 0, max: output.years, ...axisLook(p), splitLine: { show: false } },
    yAxis: { type: 'value' as const, name: 'RMB', ...axisLook(p), nameTextStyle: { align: 'left' as const, color: p.text }, axisLabel: { formatter: (v: number) => formatAxis(v), color: p.text }, splitLine: { lineStyle: { color: p.gridLine, width: 1 } } },
    series,
  }
}
