import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App, NOTE } from '../src/App.tsx'
import { alignMarket, buyDipTiers, buyDips, comparePlans, dollarCostAveraging, EQUAL_TIERS, GROWING_TIERS, lumpSum, simulateWindows, summariseWindows, windowSpans } from '../src/calc/index.ts'
import { formatPct, formatPctSigned, formatRmb } from '../src/format.ts'
import { DEFAULTS, otherPlans, planLabel, runSimulation, windowCaption, windowCountSentence, windowsView, type SimInputs } from '../src/simulator/model.ts'
import { windowsLabel, windowsOption } from '../src/simulator/windowsChartOption.ts'
import { flat, simSnapshot } from './fixtures/sim-snapshot.ts'

vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId, height, label }: { option: unknown; testId: string; height: number; label: string }) => (
    <script type="application/json" data-testid={testId} data-height={height} data-label={label}>
      {JSON.stringify(option)}
    </script>
  ),
}))

afterEach(cleanup)

/** Eight years of invented data with several falls and rebounds, so 5-year windows exist (a first month that starts mid-month). */
const long = () =>
  simSnapshot({
    from: '2016-12-09',
    to: '2024-12-31',
    price: { '2017-06-01': 120, '2018-02-01': 90, '2018-09-03': 130, '2019-03-01': 100, '2019-12-02': 140, '2020-03-02': 80, '2020-09-01': 150, '2021-06-01': 120, '2022-03-01': 160, '2022-10-03': 100, '2023-08-01': 150, '2024-04-01': 130 },
    rates: { '2018-01-02': 6.5, '2020-06-01': 7.1, '2022-09-01': 7.2 },
  })

const open = (snapshot: Snapshot) => {
  render(<App snapshot={snapshot} />)
  fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
  // The dip plan is one field with "Edit"; the tier editor (and the Tiers / Simple choice) opens in place under it. Most tests work on its boxes.
  const edit = screen.queryByRole('button', { name: /^Edit/ }) // absent when the data has no index prices
  if (edit && edit.getAttribute('aria-expanded') !== 'true') fireEvent.click(edit)
}
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const summary = (name: string) => screen.getByText(name, { selector: 'summary' })
const openSection = async (name: string, testId: string) => {
  fireEvent.click(summary(name))
  return screen.findByTestId(testId)
}
const daysOf = (snap: Snapshot) => alignMarket(snap.index.map((r) => ({ date: r.date, level: r.level, priceLevel: r.priceLevel })), snap.fx)
const START = '2017-01-02'
const input = (over: Partial<SimInputs> = {}): SimInputs => ({ ...DEFAULTS, start: START, ...over })

