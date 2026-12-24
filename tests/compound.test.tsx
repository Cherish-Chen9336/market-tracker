import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, CALC_NOTE } from '../src/App.tsx'
import { compoundInterest } from '../src/calc/index.ts'
import { COMPOUND_CHART_LABEL, COMPOUND_LIMITS, COMPOUND_LIMITS_LINE } from '../src/compound/CompoundScreen.tsx'
import { runCompound, yearRows } from '../src/compound/model.ts'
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
    expect(screen.getByTestId('note').textContent).toBe(CALC_NOTE)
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

  it('plots the engine fields directly (paid in, balance, interest) and updates when an input changes', () => {
    open()
    const before = screen.getByTestId('compound-chart').textContent
    const c = chart()
    const engine = compoundInterest({ start: 10000, monthlyAddition: 1000, yearlyRate: 0.05, years: 10 })
    expect(c.series.map((s) => s.name)).toEqual(['Money paid in', 'Balance', 'Interest earned'])
    expect(c.series.some((s) => 'stack' in s)).toBe(false)
    engine.rows.forEach((r, i) => {
      expect(c.series[0].data[i]).toEqual([r.month / 12, r.paidIn])
      expect(c.series[1].data[i]).toEqual([r.month / 12, r.balance])
      expect(c.series[2].data[i]).toEqual([r.month / 12, r.interest])
    })
    type(/Yearly rate/, '8')
    expect(screen.getByTestId('compound-chart').textContent).not.toBe(before)
  })

  it('a negative rate: month one of 100 RMB at -12% shows paid in 100, balance 99, interest -1, and the chart agrees', () => {
    open()
    type('Start amount (RMB)', '100')
    type('Monthly addition (RMB)', '0')
    type(/Yearly rate/, '-12')
    type('Years', '1')
    const c = chart()
    expect(c.series.map((s) => s.name)).toEqual(['Money paid in', 'Balance', 'Interest (loss)'])
    expect(c.series[0].data[1][1]).toBe(100)
    expect(c.series[1].data[1][1]).toBe(99)
    expect(c.series[2].data[1][1]).toBe(-1)
    expect(Math.max(...c.series.flatMap((s) => s.data.map((p) => p[1])))).toBe(100)
    expect(screen.getByTestId('compound-interest').textContent!.startsWith('-')).toBe(true)
  })

  it('the chart description does not promise numbers the tables lack', () => {
    expect(COMPOUND_CHART_LABEL).not.toMatch(/same numbers/)
    expect(COMPOUND_CHART_LABEL).toMatch(/not every month/)
  })

  it('a six-month run has a year table with the final partial year', () => {
    open()
    type('Years', '0.5')
    const rows = [...screen.getByTestId('compound-years').querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    expect(rows).toHaveLength(1)
    const e = compoundInterest({ start: 10000, monthlyAddition: 1000, yearlyRate: 0.05, years: 0.5 })
    expect(rows[0]).toEqual(['Year 1 (6 months)', formatRmb(e.paidIn), formatRmbSigned(e.interest), formatRmb(e.finalBalance)])
    type('Years', '2.5')
    const labels = [...screen.getByTestId('compound-years').querySelectorAll('tbody tr td:first-child')].map((td) => td.textContent)
    expect(labels).toEqual(['1', '2', 'Year 3 (6 months)'])
    const r = runCompound({ start: '1', monthly: '0', ratePercent: '0', years: '1' })
    if (!r.ok) throw new Error(r.message)
    expect(yearRows(r.output).map((y) => y.label)).toEqual(['1'])
  })

  it('reads typed numbers strictly: no 7,5 -> 75, no 1 2 -> 12', () => {
    for (const bad of ['7,5', '1 2', '1,00', '1,0000', ',100']) {
      const r = runCompound({ start: bad, monthly: '0', ratePercent: '5', years: '1' })
      expect(r.ok, bad).toBe(false)
    }
    const r = runCompound({ start: '1,000.50', monthly: '0', ratePercent: '5', years: '1' })
    expect(r.ok && r.output.start).toBe(1000.5)
    const rate = runCompound({ start: '100', monthly: '0', ratePercent: '7,5', years: '1' })
    expect(!rate.ok && rate.message).toMatch(/use a dot for decimals, e\.g\. 7\.5/)
  })

  it('amounts have at most 2 decimals and at most 1,000,000,000,000 RMB; the rate may have more decimals', () => {
    expect(runCompound({ start: '0.0100000001', monthly: '0', ratePercent: '5', years: '1' }).ok).toBe(false)
    expect(runCompound({ start: '100', monthly: '0.001', ratePercent: '5', years: '1' }).ok).toBe(false)
    const big = runCompound({ start: '1000000000001', monthly: '0', ratePercent: '5', years: '1' })
    expect(!big.ok && big.message).toMatch(/1,000,000,000,000/)
    expect(runCompound({ start: '1,000,000,000,000', monthly: '0', ratePercent: '5', years: '1' }).ok).toBe(true)
    expect(runCompound({ start: '100.25', monthly: '0', ratePercent: '5.123', years: '1' }).ok).toBe(true)
  })

  it('shows the calculator advice note and no market-data date (it uses only the typed numbers)', () => {
    open()
    expect(screen.queryByTestId('data-date')).toBeNull()
    expect(screen.getByTestId('note').textContent).toBe('This is arithmetic on the numbers you entered. It is not a forecast and not investment advice.')
    expect(screen.getByRole('main').textContent).not.toMatch(/Based on past data/)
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
    // The one-line version is in sight (outside every disclosure), right after the cards.
    const line = screen.getByTestId('compound-limits-line')
    expect(line.closest('details')).toBeNull()
    expect(line.textContent).toBe(COMPOUND_LIMITS_LINE)
    expect(screen.getByTestId('compound-cards').nextElementSibling).toBe(line)
    for (const word of ['Same rate every month', 'taxes', 'fees', 'inflation', 'not a forecast']) expect(line.textContent).toContain(word)
    expect(screen.getByTestId('compound-limits').closest('details')!.open).toBe(false)
    expect(runCompound({ start: '1', monthly: '1', ratePercent: 'x', years: '1' }).ok).toBe(false)
  })
})

