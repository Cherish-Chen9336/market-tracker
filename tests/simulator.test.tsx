import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, NOTE } from '../src/App.tsx'
import { alignMarket, buyDipTiers, simulate, type StrategyResult } from '../src/calc/index.ts'
import { formatAxis, formatPct, formatPctSigned, formatRmb, formatRmbPlain, formatRmbSigned, formatUsd } from '../src/format.ts'
import { LIMITS, LIMITS_LINE } from '../src/simulator/SimulatorScreen.tsx'
import { simChartLabel } from '../src/simulator/SimulatorChart.tsx'
import { MAX_MARKERS, simulatorOption } from '../src/simulator/chartOption.ts'
import { STRATEGIES, defaultStartDate, readMoney, readNumber, runSimulation } from '../src/simulator/model.ts'
import { doubled, flat, simSnapshot, wobble } from './fixtures/sim-snapshot.ts'
import type { Snapshot } from '../scripts/types.ts'

// The chart needs a real browser; here it is replaced by a stand-in that shows the option it was given.
vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId, height }: { option: unknown; testId: string; height: number }) => <script type="application/json" data-testid={testId} data-height={height}>{JSON.stringify(option)}</script>,
}))

afterEach(cleanup)

const open = (snapshot: Snapshot) => {
  render(<App snapshot={snapshot} />)
  fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
  // The dip plan is one field with "Edit"; the tier editor (and the Tiers / Simple choice) opens in place under it. Most tests work on its boxes.
  const edit = screen.queryByRole('button', { name: /^Edit/ }) // absent when the data has no index prices
  if (edit && edit.getAttribute('aria-expanded') !== 'true') fireEvent.click(edit)
}
const chart = () => JSON.parse(screen.getByTestId('sim-chart').textContent!) as { series: { name: string; type: string; data: [string, number][] }[] }
const chartHeight = () => Number(screen.getByTestId('sim-chart').getAttribute('data-height'))
/** The dip plan is Tiers when the simulator opens; the tests of today's Simple rule click "Simple" first. */
const simple = () => fireEvent.click(screen.getByRole('button', { name: 'Simple' }))
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const cell = (key: string, row: string) => screen.getByTestId(`${key}:${row}`).textContent

const ROWS: [string, (r: StrategyResult) => string][] = [
  ['Final value', (r) => formatRmb(r.finalValue)],
  ['Gain or loss', (r) => formatRmbSigned(r.gain)],
  ['Yearly rate', (r) => (r.yearlyRate === null ? 'n/a (no time passed)' : formatPctSigned(r.yearlyRate))],
  ['Deepest fall of the account', (r) => formatPct(r.deepestFall)],
  ['Money invested', (r) => formatRmb(r.invested)],
  ['Cash left, not invested', (r) => formatRmb(r.cashLeft)],
  ['Final value in US dollars', (r) => formatUsd(r.finalUsd)],
  ['Final value if the exchange rate had stayed at its start value', (r) => formatRmb(r.fixedRateFinal)],
  ['Effect of exchange-rate changes', (r) => formatRmbSigned(r.exchangeRateEffect)],
  ['Average share of the account held as cash', (r) => formatPct(r.averageCashShare)],
]

/** Opens the screen, then checks every number on it against the calculation code run directly on the same data. */
function expectScreenEqualsEngine(snapshot: Snapshot, start: string, mode: 'total' | 'price', plan: 'tiers' | 'simple' = 'tiers') {
  const days = alignMarket(
    snapshot.index.map((r) => ({ date: r.date, level: mode === 'total' ? r.level : r.priceLevel, priceLevel: r.priceLevel })),
    snapshot.fx,
  )
  const engine = simulate(days, start, 100000)
  // The default dip plan is Tiers (5/10/15/20/30, 20% each): that is the engine run the third line is compared with.
  if (plan === 'tiers') engine.buyDips = buyDipTiers(days, start, 100000)
  for (const s of STRATEGIES) {
    const r = engine[s.key]
    for (const [label, fmt] of ROWS) expect(cell(s.key, label), `${s.name}: ${label}`).toBe(fmt(r))
    expect(screen.getByTestId(`sentence-${s.key}`).textContent).toContain(`turned 100,000 RMB into ${formatRmbPlain(r.finalValue)}`)
    const rows = within(screen.getByTestId(`purchases-${s.key}`)).queryAllByRole('row').slice(1)
    expect(rows).toHaveLength(r.purchases.length)
    r.purchases.forEach((p, i) => {
      const cells = within(rows[i]).getAllByRole('cell').map((c) => c.textContent)
      expect(cells[0]).toBe(p.date)
      expect(cells[1]).toBe(formatRmb(p.rmb))
      expect(cells[2]).toBe(p.rate.toFixed(4))
    })
  }
  return engine
}

