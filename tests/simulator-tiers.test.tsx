import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { alignMarket, buyDipTiers, buyDipsWithSignals, fallFromHigh, simpleDipLevels, simulate, type AfterNewHigh, type HighKind, type Tier } from '../src/calc/index.ts'
import { formatPct, formatRmb, formatRmbPlain } from '../src/format.ts'
import { LIMITS } from '../src/simulator/SimulatorScreen.tsx'
import { cashLabel, fallsLabel, fallsOption, signalDays, tierKey, visibleLabels } from '../src/simulator/tierChartOption.ts'
import { DEFAULTS, OUTCOME_TEXT, planLine, runSimulation, tierRows, type SimInputs } from '../src/simulator/model.ts'
import { flat, simSnapshot, wobble } from './fixtures/sim-snapshot.ts'

vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId, height, label }: { option: unknown; testId: string; height: number; label: string }) => (
    <script type="application/json" data-testid={testId} data-height={height} data-label={label}>
      {JSON.stringify(option)}
    </script>
  ),
}))

afterEach(cleanup)

const open = (snapshot: Snapshot) => {
  render(<App snapshot={snapshot} />)
  fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
  // The dip plan is one field with "Edit"; the tier editor (and the Tiers / Simple choice) opens in place under it. Most tests work on its boxes.
  const edit = screen.queryByRole('button', { name: /^Edit/ }) // absent when the data has no index prices
  if (edit && edit.getAttribute('aria-expanded') !== 'true') fireEvent.click(edit)
}
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const cell = (row: string) => screen.getByTestId(`buyDips:${row}`).textContent
/** One chart is shown at a time (M6): pick the chart a test wants before reading it. */
const CHART_BUTTON: Record<string, string> = { 'sim-chart': 'Account value', 'falls-chart': 'Falls and tiers', 'cash-chart': 'Cash waiting' }
const showChart = (name: string) => {
  const b = screen.getByRole('button', { name })
  if (b.getAttribute('aria-pressed') !== 'true') fireEvent.click(b)
}
const json = (id: string) => {
  showChart(CHART_BUTTON[id])
  return JSON.parse(screen.getByTestId(id).textContent!)
}
const daysOf = (snap: Snapshot, mode: 'total' | 'price' = 'total') =>
  alignMarket(snap.index.map((r) => ({ date: r.date, level: mode === 'total' ? r.level : r.priceLevel, priceLevel: r.priceLevel })), snap.fx)

/** A snapshot with several falls and rebounds, long enough to pass 252 trading days, invented. */
const rolling = () =>
  simSnapshot({
    from: '2018-01-01',
    to: '2020-12-31',
    price: { '2018-03-01': 120, '2018-05-01': 100, '2018-07-02': 80, '2018-09-03': 95, '2019-01-01': 110, '2019-04-01': 90, '2019-06-03': 70, '2020-01-01': 105, '2020-06-01': 85 },
    rates: { '2019-03-01': 6.8 },
  })

const SCENARIOS: {
  name: string
  snap: () => Snapshot
  start: string
  tiers: Tier[]
  startPercent: number
  after: AfterNewHigh
  high: HighKind
  mode?: 'total' | 'price'
  amount?: string
}[] = [
  { name: 'growing, 30% on the start day, buy once', snap: wobble, start: '2021-01-04', tiers: [{ fall: 0.05, share: 10 }, { fall: 0.1, share: 15 }, { fall: 0.15, share: 20 }, { fall: 0.2, share: 25 }, { fall: 0.3, share: 30 }], startPercent: 30, after: 'once', high: 'start' },
  { name: 'two tiers 7.5% and 20%, 60/40, buy again, price-only index', snap: wobble, start: '2021-01-04', tiers: [{ fall: 0.075, share: 60 }, { fall: 0.2, share: 40 }], startPercent: 0, after: 'again', high: 'start', mode: 'price', amount: '54321.09' },
  { name: 'last 252 trading days, 8 tiers, 10% on the start day', snap: rolling, start: '2018-01-01', tiers: [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ fall: k * 0.04, share: k === 8 ? 65 : 5 })), startPercent: 10, after: 'again', high: 'rolling' },
]

