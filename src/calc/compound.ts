import { CalcError } from './errors.ts'
import { round8 } from './money.ts'

export interface CompoundInput {
  /** Start amount, 0 or more. */
  start: number
  /** Added at the end of every month, 0 or more. */
  monthlyAddition: number
  /** Yearly rate as a fraction (0.12 = 12%), compounded monthly. May be negative, must be above -1. */
  yearlyRate: number
  /** Whole number of months divided by 12 (for example 2.5 = 30 months). */
  years: number
}

export interface CompoundRow {
  month: number
  paidIn: number
  balance: number
  interest: number
}

export interface CompoundResult {
  rows: CompoundRow[]
  finalBalance: number
  paidIn: number
  interest: number
}

export function compoundInterest(input: CompoundInput): CompoundResult {
  const { start, monthlyAddition, yearlyRate, years } = input
  for (const [name, v] of Object.entries(input)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new CalcError('invalid-input', `${name} must be a number.`)
    }
  }
  if (start < 0) throw new CalcError('invalid-input', 'The start amount cannot be negative.')
  if (monthlyAddition < 0) throw new CalcError('invalid-input', 'The monthly addition cannot be negative.')
  if (yearlyRate <= -1) throw new CalcError('invalid-input', 'The yearly rate must be above -100%.')
  if (years < 0) throw new CalcError('invalid-input', 'The number of years cannot be negative.')
  const months = Math.round(years * 12)
  if (Math.abs(years * 12 - months) > 1e-9) {
    throw new CalcError('invalid-input', 'The number of years must be a whole number of months.')
  }

  const r = yearlyRate / 12
  const rows: CompoundRow[] = [{ month: 0, paidIn: start, balance: start, interest: 0 }]
  let balance = start
  for (let m = 1; m <= months; m++) {
    balance = balance * (1 + r) + monthlyAddition
    const paidIn = start + monthlyAddition * m
    rows.push({ month: m, paidIn: round8(paidIn), balance: round8(balance), interest: round8(balance - paidIn) })
  }
  const last = rows[rows.length - 1]
  return { rows, finalBalance: last.balance, paidIn: last.paidIn, interest: last.interest }
}