describe('screen numbers equal the engine for three fixed scenarios', () => {
  it('A: nothing moves, so every strategy ends with exactly the start amount (hand check: 100,000)', () => {
    open(flat())
    type('Start date', '2022-01-03')
    const engine = expectScreenEqualsEngine(flat(), '2022-01-03', 'total')
    for (const s of STRATEGIES) {
      expect(engine[s.key].finalValue).toBe(100000)
      expect(cell(s.key, 'Final value')).toBe('100,000.00 RMB')
      expect(cell(s.key, 'Gain or loss')).toBe('0.00 RMB')
    }
  })

  it('B: the price doubles (dividends reinvested: triples): lump sum 300,000 or, price only, 200,000 (hand check)', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    expectScreenEqualsEngine(doubled(), '2022-01-03', 'total')
    expect(cell('lumpSum', 'Final value')).toBe('300,000.00 RMB')
    type('Index', 'price')
    expectScreenEqualsEngine(doubled(), '2022-01-03', 'price')
    expect(cell('lumpSum', 'Final value')).toBe('200,000.00 RMB')
    expect(cell('lumpSum', 'Gain or loss')).toBe('+100,000.00 RMB')
  })

  it('C: a fall, a rise and an exchange-rate change, with dips bought', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const engine = expectScreenEqualsEngine(wobble(), '2021-01-04', 'total')
    expect(engine.buyDips.purchases.length).toBeGreaterThan(0)
    expect(engine.lumpSum.exchangeRateEffect).not.toBe(0)
    // The Simple plan is still today's rule: its numbers equal the old engine run.
    simple()
    expectScreenEqualsEngine(wobble(), '2021-01-04', 'total', 'simple')
  })
})

describe('the default example', () => {
  const long = () => simSnapshot({ from: '2010-01-04', to: '2022-12-30', price: { '2015-01-02': 150, '2020-03-02': 110, '2021-06-01': 300 }, rates: { '2016-01-04': 6.5 } })
  it('appears with no input: 100,000 RMB, ten years before the data date, all three lines starting at 100,000', () => {
    const snapshot = long()
    open(snapshot)
    expect((screen.getByLabelText('Amount (RMB)') as HTMLInputElement).value).toBe('100000')
    expect((screen.getByLabelText('Start date') as HTMLInputElement).value).toBe('2012-12-30')
    expect((screen.getByLabelText('Index') as HTMLSelectElement).selectedOptions[0].textContent).toBe('S&P 500 with dividends reinvested')
    expect(screen.getByTestId('sim-period').textContent).toContain('100,000.00 RMB from 2012-12-31 to 2022-12-30')
    const series = chart().series.filter((s) => s.type === 'line')
    expect(series).toHaveLength(3)
    expect(series.map((s) => s.data[0][1])).toEqual([100000, 100000, 100000])
    expect(series.map((s) => s.data[0][0])).toEqual(['2012-12-31', '2012-12-31', '2012-12-31'])
    expect(screen.getByTestId('sim-table')).toBeTruthy()
    expect(screen.queryByTestId('sim-message')).toBeNull()
  })
  it('keeps the start inside the data: ten years before, but never before the first day', () => {
    expect(defaultStartDate(long())).toBe('2012-12-30')
    expect(defaultStartDate(flat())).toBe('2022-01-03')
    const leap = simSnapshot({ from: '2020-01-01', to: '2024-02-29', price: {}, rates: {} })
    expect(defaultStartDate(leap)).toBe('2020-01-01')
    const leap2 = simSnapshot({ from: '2010-01-01', to: '2024-02-29', price: {}, rates: {} })
    expect(defaultStartDate(leap2)).toBe('2014-02-28')
  })
})