describe('every Tiers setting reaches the engine, and the screen shows what the engine returns', () => {
  for (const sc of SCENARIOS) {
    it(sc.name, () => {
      open(sc.snap())
      type('Start date', sc.start)
      if (sc.mode) type('Index', sc.mode)
      if (sc.amount) type('Amount (RMB)', sc.amount)
      // Set the tier list: remove all, then add and type each row.
      while (screen.queryAllByTestId('tier-row').length > 0) click('Remove tier 1')
      sc.tiers.forEach((t, i) => {
        click('Add a tier')
        type(`Tier ${i + 1} fall (%)`, String(Number((t.fall * 100).toFixed(6))))
        type(`Tier ${i + 1} share (%)`, String(t.share))
      })
      type(/Bought on the start day/, String(sc.startPercent))
      type(/After a new high/, sc.after)
      type(/^Highest close so far/, sc.high)
      expect(screen.queryByTestId('sim-message')).toBeNull()

      const amount = Number((sc.amount ?? '100000').replace(/,/g, ''))
      const days = daysOf(sc.snap(), sc.mode ?? 'total')
      const engine = buyDipTiers(days, sc.start, amount, { tiers: sc.tiers, startPercent: sc.startPercent, afterNewHigh: sc.after, high: sc.high })
      expect(engine.purchases.length).toBeGreaterThan(0)
      expect(cell('Final value')).toBe(formatRmb(engine.finalValue))
      expect(cell('Cash left, not invested')).toBe(formatRmb(engine.cashLeft))
      expect(cell('Money invested')).toBe(formatRmb(engine.invested))
      expect(cell('Deepest fall of the account')).toBe(formatPct(engine.deepestFall))
      expect(cell('Average share of the account held as cash')).toBe(formatPct(engine.averageCashShare))
      expect(screen.getByTestId('card-buyDips-final').textContent).toBe(formatRmb(engine.finalValue))
      expect(screen.getByTestId('sentence-buyDips').textContent).toContain(`turned ${formatRmbPlain(engine.startAmount)} into ${formatRmbPlain(engine.finalValue)}`)
      // The other two lines are untouched by the dip settings.
      const others = simulate(days, sc.start, amount)
      expect(screen.getByTestId('lumpSum:Final value').textContent).toBe(formatRmb(others.lumpSum.finalValue))
      expect(screen.getByTestId('dollarCostAveraging:Final value').textContent).toBe(formatRmb(others.dollarCostAveraging.finalValue))
      // Purchases: dates and amounts, and the cash after each one.
      const rows = within(screen.getByTestId('purchases-buyDips')).queryAllByRole('row').slice(1)
      expect(rows).toHaveLength(engine.purchases.length)
      // The cash after each single purchase (same-day purchases each have their own balance): worked out here from the amount minus what was spent so far.
      let spent = 0
      engine.purchases.forEach((p, i) => {
        const cells = within(rows[i]).getAllByRole('cell').map((c) => c.textContent)
        expect(cells[0]).toBe(p.date)
        expect(cells[1]).toBe(formatRmb(p.rmb))
        spent += Math.round(p.rmb * 100)
        expect(cells[4]).toBe(formatRmb((Math.round(amount * 100) - spent) / 100))
      })
      // Every signal is in the table, with its outcome.
      const sig = within(screen.getByTestId('signals-table')).queryAllByRole('row').slice(1)
      expect(sig).toHaveLength(engine.signals.length)
      engine.signals.forEach((s, i) => {
        const cells = within(sig[i]).getAllByRole('cell').map((c) => c.textContent)
        expect(cells[0]).toBe(s.signalDate)
        expect(cells[1]).toContain(`${s.tier} (`)
        expect(cells[5]).toBe(OUTCOME_TEXT[s.outcome])
        expect(cells[6]).toBe(s.purchaseDate ?? 'none')
      })
      // The charts: one dashed line per tier, one marker per signal day, the fall line from the engine's helper, the cash from the ledger.
      const falls = json('falls-chart') as { series: { name: string; type: string; data: unknown[] }[] }
      expect(falls.series.filter((s) => s.name.startsWith('Tier '))).toHaveLength(sc.tiers.length)
      const markers = falls.series.find((s) => s.name === 'Signal days')!
      expect(markers.data).toHaveLength(new Set(engine.signals.map((s) => s.signalDate)).size)
      const line = falls.series[0].data as [string, number][]
      const helper = fallFromHigh(days, sc.start, { high: sc.high })
      expect(line.map((p) => p[0])).toEqual(helper.map((f) => f.date))
      expect(line.map((p) => p[1])).toEqual(helper.map((f) => f.fall * 100))
      const cash = json('cash-chart') as { series: { data: [string, number][] }[] }
      expect(cash.series[0].data).toEqual(engine.ledger.map((r) => [r.date, r.cashRmb]))
    })
  }
})