describe('R3: compound cards, line patterns and the settings fold', () => {
  it('shows three cards and tells the three lines apart by pattern as well as colour', () => {
    open()
    expect(screen.getByTestId('compound-cards').closest('details')).toBeNull()
    expect(screen.getByTestId('compound-cards').children).toHaveLength(3)
    const c = JSON.parse(screen.getByTestId('compound-chart').textContent!) as { series: { name: string; lineStyle: { type: string } }[] }
    expect(c.series.map((s) => s.lineStyle.type)).toEqual(['dashed', 'solid', 'dotted'])
  })

  it('shows no card and no chart for bad input, and the one-line limits stay', () => {
    open()
    type(/Yearly rate/, '')
    expect(screen.queryByTestId('compound-cards')).toBeNull()
    expect(screen.queryByTestId('compound-chart')).toBeNull()
    expect(screen.getByTestId('compound-limits-line').closest('details')).toBeNull()
  })

  it('keeps "Year by year" and "Learn more: how to read this" closed until clicked', () => {
    open()
    for (const name of ['Year by year', 'Learn more: how to read this']) {
      const d = screen.getByText(name, { selector: 'summary' }).closest('details')!
      expect(d.open, name).toBe(false)
      fireEvent.click(screen.getByText(name, { selector: 'summary' }))
      expect(d.open, name).toBe(true)
    }
  })

  it('the settings are closed below 700 pixels and open above', () => {
    const was = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    try {
      open()
      const panel = screen.getByRole('form', { hidden: true }).closest('details')!
      expect(panel.open).toBe(false)
      expect(panel.querySelector('summary')!.textContent).toContain('Edit settings')
      fireEvent.click(panel.querySelector('summary')!)
      expect(panel.open).toBe(true)
      for (const label of ['Start amount (RMB)', 'Monthly addition (RMB)', /Yearly rate/, 'Years']) expect(panel.contains(screen.getByLabelText(label))).toBe(true)
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: was, configurable: true })
    }
    cleanup()
    open()
    expect(screen.getByRole('form').closest('details')!.open).toBe(true)
  })
})