describe('changing an input updates the chart and the table', () => {
  it('every input does', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    simple()
    const snap = () => `${screen.getByTestId('sim-table').textContent}|${screen.getByTestId('sim-chart').textContent}|${screen.getByTestId('sim-sentences').textContent}`
    let before = snap()
    const changes: [RegExp | string, string][] = [
      ['Amount (RMB)', '50000'],
      ['Start date', '2021-02-01'],
      ['Index', 'price'],
      [/Spread the purchases over/, '12'],
      [/Dip size/, '5'],
      [/Number of parts/, '2'],
    ]
    for (const [label, value] of changes) {
      type(label, value)
      const after = snap()
      expect(after, String(label)).not.toBe(before)
      before = after
    }
    // The new amount is what the chart starts from.
    expect(chart().series.filter((s) => s.type === 'line').map((s) => s.data[0][1])).toEqual([50000, 50000, 50000])
  })
})

describe('bad input gives a clear message, never a number', () => {
  const cases: [string, RegExp | string, string, RegExp][] = [
    ['empty amount', 'Amount (RMB)', '', /Enter the amount/],
    ['letters in the amount', 'Amount (RMB)', 'abc', /must be a number/],
    ['negative amount', 'Amount (RMB)', '-500', /above zero/],
    ['zero amount', 'Amount (RMB)', '0', /above zero/],
    ['too many decimals', 'Amount (RMB)', '100.001', /cents/],
    ['no start date', 'Start date', '', /Enter a start date/],
    ['start before the data', 'Start date', '1999-01-01', /outside the data/],
    ['start after the data', 'Start date', '2030-01-01', /outside the data/],
    ['empty dip size', /Dip size/, '', /Enter the dip size/],
    ['zero dip size', /Dip size/, '0', /above 0%/],
    ['100% dip size', /Dip size/, '100', /below 100%/],
    ['no parts', /Number of parts/, '0', /whole number from 1 to 100/],
    ['half a part', /Number of parts/, '2.5', /whole number/],
    ['far too many parts', /Number of parts/, '100000', /whole number from 1 to 100/],
  ]
  for (const [name, label, value, message] of cases) {
    it(name, () => {
      open(doubled())
      type('Start date', '2022-01-03')
      if (/Dip size|Number of parts/.test(String(label))) simple()
      type(label, value)
      expect(screen.getByTestId('sim-message').textContent).toMatch(message)
      expect(screen.queryByTestId('sim-table')).toBeNull()
      expect(screen.queryByTestId('sim-chart')).toBeNull()
      expect(screen.queryByTestId('sim-results')).toBeNull()
    })
  }
  it('a 36-month window that does not fit in the data', () => {
    open(doubled())
    type('Start date', '2022-03-01')
    type(/Spread the purchases over/, '36')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/data ends before/)
    expect(screen.queryByTestId('sim-table')).toBeNull()
  })
  it('the engine message is passed on and recovery brings the numbers back', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', '')
    expect(screen.getByRole('alert').textContent).toContain('Enter the amount')
    type('Amount (RMB)', '1,000')
    expect(cell('lumpSum', 'Final value')).toBe('3,000.00 RMB')
  })
  it('runSimulation never returns numbers for a failure', () => {
    const r = runSimulation(flat(), { amount: 'x', start: '2022-01-03', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    expect(r.ok).toBe(false)
  })
})

/** The only sentences that may contain "forecast" or "predict", written out here on purpose (not imported from the screen). */
const APPROVED = ['Past results do not predict future results.', 'The past does not predict the future.', 'It is not a forecast and not investment advice.']
/** Each block with the approved sentences removed, kept only if "forecast..." or "predict..." is still in it. */
const forecastWordsLeft = (blocks: string[]) =>
  blocks.map((b) => APPROVED.reduce((t, a) => t.split(a).join(' '), b).replace(/\s+/g, ' ').trim()).filter((b) => /\bforecast\w*|\bpredict\w*/i.test(b))
/** The text each element holds directly (its own text nodes), so neighbouring elements are never glued together. */
const ownTextBlocks = (root: Element) =>
  [root, ...root.querySelectorAll('*')].map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')).filter((t) => t.trim())