describe('the Tiers plan is the dip plan when the simulator opens', () => {
  it('shows 5/10/15/20/30 at 20% each, 0% on the start day, buy again, since the start, and the engine numbers for it', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    expect(screen.getByRole('button', { name: 'Tiers' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Simple' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByLabelText(/Dip size/)).toBeNull()
    const falls = [5, 10, 15, 20, 30]
    falls.forEach((f, i) => {
      expect((screen.getByLabelText(`Tier ${i + 1} fall (%)`) as HTMLInputElement).value).toBe(String(f))
      expect((screen.getByLabelText(`Tier ${i + 1} share (%)`) as HTMLInputElement).value).toBe('20')
    })
    expect((screen.getByLabelText(/Bought on the start day/) as HTMLInputElement).value).toBe('0')
    expect((screen.getByLabelText(/After a new high/) as HTMLSelectElement).value).toBe('again')
    expect((screen.getByLabelText(/^Highest close so far/) as HTMLSelectElement).value).toBe('start')
    const engine = buyDipTiers(daysOf(wobble()), '2021-01-04', 100000)
    expect(cell('Final value')).toBe(formatRmb(engine.finalValue))
    expect(DEFAULTS.tiers).toEqual(tierRows([0.05, 0.1, 0.15, 0.2, 0.3].map((fall) => ({ fall, share: 20 }))))
  })
  it('Simple stays as before: its two boxes, and non-default settings equal the old engine on both indexes', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    click('Simple')
    expect((screen.getByLabelText(/Dip size/) as HTMLInputElement).value).toBe('10')
    expect((screen.getByLabelText(/Number of parts/) as HTMLInputElement).value).toBe('4')
    expect(screen.queryByLabelText(/Tier 1 fall/)).toBeNull()
    type(/Dip size/, '7.5')
    type(/Number of parts/, '6')
    for (const mode of ['total', 'price'] as const) {
      type('Index', mode)
      const old = simulate(daysOf(wobble(), mode), '2021-01-04', 100000, { dips: { parts: 6, dip: 0.075 } })
      expect(cell('Final value')).toBe(formatRmb(old.buyDips.finalValue))
      expect(cell('Cash left, not invested')).toBe(formatRmb(old.buyDips.cashLeft))
      expect(screen.getByTestId('sentence-buyDips').textContent).toContain(`of 6 parts bought, one for each 7.5% fall`)
      // Its signals (the same loop) match the old rule's purchases.
      const sig = buyDipsWithSignals(daysOf(wobble(), mode), '2021-01-04', 100000, { parts: 6, dip: 0.075 })
      expect(sig.purchases).toEqual(old.buyDips.purchases)
    }
  })
  it('the third line of the opening example is the Tiers line (screen = engine, exact figure shown)', () => {
    const snap = rolling()
    open(snap)
    const start = (screen.getByLabelText('Start date') as HTMLInputElement).value
    const engine = buyDipTiers(daysOf(snap), start, 100000)
    expect(screen.getByTestId('card-buyDips-final').textContent).toBe(formatRmb(engine.finalValue))
  })
})

describe('the tier editor', () => {
  it('fills Equal and Growing, adds and removes rows, and keeps a running total with a message', () => {
    open(wobble())
    expect(screen.getByTestId('tier-total').textContent).toBe('Shares add up to 100%.')
    click('Fill: Growing')
    expect(['1', '2', '3', '4', '5'].map((n) => (screen.getByLabelText(`Tier ${n} share (%)`) as HTMLInputElement).value)).toEqual(['10', '15', '20', '25', '30'])
    click('Remove tier 5')
    expect(screen.queryByLabelText('Tier 5 fall (%)')).toBeNull()
    expect(screen.getByTestId('tier-total').textContent).toBe('Shares add up to 70%; they must add up to 100%.')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/add up to exactly 100% \(they add up to 70%\)/)
    expect(screen.queryByTestId('sim-results')).toBeNull()
    click('Add a tier')
    expect((screen.getByLabelText('Tier 5 fall (%)') as HTMLInputElement).value).toBe('25')
    type('Tier 5 share (%)', '30')
    expect(screen.getByTestId('tier-total').textContent).toBe('Shares add up to 100%.')
    expect(screen.queryByTestId('sim-message')).toBeNull()
    click('Fill: Equal')
    expect((screen.getByLabelText('Tier 5 share (%)') as HTMLInputElement).value).toBe('20')
    // Eight tiers is the most: the add button is switched off, and Remove works down to none.
    for (let i = 0; i < 3; i++) click('Add a tier')
    expect((screen.getByRole('button', { name: 'Add a tier' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getAllByTestId('tier-row')).toHaveLength(8)
  })
  it('each bad tier setting shows a message and no number', () => {
    const bad: [string, () => void, RegExp][] = [
      ['an empty fall', () => type('Tier 2 fall (%)', ''), /Enter the fall of tier 2/],
      ['a fall in letters', () => type('Tier 2 fall (%)', 'ten'), /fall of tier 2 must be a number/],
      ['a fall of 0', () => type('Tier 1 fall (%)', '0'), /fall of tier 1 must be above 0% and below 100%/],
      ['a fall of 100', () => type('Tier 5 fall (%)', '100'), /fall of tier 5 must be above 0% and below 100%/],
      ['falls that do not grow', () => type('Tier 3 fall (%)', '10'), /must get larger.*tier 3/],
      ['a share that is not whole', () => type('Tier 1 share (%)', '20.5'), /share of tier 1 must be a whole number/],
      ['a share of 0', () => type('Tier 1 share (%)', '0'), /share of tier 1 must be a whole number of percent, 1 or more/],
      ['shares that do not add to 100', () => type('Tier 1 share (%)', '25'), /add up to exactly 100% \(they add up to 105%\)/],
      ['no tier at all', () => ['1', '1', '1', '1', '1'].forEach(() => click('Remove tier 1')), /There must be 1 to 8 tiers/],
      ['an empty start-day share', () => type(/Bought on the start day/, ''), /Enter the share bought on the start day/],
      ['a start-day share of 101', () => type(/Bought on the start day/, '101'), /whole number from 0 to 100/],
      ['a start-day share of 2.5', () => type(/Bought on the start day/, '2.5'), /whole number from 0 to 100/],
      ['a start-day share of -1', () => type(/Bought on the start day/, '-1'), /whole number from 0 to 100/],
      ['dip money under 1 RMB', () => { type('Amount (RMB)', '0.50') }, /under 1 RMB/],
    ]
    for (const [name, act, message] of bad) {
      cleanup()
      open(wobble())
      type('Start date', '2021-01-04')
      act()
      expect(screen.getByTestId('sim-message').textContent, name).toMatch(message)
      expect(screen.queryByTestId('sim-results'), name).toBeNull()
      expect(screen.queryByTestId('sim-table'), name).toBeNull()
      expect(screen.queryByTestId('falls-chart'), name).toBeNull()
      // The limits and the explanation are still there while the numbers are not.
      expect(screen.getByTestId('sim-limits-line'), name).toBeTruthy()
    }
  })
  it('nine tiers are refused by the engine\'s own check', () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ fall: String(i + 1), share: i === 8 ? '12' : '11' }))
    const r = runSimulation(wobble(), { ...DEFAULTS, start: '2021-01-04', tiers: nine })
    expect(!r.ok && r.message).toMatch(/1 to 8 tiers/)
  })
  it('100% on the start day is allowed and equals lump sum', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    type(/Bought on the start day/, '100')
    expect(cell('Final value')).toBe(screen.getByTestId('lumpSum:Final value').textContent)
    // No dip money is left, so every tier that is reached finds nothing.
    const outcomes = within(screen.getByTestId('signals-table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[5].textContent)
    expect(outcomes.length).toBeGreaterThan(0)
    expect(outcomes.every((o) => o === 'No money left' || o === 'Data ended, nothing bought')).toBe(true)
  })
  it('the one-line plan description follows the settings, and "Learn more: how it works" holds the full sentences', () => {
    open(wobble())
    expect(screen.getByTestId('plan-line').textContent).toBe('5 tiers, 20% each; a tier can buy again after a new high.')
    expect(screen.getByTestId('plan-line-results').textContent).toBe('Buying dips: 5 tiers, 20% each; a tier can buy again after a new high.')
    type(/After a new high/, 'once')
    type(/Bought on the start day/, '25')
    type(/^Highest close so far/, 'rolling')
    expect(screen.getByTestId('plan-line').textContent).toBe('5 tiers, 20% each; 25% bought on the start day; each tier buys at most once; the high is the highest close so far, within the last 252 trading days.')
    click('Fill: Growing')
    expect(screen.getByTestId('plan-line').textContent).toContain('shares 10, 15, 20, 25, 30%')
    click('Simple')
    expect(screen.getByTestId('plan-line').textContent).toBe('4 parts, one bought at each 10% fall from the highest close so far.')
    const how = screen.getByText('Learn more: how it works').closest('details')!
    expect(how.open).toBe(false)
    expect(how.textContent).toContain('one part is bought when the index closes a dip size below')
    click('Tiers')
    expect(how.textContent).toContain('Tiers plan')
    expect(how.textContent).toContain('Tier signals')
    expect(planLine({ ...DEFAULTS, start: '2021-01-04', tiers: [{ fall: 'x', share: '100' }] })).toBeNull()
  })
})