describe('"The same period with other dip plans"', () => {
  it('is closed at first and makes nothing until opened', () => {
    open(long())
    type('Start date', START)
    const d = summary('The same period with other dip plans').closest('details')!
    expect(d.open).toBe(false)
    expect(screen.queryByTestId('plans-table')).toBeNull()
  })

  it('shows nine rows in the fixed order, each equal to a separate engine run, with the screen\'s own plan equal to the headline', async () => {
    const snap = long()
    open(snap)
    type('Start date', START)
    await openSection('The same period with other dip plans', 'plans-table')
    const rows = [...screen.getByTestId('plans-table').querySelectorAll('tbody tr')]
    expect(rows.map((r) => r.querySelector('th')!.textContent)).toEqual([
      'Lump sum',
      'Monthly buying (the whole period)',
      'Buying dips as set here (Tiers plan)',
      'Simple: 10% × 4 parts (high so far, since the start)',
      'Equal tiers, buy again',
      'Equal tiers, buy once',
      'Growing tiers, buy again',
      'Growing tiers, buy once',
      'Equal tiers, buy once, 50% on the start day',
    ])
    const days = daysOf(snap)
    const A = 100_000
    const expected = [
      lumpSum(days, START, A),
      dollarCostAveraging(days, START, A, { windowMonths: null }),
      buyDipTiers(days, START, A, { tiers: EQUAL_TIERS }),
      buyDips(days, START, A, { parts: 4, dip: 0.1 }),
      buyDipTiers(days, START, A, { tiers: EQUAL_TIERS, afterNewHigh: 'again' }),
      buyDipTiers(days, START, A, { tiers: EQUAL_TIERS, afterNewHigh: 'once' }),
      buyDipTiers(days, START, A, { tiers: GROWING_TIERS, afterNewHigh: 'again' }),
      buyDipTiers(days, START, A, { tiers: GROWING_TIERS, afterNewHigh: 'once' }),
      buyDipTiers(days, START, A, { tiers: EQUAL_TIERS, afterNewHigh: 'once', startPercent: 50 }),
    ]
    rows.forEach((row, i) => {
      const r = expected[i]
      const cells = [...row.querySelectorAll('td')].map((c) => c.textContent)
      expect(cells, rows[i].querySelector('th')!.textContent!).toEqual([
        formatRmb(r.finalValue),
        r.yearlyRate === null ? 'n/a' : formatPctSigned(r.yearlyRate),
        formatPct(r.deepestFall),
        formatPct(r.averageCashShare),
        formatRmb(r.cashLeft),
        String(r.purchases.filter((p) => p.rmb > 0).length),
      ])
    })
    // The row for the screen's own plan is the buying-dips card's figure.
    expect(screen.getByTestId('plan-screenPlan').querySelectorAll('td')[0].textContent).toBe(screen.getByTestId('card-buyDips-final').textContent)
    expect(screen.getByTestId('plans-table').querySelector('caption')!.textContent).toBe('What each plan did in this one past period. Results depend on the period shown.')
  })

  it('follows the screen: another monthly window, the Simple plan and the amount', async () => {
    const snap = long()
    open(snap)
    type('Start date', START)
    type('Spread the purchases over', '12')
    fireEvent.click(screen.getByRole('button', { name: 'Simple' }))
    type('Amount (RMB)', '54,321.09')
    await openSection('The same period with other dip plans', 'plans-table')
    const days = daysOf(snap)
    expect(screen.getByTestId('plan-monthly').querySelector('th')!.textContent).toBe('Monthly buying (12 months)')
    expect(screen.getByTestId('plan-screenPlan').querySelector('th')!.textContent).toBe('Buying dips as set here (Simple plan)')
    expect(screen.getByTestId('plan-monthly').querySelectorAll('td')[0].textContent).toBe(formatRmb(dollarCostAveraging(days, START, 54321.09, { windowMonths: 12 }).finalValue))
    expect(screen.getByTestId('plan-screenPlan').querySelectorAll('td')[0].textContent).toBe(formatRmb(buyDips(days, START, 54321.09, { parts: 4, dip: 0.1 }).finalValue))
    // Still open after typing: the table follows the next change.
    type('Amount (RMB)', '200000')
    expect(screen.getByTestId('plan-lumpSum').querySelectorAll('td')[0].textContent).toBe(formatRmb(lumpSum(days, START, 200000).finalValue))
  })

  it('a row that cannot run says so and shows no number; the other rows still show', async () => {
    open(long())
    type('Start date', START)
    type('Amount (RMB)', '1.5')
    // 1.50 RMB: a lump sum is fine, the 50% row leaves 0.75 RMB of dip money, too small for 100 parts.
    await openSection('The same period with other dip plans', 'plans-table')
    const half = screen.getByTestId('plan-equalOnceHalf')
    expect(half.textContent).toMatch(/Not run: .*under 1 RMB/)
    expect(half.querySelectorAll('td')).toHaveLength(1)
    expect(screen.getByTestId('plan-lumpSum').querySelectorAll('td')).toHaveLength(6)
  })
})