describe('the forecast-word checker', () => {
  it('lets the approved sentences through and catches anything else, also in a neighbouring element', () => {
    expect(forecastWordsLeft([`Based on past data. ${APPROVED[0]}`, APPROVED[1], APPROVED[2]])).toEqual([])
    expect(forecastWordsLeft(['Settings', 'Forecasting gains'])).toEqual(['Forecasting gains'])
    expect(forecastWordsLeft([`${APPROVED[0]} Predictions follow.`])).toEqual(['Predictions follow.'])
    const root = document.createElement('div')
    root.innerHTML = '<h2>Settings</h2><p>Forecasting gains</p>'
    expect(forecastWordsLeft(ownTextBlocks(root))).toEqual(['Forecasting gains'])
  })
})

describe('what the screen says besides the numbers', () => {
  it('states the limits and the advice note next to the results, with no ranking and no forecast', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    const limits = screen.getByTestId('sim-limits').textContent!
    for (const l of LIMITS) expect(limits).toContain(l)
    for (const word of ['taxes', 'fees', 'Inflation', 'waiting to be invested earns nothing', 'reference rates', 'foreign-exchange quota', 'hypothetical', 'does not predict the future'])
      expect(limits).toContain(word)
    // The one-line version of every limit is in sight (not inside any disclosure) and comes right after the cards.
    const line = screen.getByTestId('sim-limits-line')
    expect(line.closest('details')).toBeNull()
    expect(line.textContent).toBe(LIMITS_LINE)
    expect(screen.getByTestId('sim-cards').nextElementSibling).toBe(line)
    for (const word of ['taxes', 'fees', 'inflation', 'waiting cash', 'reference exchange rates', 'foreign-exchange quota', 'hypothetical', 'one past period'])
      expect(line.textContent).toContain(word)
    expect(screen.getByTestId('sim-limits').closest('details')!.open).toBe(false)
    expect(screen.getByTestId('note').textContent).toBe(NOTE)
    // Result copy = the heading, the cards, the sentences and the chart title; the limits and notes may say "not a forecast" / "does not predict".
    fireEvent.click(screen.getByText('In words', { selector: 'summary' }))
    const resultCopy = [
      screen.getByTestId('sim-period'),
      screen.getByTestId('sim-asof'),
      screen.getByTestId('sim-cards'),
      screen.getByTestId('sim-sentences'),
      screen.getByText('Account value in RMB over time'),
    ]
      .map((e) => e.textContent)
      .join(' ')
    expect(resultCopy).toContain('lump sum turned')
    expect(resultCopy).not.toMatch(/\bbest\b|\bwinner\b|you should|will grow|\bforecast\w*\b|\bpredict\w*\b/i)
    // Everywhere else, the only places the word "forecast" or "predict" appears are the plain sentences that deny one (checked block by block).
    const main = screen.getByRole('main')
    expect(main.textContent!).not.toMatch(/\bbest\b|\bwinner\b|you should|will grow/i)
    expect(forecastWordsLeft(ownTextBlocks(main))).toEqual([])
    // The checker has teeth: an added sentence is caught.
    const extra = document.createElement('p')
    extra.textContent = `${NOTE} Forecasting gains.`
    screen.getByTestId('note').after(extra)
    expect(forecastWordsLeft(ownTextBlocks(main))).toEqual(['Based on past data. Not investment advice. Forecasting gains.'])
    expect(screen.getByTestId('sentence-lumpSum').textContent).toMatch(/^In this period \(2022-01-03 to 2022-12-30\), lump sum turned 100,000 RMB into 300,000 RMB/)
  })
  it('has markers at each purchase, attached to their own line, grouped by date', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    simple()
    const c = chart() as unknown as { series: { name: string; type: string; data: [string, number][]; markPoint: { data: { coord: [string, number]; value: number; purchases: number[]; tooltip: string }[] } }[] }
    const days = wobble()
    const sim = simulate(alignMarket(days.index, days.fx), '2021-01-04', 100000)
    expect(c.series.map((s) => s.type)).toEqual(['line', 'line', 'line'])
    for (const [i, s] of STRATEGIES.entries()) {
      const marks = c.series[i].markPoint.data
      const dates = [...new Set(sim[s.key].purchases.map((p) => p.date))]
      expect(marks.map((m) => m.coord[0])).toEqual(dates)
      expect(marks.reduce((n, m) => n + m.value, 0)).toBe(sim[s.key].purchases.length)
      const line = new Map(c.series[i].data)
      for (const m of marks) {
        expect(m.coord[1]).toBe(line.get(m.coord[0]))
        expect(m.tooltip).toContain(`${m.value} purchase`)
        for (const a of m.purchases) expect(m.tooltip).toContain(formatRmb(a))
      }
    }
  })
  it('two purchases on one date make one marker whose tooltip lists both amounts', () => {
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    const out = { ...r.output, purchases: { ...r.output.purchases, buyDips: [{ ...r.output.purchases.buyDips[0] }, { ...r.output.purchases.buyDips[0], rmb: 1234.5 }] } }
    const o = simulatorOption(out) as unknown as { series: { markPoint: { data: { value: number; tooltip: string }[] } }[] }
    expect(o.series[2].markPoint.data).toHaveLength(1)
    expect(o.series[2].markPoint.data[0].value).toBe(2)
    expect(o.series[2].markPoint.data[0].tooltip).toContain('2 purchases')
    expect(o.series[2].markPoint.data[0].tooltip).toContain('1,234.50 RMB')
  })
  it('the chart description does not promise daily values in the tables', () => {
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    expect(simChartLabel(r.output)).not.toMatch(/same numbers/)
    expect(simChartLabel(r.output)).toMatch(/not each day/)
  })
  it('the chart description names which lines have markers, by the same threshold as the chart', () => {
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    const rows = r.output.sim.dollarCostAveraging.ledger
    const dca = (n: number) => rows.slice(0, n).map((row) => ({ ...r.output.purchases.dollarCostAveraging[0], date: row.date }))
    const withDca = (n: number) => ({ ...r.output, purchases: { ...r.output.purchases, dollarCostAveraging: dca(n) } })
    expect(rows.length).toBeGreaterThan(MAX_MARKERS + 1)
    const few = simChartLabel(withDca(MAX_MARKERS))
    const many = simChartLabel(withDca(MAX_MARKERS + 1))
    expect(few).toContain(`${MAX_MARKERS} or fewer purchase dates`)
    expect(few).toContain('Dollar-cost averaging')
    expect(many).toContain(`${MAX_MARKERS} or fewer purchase dates`)
    expect(many).not.toContain('Dollar-cost averaging')
    expect(many).toContain('Purchases')
    // lump sum is one purchase on the first day: only it is named when the others have none or too many
    const lumpOnly = simChartLabel({ ...r.output, purchases: { ...r.output.purchases, dollarCostAveraging: [], buyDips: [] } })
    expect(lumpOnly).toContain('here: Lump sum.')
    expect(lumpOnly).not.toContain('Buying dips')
    expect(lumpOnly).not.toContain('Dollar-cost averaging')
    // the chart itself agrees with the text
    const marks = (o: typeof r.output) => (simulatorOption(o) as unknown as { series: { markPoint: { data: unknown[] } }[] }).series[1].markPoint.data.length
    expect(marks(withDca(MAX_MARKERS))).toBe(MAX_MARKERS)
    expect(marks(withDca(MAX_MARKERS + 1))).toBe(0)
  })
  it('says no purchase was executed when the dip signal comes on the last close (or never)', () => {
    const snap = simSnapshot({ from: '2022-01-03', to: '2022-12-30', price: { '2022-12-30': 50 }, rates: {} })
    open(snap)
    type('Start date', '2022-01-03')
    simple()
    expect(screen.getByTestId('purchases-buyDips').textContent).toContain('No purchase was executed before the data ended.')
    expect(screen.getByTestId('purchases-buyDips').textContent).not.toContain('never fell far enough')
    expect(screen.getByTestId('sentence-buyDips').textContent).toContain('0 of 4 parts bought')
    // no purchase, no markers: the chart description must not name buying dips
    const r = runSimulation(snap, { amount: '100000', start: '2022-01-03', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    expect(r.output.purchases.buyDips).toHaveLength(0)
    expect(simChartLabel(r.output)).not.toContain('Buying dips')
    expect(simChartLabel(r.output)).toContain('Lump sum')
  })
  it('shows a message when the data has no index prices', () => {
    open({ ...flat(), index: [], fx: [] })
    expect(screen.getByRole('alert').textContent).toMatch(/no index prices/)
  })
})