describe('the two charts and their text', () => {
  const run = (over: Partial<SimInputs> = {}) => {
    const r = runSimulation(wobble(), { ...DEFAULTS, start: '2021-01-04', ...over })
    if (!r.ok) throw new Error(r.message)
    return r.output
  }
  it('the falls chart has one line per tier and one marker per signal day; several tiers on one day share a marker', () => {
    const out = run()
    const opt = fallsOption(out) as unknown as { series: { name: string; type: string; data: unknown[] }[]; yAxis: { inverse: boolean; min: number } }
    expect(opt.yAxis.inverse).toBe(true)
    expect(opt.series.filter((s) => s.name.startsWith('Tier '))).toHaveLength(5)
    const days = signalDays(out)
    expect(opt.series.find((s) => s.name === 'Signal days')!.data).toHaveLength(days.length)
    expect(days.length).toBeGreaterThan(0)
    // Every signal is on exactly one of those days, and each day's details name every tier reached.
    expect(days.reduce((n, d) => n + d.lines.length, 0)).toBe(out.dips.signals.length)
    // A day on which nothing was bought is drawn hollow, one on which something was is filled.
    const markers = opt.series.find((s) => s.name === 'Signal days')!.data as { bought: boolean; itemStyle: { color: string } }[]
    expect(markers.every((m, i) => m.bought === days[i].bought && (m.bought ? m.itemStyle.color !== '#fff' : m.itemStyle.color === '#fff'))).toBe(true)
  })
  it('a signal with no money left and one on the last day are hollow markers and are written in the table', () => {
    // Tiers 5/10 at 50/50 with "buy again": the second signal of a 2nd fall finds nothing left.
    const snap = simSnapshot({ from: '2022-01-03', to: '2022-02-04', price: { '2022-01-10': 94, '2022-01-12': 100, '2022-01-14': 150, '2022-01-17': 140, '2022-01-19': 120, '2022-01-21': 150, '2022-01-24': 100, '2022-02-04': 90 }, rates: {} })
    const r = runSimulation(snap, { ...DEFAULTS, start: '2022-01-03', tiers: [{ fall: '5', share: '50' }, { fall: '10', share: '50' }], afterNewHigh: 'again' })
    if (!r.ok) throw new Error(r.message)
    const outcomes = r.output.dips.signals.map((s) => s.outcome)
    expect(outcomes).toContain('bought')
    expect(outcomes).toContain('no-money')
    const days = signalDays(r.output)
    expect(days.some((d) => !d.bought)).toBe(true)
    expect(r.output.dips.signals.length).toBe(buyDipTiers(daysOf(snap), '2022-01-03', 100000, { tiers: [{ fall: 0.05, share: 50 }, { fall: 0.1, share: 50 }] }).signals.length)
  })
  it('the text for each chart names its figures and where the full list is', () => {
    const out = run()
    expect(fallsLabel(out)).toContain('Every signal, with its date, tier and outcome, is listed under "Tier signals"')
    expect(fallsLabel(out)).toMatch(/deepest fall was \d+\.\d% on 20\d\d-\d\d-\d\d/)
    expect(fallsLabel(out)).toContain('5 dashed lines')
    // Both halves of the description: what the number means (per single purchase, also on a shared day) and where it is (the last column).
    expect(cashLabel(out)).toContain('The cash left after each single purchase, also when several are made on one day, is the last column of the tables under "Purchases".')
    expect(cashLabel(out)).toContain(formatRmb(out.sim.buyDips.ledger[0].cashRmb))
  })
  it('without hovering: the signals table and the purchases (with the cash after each) are reachable with the keyboard, and the charts are named images', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const region = screen.getByRole('region', { name: 'Tier signals table' })
    expect(region.tabIndex).toBe(0)
    for (const h of ['Signal date', 'Tier (fall)', 'The high so far', 'The close', 'The fall', 'What happened', 'Bought on', 'Spent (RMB)']) expect(within(region).getByRole('columnheader', { name: h })).toBeTruthy()
    // The disclosures that hold the tables are the browser's own details elements: focusable, opened with Enter or Space.
    for (const name of ['Tier signals', 'Purchases']) expect(screen.getByText(name, { selector: 'summary' }).closest('details')!.open).toBe(false)
    expect(within(screen.getByTestId('purchases-buyDips')).getByRole('columnheader', { name: /Cash left after this purchase/ })).toBeTruthy()
    showChart('Falls and tiers')
    expect(screen.getByTestId('falls-chart').getAttribute('data-label')).toContain('Tier signals')
    showChart('Cash waiting')
    expect(screen.getByTestId('cash-chart').getAttribute('data-label')).toContain('Purchases')
  })
  it('the Simple plan draws the same two charts from the same signal loop', () => {
    const out = run({ dipPlan: 'simple' })
    expect(out.dips.tiers.map((t) => t.label)).toEqual(['10% · 1/4', '20% · 1/4', '30% · 1/4', '40% · 1/4'])
    const old = simulate(daysOf(wobble()), '2021-01-04', 100000)
    expect(out.sim.buyDips).toEqual(old.buyDips)
  })
  it('the copy has no ranking or forecast words, and the new limit sentence is in "Limits"', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const main = screen.getByRole('main')
    expect(main.textContent!).not.toMatch(/\bbest\b|\brecommend\w*|\bshould\b|\bwill\b|\bwinner\b/i)
    click('Simple')
    expect(main.textContent!).not.toMatch(/\bbest\b|\brecommend\w*|\bshould\b|\bwill\b|\bwinner\b/i)
    expect(LIMITS).toContain('The dip plans are tested only on the period of data in this page. A short history contains few large falls, so it says little about how such a plan behaves in general.')
    expect(screen.getByTestId('sim-limits').textContent).toContain('A short history contains few large falls')
    expect(screen.getByTestId('note').textContent).toMatch(/Not investment advice/)
  })
  it('says "so far" for the high everywhere, explains what the plan knows and when, and gives the next-close limit', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const how = screen.getByText('Learn more: how it works').closest('details')!
    const opts = [...(screen.getByLabelText(/^Highest close so far/) as HTMLSelectElement).options].map((o) => o.textContent)
    expect(opts).toEqual(['Since the start', '252 trading days'])
    for (const plan of ['Tiers', 'Simple']) {
      click(plan)
      const t = how.textContent!
      expect(t).toContain('What the plan knows, and when.')
      expect(t).toContain('The high shown is the highest close in the selected window through today; it never uses a later price.')
      expect(t.indexOf('it never uses a later price')).toBeLessThan(t.indexOf('looks once per trading day'))
      expect(t).toContain("cannot show what a buyer watching prices during the day, or buying at the next morning's opening price, would have got")
      expect(t).toContain('suppose 5% is the first available tier, dip money remains, tomorrow is another trading day, and the high so far is 100')
      expect(t).toContain('Touching 94 at noon and closing at 97 gives no 5% signal')
      expect(t).toContain('highest close so far')
      expect(t).toContain('If dip money remains and there is another trading day, the signal fixes the RMB amount that evening. At the next trading close, the selected index level and that day\'s exchange rate determine how many units it buys.')
      expect(t).not.toContain('whatever that close turns out to be')
    }
    expect(LIMITS).toContain("We price purchases triggered by dip signals at the next trading day's close, and a real fund purchase could get a different price.")
    expect(screen.getByTestId('sim-limits').textContent).toContain('a real fund purchase could get a different price.')
    expect(screen.getByTestId('sim-limits-line').textContent).not.toContain('next close')
    showChart('Falls and tiers')
    expect(screen.getByText(/A day that sets a new high shows 0%\./)).toBeTruthy()
    const r = runSimulation(wobble(), { ...DEFAULTS, start: '2021-01-04' })
    if (!r.ok) throw new Error(r.message)
    expect(fallsLabel(r.output)).toContain('below its high so far')
  })
  it('flat prices: no signal, a clear sentence, and the signals area says so', () => {
    open(flat())
    type('Start date', '2022-01-03')
    expect(screen.getByTestId('signals-none').textContent).toMatch(/No tier was reached/)
    expect(screen.getByTestId('sentence-buyDips').textContent).toContain('0 purchases made, 0 signals found no money left')
  })
})