describe('"Other start dates"', () => {
  it('is closed at first and makes nothing until opened', () => {
    open(long())
    type('Start date', START)
    expect(summary('Other start dates').closest('details')!.open).toBe(false)
    expect(screen.queryByTestId('windows-block')).toBeNull()
    expect(screen.queryByTestId('windows-chart')).toBeNull()
  })

  it('shows the engine\'s summary, one count sentence with the word "overlapping", the caption and a table of every window', async () => {
    const snap = long()
    open(snap)
    type('Start date', START)
    await openSection('Other start dates', 'windows-block')
    const days = daysOf(snap)
    const rows = simulateWindows(days, 5, 100_000, { dca: { windowMonths: null }, dip: { kind: 'tiers', tiers: EQUAL_TIERS, startPercent: 0, afterNewHigh: 'again', high: 'start' } })
    const s = summariseWindows(rows)
    expect(rows.length).toBe(windowSpans(days, 5).length)
    expect(rows.length).toBeGreaterThan(30)
    const cells = (id: string) => [...screen.getByTestId(id).querySelectorAll('td')].map((c) => c.textContent)
    expect(cells('windows-lumpSum')).toEqual([formatRmb(s.lumpSum.lowest), formatRmb(s.lumpSum.median), formatRmb(s.lumpSum.highest), '—'])
    expect(cells('windows-dollarCostAveraging')).toEqual([formatRmb(s.dollarCostAveraging.lowest), formatRmb(s.dollarCostAveraging.median), formatRmb(s.dollarCostAveraging.highest), `${s.dollarCostAveragingBelowLumpSum} of ${s.count}`])
    expect(cells('windows-buyDips')).toEqual([formatRmb(s.buyDips.lowest), formatRmb(s.buyDips.median), formatRmb(s.buyDips.highest), `${s.buyDipsBelowLumpSum} of ${s.count}`])
    expect(screen.getByTestId('windows-count').textContent).toBe(`Of these ${s.count} overlapping five-year windows, buying dips ended above lump sum in ${s.buyDipsAboveLumpSum}.`)
    expect(screen.getByTestId('windows-caption').textContent).toBe(`These ${s.count} windows overlap heavily. The data on this page (2016-12-09 to 2024-12-31) contains only 1 separate five-year period.`)
    // The table has one row per window, first start from the data's first row.
    const body = [...screen.getByTestId('windows-table').querySelectorAll('tbody tr')]
    expect(body).toHaveLength(s.count)
    expect(body[0].textContent).toContain('2016-12-09')
    expect(body[0].textContent).toContain(formatRmb(rows[0].lumpSum.finalValue))
    // The chart gets one point per window per strategy.
    const chart = JSON.parse(screen.getByTestId('windows-chart').textContent!)
    expect(chart.series).toHaveLength(3)
    for (const line of chart.series) expect(line.data).toHaveLength(s.count)
    expect(screen.getByTestId('windows-chart').getAttribute('data-label')).toMatch(/Every window's start, end and final values are in the table/)
  })

  it('has exactly one sentence with "overlapping", no ranking or forecast words, and the cut-off and limits wording', async () => {
    open(long())
    type('Start date', START)
    await openSection('Other start dates', 'windows-block')
    await openSection('The same period with other dip plans', 'plans-table')
    const text = (id: string) => screen.getByTestId(id).textContent!
    // The advice note ("Past results do not predict future results") is required inside both blocks; the wording check is on the rest.
    const both = `${text('windows-block')} ${text('plans-block')}`.split(NOTE).join('')
    expect(both.match(/overlapping/gi)).toHaveLength(1)
    expect(both).not.toMatch(/\bbest\b|\bwinner\b|\brank\w*|\brecommend\w*|\bshould\b|\bwill\b|\bforecast\w*|\bpredict\w*|\bbetter\b|\bworse\b/i)
    expect(text('windows-block')).toMatch(/cut off at its last day/)
    expect(text('windows-block')).toMatch(/never looks before it, whichever high is chosen/)
    expect(text('windows-block')).toMatch(/no taxes, fees or inflation/)
    expect(text('windows-block')).toMatch(/tested only on the period of data in this page/)
    expect(text('windows-count')).not.toMatch(/\b(ended|was|were) (better|worse|best)\b/)
  })

  it('follows a change of setting while open, and a bad entry hides it with the usual message', async () => {
    const snap = long()
    open(snap)
    type('Start date', START)
    await openSection('Other start dates', 'windows-block')
    const before = screen.getByTestId('windows-lumpSum').textContent
    type('Amount (RMB)', '200000')
    expect(screen.getByTestId('windows-lumpSum').textContent).not.toBe(before)
    const days = daysOf(snap)
    const rows = simulateWindows(days, 5, 200_000, { dca: { windowMonths: null }, dip: { kind: 'tiers', tiers: EQUAL_TIERS, startPercent: 0, afterNewHigh: 'again', high: 'start' } })
    expect(screen.getByTestId('windows-lumpSum').textContent).toContain(formatRmb(summariseWindows(rows).lumpSum.median))
    type('Amount (RMB)', 'abc')
    expect(screen.queryByTestId('windows-block')).toBeNull()
    expect(screen.getByTestId('sim-message').textContent).toMatch(/amount/i)
  })

  it('uses the screen\'s dip plan and high: the rolling 252-day high changes the windows', async () => {
    const snap = long()
    open(snap)
    type('Start date', START)
    type('Highest close so far', 'rolling')
    await openSection('Other start dates', 'windows-block')
    const days = daysOf(snap)
    const dip = { kind: 'tiers' as const, tiers: EQUAL_TIERS, startPercent: 0, afterNewHigh: 'again' as const, high: 'rolling' as const }
    const s = summariseWindows(simulateWindows(days, 5, 100_000, { dca: { windowMonths: null }, dip }))
    expect(screen.getByTestId('windows-buyDips').textContent).toContain(formatRmb(s.buyDips.median))
  })

  it('says so in plain words when no 5-year window fits, with no chart', async () => {
    open(flat())
    await openSection('Other start dates', 'windows-message')
    expect(screen.getByTestId('windows-message').textContent).toMatch(/shorter than 5 years/)
    expect(screen.queryByTestId('windows-chart')).toBeNull()
    expect(screen.queryByTestId('windows-table')).toBeNull()
  })
})

describe('the model behind the two sections', () => {
  it('windowsView, the sentence and the caption come straight from the engine', () => {
    const snap = long()
    const r = runSimulation(snap, input())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const v = windowsView(r.output)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.view.rows.length).toBe(v.view.summary.count)
    expect(windowCountSentence(v.view)).toBe(`Of these ${v.view.summary.count} overlapping five-year windows, buying dips ended above lump sum in ${v.view.summary.buyDipsAboveLumpSum}.`)
    expect(windowCaption(v.view)).toMatch(/windows overlap heavily\. The data on this page \(2016-12-09 to 2024-12-31\) contains only 1 separate five-year period\.$/)
    expect(windowsLabel(v.view)).not.toMatch(/overlapping/)
    expect(windowsOption(v.view).series.map((x) => x.name)).toEqual(['Lump sum', 'Dollar-cost averaging', 'Buying dips'])
  })

  it('a one-period caption uses the singular', () => {
    const base = { years: 5, rows: [], summary: { count: 3 }, first: '2020-01-01', last: '2026-01-01' } as never
    expect(windowCaption({ ...(base as object), separate: 1 } as never)).toMatch(/only 1 separate five-year period\.$/)
    expect(windowCaption({ ...(base as object), separate: 2 } as never)).toMatch(/only 2 separate five-year periods\.$/)
  })

  it('the plan table of the model equals comparePlans on the same output', () => {
    const r = runSimulation(long(), input({ dcaWindow: '36' }))
    if (!r.ok) throw new Error(r.message)
    const o = r.output
    const rows = comparePlans(o.days, o.startDay, o.amount, { windowMonths: 36, dip: o.dipSpec, high: 'start' })
    expect(rows[2].result!.finalValue).toBe(o.sim.buyDips.finalValue)
    expect(rows[1].result!.finalValue).toBe(o.sim.dollarCostAveraging.finalValue)
    expect(rows[0].result!.finalValue).toBe(o.sim.lumpSum.finalValue)
  })
})