describe('the chart option', () => {
  it('is valid for ECharts: it renders to SVG', async () => {
    const { LineChart } = await import('echarts/charts')
    const { GridComponent, LegendComponent, MarkPointComponent, TooltipComponent } = await import('echarts/components')
    const { init, use } = await import('echarts/core')
    const { SVGRenderer } = await import('echarts/renderers')
    use([LineChart, GridComponent, LegendComponent, MarkPointComponent, TooltipComponent, SVGRenderer])
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    const chartInstance = init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 400 })
    chartInstance.setOption(simulatorOption(r.output))
    const svg = chartInstance.renderToSVGString()
    expect(svg).toContain('<path')
    expect(svg).toContain('Lump sum')
  })
})

describe('typed numbers are read strictly', () => {
  const val = (t: string) => {
    const r = readNumber(t, 'the amount')
    return 'value' in r ? r.value : r.message
  }
  it('accepts plain numbers and exact thousands grouping', () => {
    expect(val('1,000.50')).toBe(1000.5)
    expect(val('100,000')).toBe(100000)
    expect(val(' 7.5 ')).toBe(7.5)
    expect(val('1234567')).toBe(1234567)
  })
  it('refuses 7,5 / 1 2 / 1,00 with a message that shows an example', () => {
    for (const t of ['7,5', '1 2', '1,00', '12,34,567', '1,000,00']) {
      expect(val(t), t).toMatch(/use a dot for decimals, e\.g\. 7\.5/)
    }
  })
  it('on the screen, "7,5" as the amount is a message, not 75 RMB', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', '7,5')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/use a dot for decimals/)
    type('Amount (RMB)', '1 2')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/use a dot for decimals/)
    type('Amount (RMB)', '100,000')
    expect(cell('lumpSum', 'Final value')).toBe('300,000.00 RMB')
  })
  it('money has at most 2 decimals (checked on the typed text) and at most 1,000,000,000,000', () => {
    expect('message' in readMoney('0.0100000001', 'the amount')).toBe(true)
    expect('message' in readMoney('100.001', 'the amount')).toBe(true)
    expect(readMoney('100.25', 'the amount')).toEqual({ value: 100.25 })
    const big = readMoney('1000000000001', 'the amount')
    expect('message' in big && big.message).toMatch(/1,000,000,000,000/)
    expect(readMoney('1,000,000,000,000', 'the amount')).toEqual({ value: 1e12 })
  })
})