describe('step 6.2 fix round', () => {
  const run = (over: Partial<SimInputs> = {}) => {
    const r = runSimulation(wobble(), { ...DEFAULTS, start: '2021-01-04', ...over })
    if (!r.ok) throw new Error(r.message)
    return r.output
  }
  const active = () => (document.activeElement as HTMLElement).getAttribute('aria-label') ?? (document.activeElement as HTMLElement).textContent
  const press = (name: string) => {
    const b = screen.getByRole('button', { name })
    b.focus()
    fireEvent.click(b) // Enter or Space on a focused button is this click
  }

  it('legends: the filled dot is the signal day, money moves at the next trading close (text, screen-reader text)', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    showChart('Falls and tiers')
    const note = screen.getByText(/Filled dot:/).textContent!
    expect(note).toContain('Filled dot: a signal on this day led to a purchase at the next trading close.')
    expect(note).toContain('Hollow dot: a signal day that led to no purchase.')
    const label = fallsLabel(run())
    expect(label).toContain('filled where a signal on this day led to a purchase at the next trading close, hollow where a signal day led to no purchase')
  })
  it('the Purchases table shows the balance after each single purchase (80,000 / 60,000 / 40,000 on one day)', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    const rows = within(screen.getByTestId('purchases-buyDips')).queryAllByRole('row').slice(1)
    const cells = rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
    expect(cells[0][0]).toBe(cells[1][0])
    expect(cells[1][0]).toBe(cells[2][0])
    expect(cells.slice(0, 3).map((c) => c[4])).toEqual([formatRmb(80000), formatRmb(60000), formatRmb(40000)])
    // The same numbers come from the calculation code.
    expect(run().purchases.buyDips.slice(0, 3).map((p) => p.cashAfterRmb)).toEqual([80000, 60000, 40000])
  })
  it('each Purchases scroll box can be reached with the keyboard and has a name', () => {
    open(wobble())
    type('Start date', '2021-01-04')
    for (const name of ['Lump sum', 'Dollar-cost averaging', 'Buying dips']) {
      const region = screen.getByRole('region', { name: `${name} purchases table` })
      expect(region.tabIndex).toBe(0)
      expect(within(region).getByRole('columnheader', { name: /Cash left after this purchase/ })).toBeTruthy()
    }
  })
  it('tier editor: rows keep their own text and focus follows the keyboard (remove middle, remove last, add the eighth, remove all)', () => {
    open(wobble())
    const fall = (n: number) => screen.getByLabelText(`Tier ${n} fall (%)`) as HTMLInputElement
    // A row keeps its box when an earlier row is removed.
    type('Tier 4 fall (%)', '22')
    const box = fall(4)
    press('Remove tier 2')
    expect(fall(3)).toBe(box)
    expect(fall(3).value).toBe('22')
    expect(active()).toBe('Tier 2 fall (%)')
    expect(document.activeElement).toBe(fall(2))
    // Fill again, remove a middle row (3 of 5): the next row moves up and is focused.
    press('Fill: Equal')
    press('Remove tier 3')
    expect(document.activeElement).toBe(fall(3))
    expect(fall(3).value).toBe('20')
    // Remove the last row: the new last row is focused.
    press('Remove tier 4')
    expect(screen.getAllByTestId('tier-row')).toHaveLength(3)
    expect(document.activeElement).toBe(fall(3))
    // Add: the new row's fall box is focused, up to the eighth.
    for (let n = 4; n <= 8; n++) {
      press('Add a tier')
      expect(document.activeElement).toBe(fall(n))
    }
    expect(screen.getAllByTestId('tier-row')).toHaveLength(8)
    // Remove every row: the last removal puts the focus on the Add button.
    for (let n = 8; n >= 1; n--) press(`Remove tier ${n}`)
    expect(screen.queryAllByTestId('tier-row')).toHaveLength(0)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add a tier' }))
  })
  it('typing in a tier box keeps the focus there', () => {
    open(wobble())
    const f = screen.getByLabelText('Tier 2 fall (%)') as HTMLInputElement
    f.focus()
    type('Tier 2 fall (%)', '11')
    expect(document.activeElement).toBe(f)
    expect(f.value).toBe('11')
  })
  it('Simple levels shown on the chart come from the calculation code, and the Simple results are unchanged', () => {
    const out = run({ dipPlan: 'simple', dipPercent: '7.5', parts: '6' })
    expect(out.dips.tiers.map((t) => t.fall)).toEqual(simpleDipLevels(0.075, 6))
    const old = simulate(daysOf(wobble()), '2021-01-04', 100000, { dips: { parts: 6, dip: 0.075 } })
    expect(out.sim.buyDips).toEqual(old.buyDips)
  })
  it('too small an amount for the purchases is still a message (from the calculation code)', () => {
    const r = runSimulation(wobble(), { ...DEFAULTS, start: '2021-01-04', amount: '0.1', dipPlan: 'simple', parts: '4' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toMatch(/too small/)
  })
  it('neighbouring tiers (5% and 5.01%): the chart hides labels that would overlap, and every tier is written out under the chart', () => {
    const out = run({ tiers: [{ fall: '5', share: '20' }, { fall: '5.01', share: '20' }, { fall: '10', share: '60' }] })
    const opt = fallsOption(out, true) as unknown as { series: { name: string; labelLayout?: { hideOverlap?: boolean }; endLabel?: { show: boolean } }[] }
    const tierLines = opt.series.filter((x) => x.name.startsWith('Tier '))
    expect(tierLines).toHaveLength(3)
    // 5% and 5.01% are almost the same height: the second label is not drawn; the 10% label is.
    expect(visibleLabels(out, 240)).toEqual([true, false, true])
    expect(tierLines.map((x) => x.endLabel?.show)).toEqual([true, false, true])
    // Tiers well apart all keep their labels, and a taller chart gives close tiers more room.
    expect(visibleLabels(run(), 240)).toEqual([true, true, true, true, true])
    const close = run({ tiers: [{ fall: '5', share: '50' }, { fall: '6', share: '50' }] })
    expect(visibleLabels(close, 240)).toEqual([true, false])
    expect(visibleLabels(close, 2000)).toEqual([true, true])
    expect(tierKey(out)).toBe('Tiers: 5% → 20% of the dip money, 5.01% → 20%, 10% → 60%')
    expect(fallsLabel(out)).toContain('Tiers: 5% → 20% of the dip money, 5.01% → 20%, 10% → 60%')
    // On the screen the same line sits under the chart.
    open(wobble())
    type('Start date', '2021-01-04')
    type('Tier 2 fall (%)', '5.01')
    showChart('Falls and tiers')
    expect(screen.getByTestId('tier-key').textContent).toBe('Tiers: 5% → 20% of the dip money, 5.01% → 20%, 15% → 20%, 20% → 20%, 30% → 20%')
    click('Simple')
    expect(screen.getByTestId('tier-key').textContent).toBe('Tiers: 10% → 1/4 of the dip money, 20% → 1/4, 30% → 1/4, 40% → 1/4')
  })
})