describe('step 6.3 fix round (screen)', () => {
  it('a weekend start: the plans table monthly row buys on the same days and ends at the headline value', () => {
    const snap = long()
    const r = runSimulation(snap, input({ start: '2017-04-01' })) // a Saturday
    if (!r.ok) throw new Error(r.message)
    expect(r.output.startDay).toBe('2017-04-03')
    expect(r.output.enteredStart).toBe('2017-04-01')
    const row = otherPlans(r.output).find((p) => p.key === 'monthly')!.row.result!
    expect(row.finalValue).toBe(r.output.sim.dollarCostAveraging.finalValue)
    expect(row.purchases.map((p) => p.date)).toEqual(r.output.sim.dollarCostAveraging.purchases.map((p) => p.date))
    expect(row.purchases[1].date).toBe('2017-05-01')
    const own = otherPlans(r.output).find((p) => p.key === 'screenPlan')!.row.result!
    expect(own.finalValue).toBe(r.output.sim.buyDips.finalValue)
  })

  it('one cent per purchase: the headline is valid, the windows show the message instead of numbers, the plans table keeps its other rows', async () => {
    const snap = long()
    open(snap)
    fireEvent.click(screen.getByRole('button', { name: 'Simple' }))
    type('Start date', '2024-12-30')
    type('Amount (RMB)', '0.01')
    type('Number of parts', '1')
    expect(screen.getByTestId('card-lumpSum-final').textContent).toBe(formatRmb(0.01))
    await openSection('Other start dates', 'windows-message')
    expect(screen.getByTestId('windows-message').textContent).toMatch(/at least 0\.01 RMB/)
    expect(screen.queryByTestId('windows-chart')).toBeNull()
    expect(screen.queryByTestId('windows-summary')).toBeNull()
    await openSection('The same period with other dip plans', 'plans-table')
    expect(screen.getByTestId('plan-simple10x4').textContent).toMatch(/Not run: .*at least 0\.01 RMB/)
    expect(screen.getByTestId('plan-simple10x4').querySelectorAll('td')).toHaveLength(1)
    expect(screen.getByTestId('plan-lumpSum').querySelectorAll('td')).toHaveLength(6)
  })

  it('wording: the intro names the first trading day in the data; the plans note and the scroll boxes; the Simple row names its high', async () => {
    open(long())
    type('Start date', START)
    await openSection('The same period with other dip plans', 'plans-table')
    const hint = screen.getByTestId('plans-block').querySelector('p.hint')!.textContent!
    expect(hint).toContain('The preset dip plans start with 0% invested, except the final preset, which starts with 50%.')
    expect(hint).not.toMatch(/buy nothing on the start day/)
    expect(hint).toMatch(/no taxes, fees or inflation/)
    const boxes = [...screen.getByTestId('plans-block').querySelectorAll('.table-box')]
    expect(boxes.map((b) => [b.getAttribute('role'), b.getAttribute('tabindex'), b.getAttribute('aria-label')])).toEqual([['region', '0', 'Plans table']])
    await openSection('Other start dates', 'windows-block')
    const intro = screen.getByTestId('windows-intro').textContent!
    expect(intro).toMatch(/first trading day in the data of each calendar month/)
    expect(intro).toContain('(the first is 2016-12-09)')
    const sum = screen.getByTestId('windows-summary').closest('.table-box')!
    expect([sum.getAttribute('role'), sum.getAttribute('tabindex'), sum.getAttribute('aria-label')]).toEqual(['region', '0', 'Summary table'])
    const r = runSimulation(long(), input())
    if (!r.ok) throw new Error(r.message)
    expect(planLabel('simple10x4', r.output)).toBe('Simple: 10% × 4 parts (high so far, since the start)')
    const rolling = runSimulation(long(), input({ high: 'rolling' }))
    if (!rolling.ok) throw new Error(rolling.message)
    expect(planLabel('simple10x4', rolling.output)).toBe('Simple: 10% × 4 parts (high so far, last 252 trading days)')
  })

  it('exactly one window: singular wording, no "overlapping", no overlap claim, and a visible marker on the one point', async () => {
    const one = simSnapshot({ from: '2020-01-02', to: '2025-01-15', price: { '2021-06-01': 120, '2022-03-01': 90, '2023-06-01': 130 }, rates: {} })
    open(one)
    type('Start date', '2020-01-02')
    await openSection('Other start dates', 'windows-block')
    const text = screen.getByTestId('windows-block').textContent!
    expect(windowSpans(daysOf(one), 5)).toHaveLength(1)
    expect(text).toMatch(/In this 1 five-year window, buying dips ended (above|not above) lump sum\./)
    expect(text).toContain('Only 1 five-year window fits the data on this page (2020-01-02 to 2025-01-15)')
    expect(text).toContain('1 window here')
    expect(text).toContain('Final value in RMB over 1 window of 5 years')
    expect(text).not.toMatch(/overlap/i)
    expect(text).not.toMatch(/1 windows|these 1 /i)
    const chart = JSON.parse(screen.getByTestId('windows-chart').textContent!)
    expect(chart.series.every((x: { showSymbol: boolean; symbolSize: number }) => x.showSymbol === true && x.symbolSize >= 6)).toBe(true)
    expect(screen.getByTestId('windows-chart').getAttribute('data-label')).toMatch(/for the 1 five-year window, against the window's start date, 2020-01-02\./)
    // Several windows keep the line chart without markers.
    const many = windowsOption({ rows: [1, 2].map((i) => ({ span: { startDate: `2020-0${i}-01` }, lumpSum: { finalValue: 1 }, dollarCostAveraging: { finalValue: 1 }, buyDips: { finalValue: 1 } })) } as never)
    expect(many.series.every((x) => x.showSymbol === false)).toBe(true)
  })
})