describe('tiny amounts', () => {
  it('0.01 RMB over 12 months is refused with a clear message, not shown as 0.00 RMB purchases', () => {
    const r = runSimulation(flat(), { amount: '0.01', start: '2022-01-03', mode: 'total', dcaWindow: '12', dipPercent: '10', parts: '1' })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.message).toMatch(/at least 0\.01 RMB/)
  })
  it('on the screen the message replaces the results', () => {
    open(flat())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', '0.05')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/too small/)
    expect(screen.queryByTestId('sim-results')).toBeNull()
  })
  it('lists, counts and marks only purchases that spent money', () => {
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    for (const s of STRATEGIES) for (const p of r.output.purchases[s.key]) expect(p.rmb).toBeGreaterThan(0)
  })
})

describe('sub-cent amounts and axis labels', () => {
  it('shows a tiny nonzero gain or loss as <0.01, and exact zero unsigned', () => {
    expect(formatRmbSigned(0.004)).toBe('+<0.01 RMB')
    expect(formatRmbSigned(-0.004)).toBe('-<0.01 RMB')
    expect(formatRmbSigned(0)).toBe('0.00 RMB')
    expect(formatRmbSigned(-0)).toBe('0.00 RMB')
    expect(formatRmbSigned(0.01)).toBe('+0.01 RMB')
    expect(formatPctSigned(0.00001)).toBe('+<0.01%')
    expect(formatPctSigned(-0.00001)).toBe('-<0.01%')
    expect(formatPctSigned(0)).toBe('0.00%')
    expect(formatPctSigned(0.1234)).toBe('+12.34%')
  })
  it('gives distinct ticks distinct axis labels', () => {
    expect(formatAxis(100000)).toBe('100k')
    expect(formatAxis(100020)).toBe('100.02k')
    expect(formatAxis(100500)).toBe('100.5k')
    expect(formatAxis(2500000)).toBe('2.5m')
    expect(formatAxis(0.5)).toBe('0.5')
    expect(formatAxis(0)).toBe('0')
    const ticks = [100000, 100020, 100040, 100060]
    expect(new Set(ticks.map(formatAxis)).size).toBe(ticks.length)
  })
})

