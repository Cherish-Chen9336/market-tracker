import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, NOTE } from '../src/App.tsx'
import { compoundInterest } from '../src/calc/index.ts'
import { COMPOUND_LIMITS } from '../src/compound/CompoundScreen.tsx'
import { runCompound } from '../src/compound/model.ts'
import { formatRmb, formatRmbSigned } from '../src/format.ts'

vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId }: { option: unknown; testId: string }) => <script type="application/json" data-testid={testId}>{JSON.stringify(option)}</script>,
}))
afterEach(cleanup)

const open = () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Compound interest' }))
}
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const chart = () => JSON.parse(screen.getByTestId('compound-chart').textContent!) as { series: { name: string; data: [number, number][] }[] }

describe('compound interest screen', () => {
  it('shows the default example with no input, equal to the engine', () => {
    open()
    const engine = compoundInterest({ start: 10000, monthlyAddition: 1000, yearlyRate: 0.05, years: 10 })
    expect(screen.getByTestId('compound-final').textContent).toBe(formatRmb(engine.finalBalance))
    expect(screen.getByTestId('compound-paid').textContent).toBe('130,000.00 RMB')
    expect(screen.getByTestId('compound-interest').textContent).toBe(formatRmbSigned(engine.interest))
    expect(screen.getByTestId('note').textContent).toBe(NOTE)
  })

  it('three fixed scenarios equal the engine', () => {
    open()
    const cases: [string, string, string, string][] = [
      ['0', '100', '0', '1'],
      ['5,000', '250.50', '7.5', '2.5'],
      ['20000', '0', '-3', '4'],
    ]
    for (const [start, monthly, rate, years] of cases) {
      type('Start amount (RMB)', start)
      type('Monthly addition (RMB)', monthly)
      type(/Yearly rate/, rate)
      type('Years', years)
      const e = compoundInterest({ start: Number(start.replace(',', '')), monthlyAddition: Number(monthly), yearlyRate: Number(rate) / 100, years: Number(years) })
      expect(screen.getByTestId('compound-final').textContent).toBe(formatRmb(e.finalBalance))
      expect(screen.getByTestId('compound-paid').textContent).toBe(formatRmb(e.paidIn))
      expect(screen.getByTestId('compound-interest').textContent).toBe(formatRmbSigned(e.interest))
    }
    // hand check for the first case: 100 a month for 12 months at 0% is exactly 1,200
    type('Start amount (RMB)', '0')
    type('Monthly addition (RMB)', '100')
    type(/Yearly rate/, '0')
    type('Years', '1')
    expect(screen.getByTestId('compound-final').textContent).toBe('1,200.00 RMB')
    expect(screen.getByTestId('compound-interest').textContent).toBe('0.00 RMB')
  })

  it('splits the chart into money paid in and interest earned, and updates it when an input changes', () => {
    open()
    const before = screen.getByTestId('compound-chart').textContent
    const c = chart()
    expect(c.series.map((s) => s.name)).toEqual(['Money paid in', 'Interest earned'])
    expect(c.series[0].data[0]).toEqual([0, 10000])
    const last = c.series.map((s) => s.data[s.data.length - 1][1])
    expect(last[0] + last[1]).toBeCloseTo(compoundInterest({ start: 10000, monthlyAddition: 1000, yearlyRate: 0.05, years: 10 }).finalBalance, 6)
    type(/Yearly rate/, '8')
    expect(screen.getByTestId('compound-chart').textContent).not.toBe(before)
  })

  it('allows a negative rate and then shows the part lost instead of a negative interest area', () => {
    open()
    type(/Yearly rate/, '-4')
    const c = chart()
    expect(c.series.map((s) => s.name)).toContain('Lost to a negative rate')
    for (const s of c.series) for (const p of s.data) expect(p[1]).toBeGreaterThanOrEqual(0)
    expect(screen.getByTestId('compound-interest').textContent!.startsWith('-')).toBe(true)
  })

  const bad: [string, RegExp | string, string, RegExp][] = [
    ['empty start', 'Start amount (RMB)', '', /Enter the start amount/],
    ['negative start', 'Start amount (RMB)', '-1', /start amount cannot be negative/],
    ['letters', 'Monthly addition (RMB)', 'ten', /must be a number/],
    ['negative addition', 'Monthly addition (RMB)', '-5', /cannot be negative/],
    ['empty rate', /Yearly rate/, '', /Enter the yearly rate/],
    ['rate of -100%', /Yearly rate/, '-100', /above -100%/],
    ['empty years', 'Years', '', /Enter the number of years/],
    ['negative years', 'Years', '-2', /cannot be negative/],
    ['years not whole months', 'Years', '0.1', /whole number of months/],
    ['too many years', 'Years', '1000', /100 years or fewer/],
    ['a huge rate that overflows', /Yearly rate/, '99999999999999999999999999999999', /too large/],
  ]
  for (const [name, label, value, message] of bad) {
    it(`gives a message, not a number: ${name}`, () => {
      open()
      type(label, value)
      expect(screen.getByTestId('compound-message').textContent).toMatch(message)
      expect(screen.queryByTestId('compound-results')).toBeNull()
      expect(screen.queryByTestId('compound-final')).toBeNull()
      expect(screen.queryByTestId('compound-chart')).toBeNull()
    })
  }

  it('states how to read the result next to it, and the model never returns numbers for failures', () => {
    open()
    for (const l of COMPOUND_LIMITS) expect(screen.getByTestId('compound-limits').textContent).toContain(l)
    expect(screen.getByTestId('compound-limits').textContent).toMatch(/not a forecast/)
    expect(runCompound({ start: '1', monthly: '1', ratePercent: 'x', years: '1' }).ok).toBe(false)
  })
})