describe('R3: cards, disclosures and the settings fold', () => {
  const card = (key: string, part: 'final' | 'gain' | 'rate') => screen.getByTestId(`card-${key}-${part}`).textContent
  const scenarios: [string, () => Snapshot, string, 'total' | 'price'][] = [
    ['A (flat)', flat, '2022-01-03', 'total'],
    ['B (doubled)', doubled, '2022-01-03', 'total'],
    ['C (wobble)', wobble, '2021-01-04', 'price'],
  ]
  for (const [name, make, start, mode] of scenarios) {
    it(`each card's figures equal the "Compare all figures" table and the engine: ${name}`, () => {
      open(make())
      type('Start date', start)
      type('Index', mode)
      const days = alignMarket(make().index.map((r) => ({ date: r.date, level: mode === 'total' ? r.level : r.priceLevel, priceLevel: r.priceLevel })), make().fx)
      const engine = simulate(days, start, 100000)
      engine.buyDips = buyDipTiers(days, start, 100000) // the default dip plan is Tiers
      for (const s of STRATEGIES) {
        const r = engine[s.key]
        expect(card(s.key, 'final')).toBe(cell(s.key, 'Final value'))
        expect(card(s.key, 'gain')).toBe(cell(s.key, 'Gain or loss'))
        expect(card(s.key, 'rate')).toBe(cell(s.key, 'Yearly rate'))
        expect(card(s.key, 'final')).toBe(formatRmb(r.finalValue))
        expect(card(s.key, 'gain')).toBe(formatRmbSigned(r.gain))
        expect(card(s.key, 'rate')).toBe(r.yearlyRate === null ? 'n/a (no time passed)' : formatPctSigned(r.yearlyRate))
      }
    })
  }

  it('shows three cards in the fixed order, each naming its line pattern, with no ranking words', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    const cards = screen.getByTestId('sim-cards')
    expect(cards.closest('details')).toBeNull()
    const text = [...cards.querySelectorAll('.strategy-card')].map((c) => c.textContent!)
    expect(text).toHaveLength(3)
    expect(text.map((t) => t.split('(')[0].trim())).toEqual(STRATEGIES.map((s) => s.name))
    expect(text[0]).toContain('solid line')
    expect(text[1]).toContain('dashed line')
    expect(text[2]).toContain('dotted line')
    expect(cards.textContent).not.toMatch(/\bbest\b|\bwinner\b|rank|you should|will grow/i)
  })

  it('with bad input there is no card and no chart, and the limits line stays', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', 'abc')
    expect(screen.queryByTestId('sim-cards')).toBeNull()
    expect(screen.queryByTestId('sim-chart')).toBeNull()
    expect(screen.queryByTestId('card-lumpSum-final')).toBeNull()
    expect(screen.getByTestId('sim-limits-line').closest('details')).toBeNull()
  })

  it('the full "Limits" disclosure is there, and opens, also after the amount is cleared', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', '')
    expect(screen.getByTestId('sim-message')).toBeTruthy()
    const summary = screen.getByText('Limits', { selector: 'summary' })
    const d = summary.closest('details')!
    expect(d.open).toBe(false)
    fireEvent.click(summary)
    expect(d.open).toBe(true)
    for (const l of LIMITS) expect(screen.getByTestId('sim-limits').textContent).toContain(l)
    // the same text in the result state
    type('Amount (RMB)', '100000')
    for (const l of LIMITS) expect(screen.getByTestId('sim-limits').textContent).toContain(l)
  })

  it('each card names its headline amount "Final value"', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    for (const s of STRATEGIES) {
      const dd = screen.getByTestId(`card-${s.key}-final`)
      expect(dd.tagName).toBe('DD')
      expect((dd.previousElementSibling as HTMLElement).textContent).toBe('Final value')
    }
  })

  it('the chart height follows the window when the phone is turned', () => {
    const was = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
      open(doubled())
      type('Start date', '2022-01-03')
      expect(chartHeight()).toBe(380)
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
      fireEvent(window, new Event('resize'))
      expect(chartHeight()).toBe(300)
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
      fireEvent(window, new Event('resize'))
      expect(chartHeight()).toBe(380)
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: was, configurable: true })
    }
  })

  it('markers are small, so the line patterns (solid, dashed, dotted) stay visible', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const c = chart() as unknown as { series: { lineStyle: { type: string }; markPoint: { symbolSize: number } }[] }
    expect(c.series.map((s) => s.lineStyle.type)).toEqual(['solid', 'dashed', 'dotted'])
    for (const s of c.series) expect(s.markPoint.symbolSize).toBeLessThanOrEqual(7)
    expect(c.series[1].markPoint.symbolSize).toBeLessThanOrEqual(4)
  })

  it('a line with more than 24 purchase dates has no markers, one with 24 or fewer keeps them', () => {
    const r = runSimulation(wobble(), { amount: '100000', start: '2021-01-04', mode: 'total', dcaWindow: 'whole', dipPercent: '10', parts: '4' })
    if (!r.ok) throw new Error(r.message)
    const rows = r.output.sim.dollarCostAveraging.ledger.slice(0, 40)
    const buys = (n: number) => rows.slice(0, n).map((row) => ({ ...r.output.purchases.dollarCostAveraging[0], date: row.date }))
    const marks = (n: number) =>
      (simulatorOption({ ...r.output, purchases: { ...r.output.purchases, dollarCostAveraging: buys(n) } }) as unknown as { series: { markPoint: { data: unknown[] } }[] }).series[1].markPoint.data.length
    expect(rows.length).toBeGreaterThan(25)
    expect(marks(24)).toBe(24)
    expect(marks(25)).toBe(0)
  })

  it('keeps the tables and long text behind closed disclosures, with the plan\'s names', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    for (const name of ['Compare all figures', 'In words', 'Purchases', 'Limits', 'Learn more: how it works']) {
      const d = screen.getByText(name, { selector: 'summary' }).closest('details')!
      expect(d.open, name).toBe(false)
      fireEvent.click(screen.getByText(name, { selector: 'summary' }))
      expect(d.open, name).toBe(true)
    }
    expect(screen.getByTestId('sim-table').closest('details')).toBeTruthy()
    expect(screen.getByTestId('sim-range').closest('details')).toBeTruthy()
    // the heading says the results run to the market close and is not inside a disclosure
    expect(screen.getByTestId('sim-asof').closest('details')).toBeNull()
    expect(screen.getByTestId('sim-asof').textContent).toMatch(/US market close.*not live.*dividends reinvested/)
  })

  const atWidth = (width: number, run: () => void) => {
    const was = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    try {
      run()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: was, configurable: true })
    }
  }

  it('the settings are closed below 700 pixels and open above, and every field can be reached after opening', () => {
    atWidth(390, () => {
      open(doubled())
      const panel = screen.getByRole('form', { hidden: true }).closest('details')!
      expect(panel.open).toBe(false)
      expect(panel.querySelector('summary')!.textContent).toContain('Edit settings')
      fireEvent.click(panel.querySelector('summary')!)
      expect(panel.open).toBe(true)
      for (const label of ['Amount (RMB)', 'Start date', 'Index', /Spread the purchases over/, /Tier 1 fall/, /Bought on the start day/, /After a new high/, /Highest close so far/]) {
        const field = screen.getByLabelText(label) as HTMLElement
        expect(field.tabIndex, String(label)).toBeGreaterThanOrEqual(0)
        expect(panel.contains(field)).toBe(true)
      }
      cleanup()
    })
    atWidth(1024, () => {
      open(doubled())
      expect(screen.getByRole('form').closest('details')!.open).toBe(true)
    })
  })

  it('the largest allowed amount still shows every card figure', () => {
    open(doubled())
    type('Start date', '2022-01-03')
    type('Amount (RMB)', '1000000000000')
    expect(card('lumpSum', 'final')).toBe('3,000,000,000,000.00 RMB')
  })
})
