import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, CALC_NOTE, NOTE } from '../src/App.tsx'
import { alignMarket, buyDipTiers, simulate } from '../src/calc/index.ts'
import { COMPOUND_LIMITS_LINE } from '../src/compound/CompoundScreen.tsx'
import { formatPctSigned, formatRmb, formatRmbSigned } from '../src/format.ts'
import { LIMITS, LIMITS_LINE } from '../src/simulator/SimulatorScreen.tsx'
import { STRATEGIES } from '../src/simulator/model.ts'
import { doubled, flat, simSnapshot, wobble } from './fixtures/sim-snapshot.ts'
import type { Snapshot } from '../scripts/types.ts'

// The charts need a real browser; they are replaced by a stand-in that shows the option it was given.
vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId, height, label }: { option: unknown; testId: string; height: number; label: string }) => <script type="application/json" data-testid={testId} data-height={height} data-label={label}>{JSON.stringify(option)}</script>,
}))
afterEach(cleanup)

const goTo = (snapshot: Snapshot, screenName: string) => {
  render(<App snapshot={snapshot} />)
  fireEvent.click(screen.getByRole('button', { name: screenName }))
}
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const editButton = () => screen.getByRole('button', { name: /^(Edit|Done)/ })
const atWidth = (width: number, run: () => void) => {
  const was = window.innerWidth
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  try {
    run()
  } finally {
    Object.defineProperty(window, 'innerWidth', { value: was, configurable: true })
  }
}

describe('simulator: settings on top, the dip plan as one field with Edit', () => {
  it('has the four fields in one row and the dip plan as one field with its one-line description and an Edit button, the editor closed', () => {
    goTo(wobble(), 'Simulator')
    const form = screen.getByRole('form')
    const row = form.querySelector('.field-row')!
    expect([...row.querySelectorAll('label')].map((l) => l.firstChild!.textContent!.trim())).toEqual(['Amount (RMB)', 'Start date', 'Index', 'Spread the purchases over'])
    const field = screen.getByRole('group', { name: 'Buying dips' })
    expect(within(field).getByTestId('plan-line').textContent).toBe('5 tiers, 20% each; a tier can buy again after a new high.')
    expect(editButton().textContent).toContain('Edit')
    expect(editButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText(/Tier 1 fall/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Simple' })).toBeNull()
    // the settings come before the results in the page, and there is no side column
    const section = screen.getByRole('region', { name: 'Strategy simulator' })
    expect(section.className).toContain('screen-stack')
    expect(form.compareDocumentPosition(screen.getByTestId('sim-cards')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
  it('opens the editor in place under the field; every setting is reachable and keeps its value when the editor is closed and opened again', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    fireEvent.click(editButton())
    expect(editButton().getAttribute('aria-expanded')).toBe('true')
    const field = screen.getByRole('group', { name: 'Buying dips' })
    expect(field.contains(screen.getByLabelText('Tier 1 fall (%)'))).toBe(true)
    // change one of everything
    type('Tier 4 fall (%)', '22')
    fireEvent.click(screen.getByRole('button', { name: 'Fill: Growing' }))
    type('Tier 2 share (%)', '16')
    type('Tier 3 share (%)', '19')
    fireEvent.click(screen.getByRole('button', { name: 'Add a tier' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove tier 6' }))
    type(/Bought on the start day/, '10')
    type(/After a new high/, 'once')
    type(/^Highest close so far/, 'rolling')
    const names = ['Tier 1 fall (%)', 'Tier 2 fall (%)', 'Tier 3 fall (%)', 'Tier 4 fall (%)', 'Tier 5 fall (%)', 'Tier 1 share (%)', 'Tier 2 share (%)', 'Tier 3 share (%)', 'Tier 4 share (%)', 'Tier 5 share (%)']
    const before = names.map((n) => (screen.getByLabelText(n) as HTMLInputElement).value)
    const line = screen.getByTestId('plan-line').textContent
    // every control can be reached with the keyboard (none is skipped by tabindex or disabled)
    for (const el of field.querySelectorAll<HTMLElement>('input, select, button')) {
      if (el.matches('button:disabled')) continue
      expect(el.tabIndex, el.outerHTML.slice(0, 60)).toBeGreaterThanOrEqual(0)
    }
    // close: the fields are gone from the page, the description stays, and the figures do not change
    const final = screen.getByTestId('card-buyDips-final').textContent
    fireEvent.click(editButton())
    expect(screen.queryByLabelText(/Tier 1 fall/)).toBeNull()
    expect(screen.getByTestId('plan-line').textContent).toBe(line)
    expect(screen.getByTestId('card-buyDips-final').textContent).toBe(final)
    fireEvent.click(editButton())
    expect(names.map((n) => (screen.getByLabelText(n) as HTMLInputElement).value)).toEqual(before)
    expect((screen.getByLabelText(/Bought on the start day/) as HTMLInputElement).value).toBe('10')
    expect((screen.getByLabelText(/After a new high/) as HTMLSelectElement).value).toBe('once')
    expect((screen.getByLabelText(/^Highest close so far/) as HTMLSelectElement).value).toBe('rolling')
    // Simple keeps its boxes too
    fireEvent.click(screen.getByRole('button', { name: 'Simple' }))
    type(/Dip size/, '7.5')
    type(/Number of parts/, '6')
    fireEvent.click(editButton())
    fireEvent.click(editButton())
    expect((screen.getByLabelText(/Dip size/) as HTMLInputElement).value).toBe('7.5')
    expect((screen.getByLabelText(/Number of parts/) as HTMLInputElement).value).toBe('6')
  })
  it('on a phone the settings fold into one line "Edit settings" (as before) and the dip plan Edit is inside them', () => {
    atWidth(390, () => {
      goTo(doubled(), 'Simulator')
      const panel = screen.getByRole('form', { hidden: true }).closest('details')!
      expect(panel.open).toBe(false)
      expect(panel.querySelector('summary')!.textContent).toContain('Edit settings')
      // folded: the plan is told once, in the line under the card
      expect(screen.getByTestId('plan-line-results').textContent).toContain('Buying dips: 5 tiers')
      expect(screen.queryByTestId('plan-line')).toBeNull()
      fireEvent.click(panel.querySelector('summary')!)
      expect(panel.open).toBe(true)
      // open: the plan is told once, inside the Buying dips box, and the line under the card is gone
      expect(screen.queryByTestId('plan-line-results')).toBeNull()
      expect(screen.getByTestId('plan-line').textContent).toContain('5 tiers')
      expect(panel.contains(editButton())).toBe(true)
      fireEvent.click(editButton())
      for (const label of ['Amount (RMB)', 'Start date', 'Index', /Spread the purchases over/, /Tier 1 fall/, /Tier 1 share/, /Bought on the start day/, /After a new high/, /Highest close so far/]) {
        const field = screen.getByLabelText(label) as HTMLElement
        expect(field.tabIndex, String(label)).toBeGreaterThanOrEqual(0)
        expect(panel.contains(field)).toBe(true)
      }
      for (const b of ['Fill: Equal', 'Fill: Growing', 'Add a tier', 'Remove tier 1', 'Tiers', 'Simple']) expect(panel.contains(screen.getByRole('button', { name: b }))).toBe(true)
    })
  })
})

describe('simulator: three large figures, the limits line, the note and the two row groups', () => {
  it('each large figure equals the "Compare all figures" table and the engine, for three fixed scenarios, always in the same order', () => {
    for (const [make, start] of [[flat, '2022-01-03'], [wobble, '2021-01-04'], [doubled, '2022-01-03']] as const) {
      goTo(make(), 'Simulator')
      type('Start date', start)
      const snap = make()
      const days = alignMarket(snap.index.map((r) => ({ date: r.date, level: r.level, priceLevel: r.priceLevel })), snap.fx)
      const engine = simulate(days, start, 100000)
      engine.buyDips = buyDipTiers(days, start, 100000)
      fireEvent.click(screen.getByText('Compare all figures', { selector: 'summary' }))
      const cards = [...screen.getByTestId('sim-cards').querySelectorAll('.strategy-card')]
      expect(cards).toHaveLength(3)
      STRATEGIES.forEach((s, i) => {
        const r = engine[s.key]
        expect(screen.getByTestId(`card-${s.key}-final`).textContent).toBe(formatRmb(r.finalValue))
        expect(screen.getByTestId(`card-${s.key}-final`).textContent).toBe(screen.getByTestId(`${s.key}:Final value`).textContent)
        expect(screen.getByTestId(`card-${s.key}-gain`).textContent).toBe(formatRmbSigned(r.gain))
        expect(screen.getByTestId(`card-${s.key}-gain`).textContent).toBe(screen.getByTestId(`${s.key}:Gain or loss`).textContent)
        const rate = r.yearlyRate === null ? 'n/a (no time passed)' : formatPctSigned(r.yearlyRate)
        expect(screen.getByTestId(`card-${s.key}-rate`).textContent).toBe(rate)
        expect(screen.getByTestId(`card-${s.key}-rate`).textContent).toBe(screen.getByTestId(`${s.key}:Yearly rate`).textContent)
        // the line pattern in words and as a sample, in the fixed order solid, dashed, dotted
        expect(cards[i].textContent).toContain(`${s.name} (${['solid', 'dashed', 'dotted'][i]} line)`)
        expect(cards[i].querySelector('svg.swatch')).toBeTruthy()
      })
      cleanup()
    }
  })
  it('the figure is drawn in two sizes but reads as one text, and has no frame or ranking words', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    const dd = screen.getByTestId('card-lumpSum-final')
    expect(dd.querySelector('.figure-number')!.textContent).toMatch(/^[\d,]+\.\d\d$/)
    expect(dd.querySelector('.figure-unit')!.textContent).toBe('RMB')
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).not.toMatch(/\.cards \.card \+ \.card \{[^}]*border-left/)
    expect(screen.getByTestId('sim-cards').textContent).not.toMatch(/\bbest\b|\bwinner\b|you should|will grow|\brank/i)
  })
  it('the limits line comes right after the figures, outside every heading and disclosure, and names every limit', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    const line = screen.getByTestId('sim-limits-line')
    expect(screen.getByTestId('sim-cards').nextElementSibling).toBe(line)
    expect(line.closest('details,h1,h2,h3,h4,h5,h6')).toBeNull()
    expect(line.textContent).toBe(LIMITS_LINE)
    for (const word of ['taxes', 'fees', 'inflation', 'waiting cash', 'reference exchange rates', 'foreign-exchange quota', 'hypothetical', 'one past period']) expect(line.textContent).toContain(word)
    expect(LIMITS.length).toBeGreaterThan(5)
  })
  it('the advice note is one plain line directly under the charts, before the row groups, not at the end of the page; the same words as before', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    const note = screen.getByTestId('note')
    expect(note.textContent).toBe(NOTE)
    expect(note.closest('details,h1,h2,h3')).toBeNull()
    expect(screen.getByTestId('chart-area').compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const groups = [...document.querySelectorAll('.group-title')]
    expect(groups.map((g) => g.textContent)).toEqual(['Look closer', 'About these results'])
    for (const g of groups) expect(note.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // nothing but the groups comes between the note and the end of the results
    expect(note.nextElementSibling!.className).toBe('stack-group')
  })
  it('the two row groups hold the same rows in the planned order, each still a closed row that opens in place', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    const [look, about] = [...document.querySelectorAll('.stack-group')]
    const names = (g: Element) => [...g.querySelectorAll(':scope > .stack > details > summary')].map((s) => s.textContent)
    expect(names(look)).toEqual(['Compare all figures', 'Tier signals', 'Purchases', 'The same period with other dip plans', 'Other start dates'])
    expect(names(about)).toEqual(['In words', 'Limits', 'Learn more: how it works'])
    for (const d of document.querySelectorAll('.stack-group details.disclosure')) expect((d as HTMLDetailsElement).open).toBe(false)
  })
  it('the note and the limits are present where results appear: with "Other start dates" and "other dip plans" opened, and on a bad input', async () => {
    // eight invented years, so that five-year windows exist
    const long = simSnapshot({
      from: '2016-12-09',
      to: '2024-12-31',
      price: { '2017-06-01': 120, '2018-02-01': 90, '2018-09-03': 130, '2019-03-01': 100, '2019-12-02': 140, '2020-03-02': 80, '2020-09-01': 150, '2021-06-01': 120, '2022-03-01': 160, '2022-10-03': 100, '2023-08-01': 150, '2024-04-01': 130 },
      rates: { '2018-01-02': 6.5, '2020-06-01': 7.1, '2022-09-01': 7.2 },
    })
    goTo(long, 'Simulator')
    type('Start date', '2016-12-12')
    fireEvent.click(screen.getByText('The same period with other dip plans', { selector: 'summary' }))
    expect(within(await screen.findByTestId('plans-block')).getByText(/Limits: no taxes, fees or inflation/)).toBeTruthy()
    fireEvent.click(screen.getByText('Other start dates', { selector: 'summary' }))
    expect(await screen.findByTestId('windows-block')).toBeTruthy()
    expect(screen.getByTestId('windows-block').textContent).toMatch(/Same limits as above: no taxes, fees or inflation/)
    // The note stands once under the chart area, and once in each opened block that shows results, each with the limits that apply there.
    expect(screen.getAllByTestId('note')).toHaveLength(3)
    expect(screen.getByTestId('chart-area').nextElementSibling!.textContent).toBe(NOTE)
    for (const id of ['plans-block', 'windows-block']) {
      const block = within(screen.getByTestId(id))
      expect(block.getByTestId('note').textContent, id).toBe(NOTE)
      expect(block.getByTestId('block-limits-line').textContent, id).toBe(LIMITS_LINE)
      expect(block.getByTestId('block-timing-limit').textContent, id).toBe(LIMITS[8])
    }
    expect(screen.getByTestId('sim-limits-line')).toBeTruthy()
    // the whole screen, opened, says none of the banned words
    expect(screen.getByRole('main').textContent!).not.toMatch(/\bbest\b|\bwinner\b|you should|will grow/i)
  })
  it('bad input gives a message and no figure and no chart; the settings stay, so it can be put right', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    type('Amount (RMB)', 'abc')
    expect(screen.getByTestId('sim-message').textContent).toMatch(/amount/i)
    expect(screen.queryByTestId('sim-cards')).toBeNull()
    for (const id of ['sim-chart', 'falls-chart', 'cash-chart', 'sim-results']) expect(screen.queryByTestId(id)).toBeNull()
    expect(screen.queryByTestId('sim-period')).toBeNull()
    expect(screen.getByTestId('sim-limits-line')).toBeTruthy()
    expect(screen.getByTestId('note').textContent).toBe(NOTE)
    expect(screen.getByLabelText('Amount (RMB)')).toBeTruthy()
    type('Amount (RMB)', '100000')
    expect(screen.getByTestId('sim-cards')).toBeTruthy()
    // a bad tier setting: the message comes from the editor's boxes, which must still be there
    fireEvent.click(editButton())
    type('Tier 1 fall (%)', '')
    expect(screen.getByTestId('sim-message')).toBeTruthy()
    expect(screen.queryByTestId('sim-cards')).toBeNull()
    expect(screen.getByLabelText('Tier 1 fall (%)')).toBeTruthy()
    expect(screen.getByTestId('note')).toBeTruthy()
  })
  it('the largest allowed amount shows in full (the figure wraps rather than widening a 320-pixel page; measured in a real browser)', () => {
    atWidth(320, () => {
      goTo(doubled(), 'Simulator')
      type('Start date', '2022-01-03')
      type('Amount (RMB)', '1000000000000')
      expect(screen.getByTestId('card-lumpSum-final').textContent).toBe('3,000,000,000,000.00 RMB')
      const css = readFileSync('src/style.css', 'utf8')
      expect(css).toMatch(/\.cards \.card-value \{[^}]*overflow-wrap: anywhere/)
      expect(css).toMatch(/\.screen-stack \{ margin-top: 8px; \}\s*\.figure-number \{ font-size: 28px/)
    })
  })
})

describe('compound: fields on top, three large figures, limits line, one chart, its own note', () => {
  it('has the four fields in one row, three figures with the same text as before, the limits line right after them, and the note directly under the chart', () => {
    goTo(wobble(), 'Compound interest')
    const row = screen.getByRole('form').querySelector('.field-row')!
    expect([...row.querySelectorAll('label')].map((l) => l.firstChild!.textContent!.trim())).toEqual(['Start amount (RMB)', 'Monthly addition (RMB)', 'Yearly rate (%, can be negative)', 'Years'])
    const cards = screen.getByTestId('compound-cards')
    expect(cards.querySelectorAll('.card')).toHaveLength(3)
    expect(screen.getByTestId('compound-final').textContent).toMatch(/^[\d,]+\.\d\d RMB$/)
    expect(cards.nextElementSibling).toBe(screen.getByTestId('compound-limits-line'))
    expect(screen.getByTestId('compound-limits-line').textContent).toBe(COMPOUND_LIMITS_LINE)
    const note = screen.getByTestId('note')
    expect(note.textContent).toBe(CALC_NOTE)
    expect(screen.getByTestId('compound-chart').nextElementSibling).toBe(note)
    expect(note.nextElementSibling!.className).toBe('stack')
    expect(document.querySelectorAll('.screen-stack')).toHaveLength(1)
    expect(screen.getByTestId('compound-chart')).toBeTruthy()
    expect(document.querySelectorAll('[data-testid="compound-chart"]')).toHaveLength(1) // one chart
  })
  it('bad input: a message, no figure, no chart, the limits line and the note still shown', () => {
    goTo(wobble(), 'Compound interest')
    type('Years', 'x')
    expect(screen.getByTestId('compound-message')).toBeTruthy()
    expect(screen.queryByTestId('compound-cards')).toBeNull()
    expect(screen.queryByTestId('compound-chart')).toBeNull()
    expect(screen.getByTestId('compound-limits-line')).toBeTruthy()
    expect(screen.getByTestId('note').textContent).toBe(CALC_NOTE)
  })
})

describe('chart restyle (colours, grid and labels only)', () => {
  it('uses three calm colours with the solid, dashed and dotted patterns kept, and a grey grid', async () => {
    const { LINE_COLOURS, LINE_PATTERN_NAMES, LINE_DASHES } = await import('../src/simulator/chartOption.ts')
    expect([...LINE_PATTERN_NAMES]).toEqual(['solid', 'dashed', 'dotted'])
    expect([...LINE_DASHES]).toEqual(['', '7 4', '1.5 4'])
    expect(new Set(LINE_COLOURS).size).toBe(3)
    // each colour reads at 3 to 1 or more on white
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const c of LINE_COLOURS) expect(1.05 / (lum(c) + 0.05), c).toBeGreaterThanOrEqual(4.5)
    goTo(wobble(), 'Simulator')
    const option = JSON.parse(screen.getByTestId('sim-chart').textContent!) as { series: { lineStyle: { type: string } }[]; yAxis: { splitLine: { lineStyle: { color: string } } } }
    expect(option.series.map((s) => s.lineStyle.type)).toEqual(['solid', 'dashed', 'dotted'])
    expect(option.yAxis.splitLine.lineStyle.color).toBe('#eceef2')
  })
})

describe('M6: one chart at a time', () => {
  const pressed = () => [...screen.getByRole('group', { name: 'Chart' }).querySelectorAll('button')].map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`)
  const charts = () => ['sim-chart', 'falls-chart', 'cash-chart'].filter((id) => screen.queryByTestId(id))
  const choose = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Chart' })).getByRole('button', { name }))
  it('shows the Account value chart first, with a three-way switch that says which is shown, and exactly one chart', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    expect(pressed()).toEqual(['Account value:true', 'Falls and tiers:false', 'Cash waiting:false'])
    expect(charts()).toEqual(['sim-chart'])
    expect(screen.getByRole('heading', { name: 'Account value in RMB over time' })).toBeTruthy()
    // the switch is made of real buttons (keyboard operable, reachable by Tab)
    for (const b of screen.getByRole('group', { name: 'Chart' }).querySelectorAll('button')) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.tabIndex).toBeGreaterThanOrEqual(0)
    }
  })
  it('each chart keeps its name, its note and its key text, and the tables it refers to stay reachable', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    expect(screen.getByTestId('sim-chart').getAttribute('data-label')).toContain('Line chart of the RMB value')
    choose('Falls and tiers')
    expect(pressed()).toEqual(['Account value:false', 'Falls and tiers:true', 'Cash waiting:false'])
    expect(charts()).toEqual(['falls-chart'])
    expect(screen.getByRole('heading', { name: 'Falls from the high so far, and the tiers' })).toBeTruthy()
    expect(screen.getByTestId('falls-chart').getAttribute('data-label')).toContain('Tier signals')
    expect(screen.getByText(/Filled dot: a signal on this day led to a purchase/)).toBeTruthy()
    expect(screen.getByTestId('tier-key').textContent).toMatch(/^Tiers: 5% → 20% of the dip money/)
    choose('Cash waiting')
    expect(charts()).toEqual(['cash-chart'])
    expect(screen.queryByTestId('tier-key')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Cash waiting' })).toBeTruthy()
    expect(screen.getByTestId('cash-chart').getAttribute('data-label')).toContain('Purchases')
    expect(screen.getByText(/The cash the buying-dips account has not yet spent/)).toBeTruthy()
    // the tables the charts refer to
    for (const name of ['Tier signals', 'Purchases']) expect(screen.getByText(name, { selector: 'summary' })).toBeTruthy()
    // the note is directly under the chart area whichever chart is shown
    expect(screen.getByTestId('chart-area').nextElementSibling).toBe(screen.getByTestId('note'))
  })
  it('the chosen chart stays chosen when any input changes, also through a bad input, and shows the new results', () => {
    goTo(wobble(), 'Simulator')
    type('Start date', '2021-01-04')
    choose('Cash waiting')
    const before = screen.getByTestId('cash-chart').textContent
    type('Amount (RMB)', '50000')
    expect(pressed()).toEqual(['Account value:false', 'Falls and tiers:false', 'Cash waiting:true'])
    expect(screen.getByTestId('cash-chart').textContent).not.toBe(before)
    type('Amount (RMB)', 'abc')
    expect(screen.queryByRole('group', { name: 'Chart' })).toBeNull() // bad input: no switch
    for (const id of ['sim-chart', 'falls-chart', 'cash-chart']) expect(screen.queryByTestId(id)).toBeNull()
    type('Amount (RMB)', '100000')
    expect(pressed()).toEqual(['Account value:false', 'Falls and tiers:false', 'Cash waiting:true'])
    choose('Falls and tiers')
    type('Index', 'price')
    expect(pressed()[1]).toBe('Falls and tiers:true')
    expect(charts()).toEqual(['falls-chart'])
  })
  it('the dip plan is told once on a phone, in the visible place: under the folded settings card while it is folded, inside the Buying dips box while the settings are open', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).not.toMatch(/has-results-copy/)
    atWidth(390, () => {
      goTo(wobble(), 'Simulator')
      const text = '5 tiers, 20% each; a tier can buy again after a new high.'
      const count = () => document.body.textContent!.split(text).length - 1
      // folded: one copy, the line under the card
      expect(screen.getByTestId('plan-line-results').textContent).toBe('Buying dips: ' + text)
      expect(screen.queryByTestId('plan-line')).toBeNull()
      expect(count()).toBe(1)
      // the dip field's Edit button is still there for the folded settings
      expect(document.querySelector('.settings-panel .edit-link')!.textContent).toContain('Edit') // inside the folded panel
      // open the settings: one copy, now inside the box
      fireEvent.click(document.querySelector('.settings-panel > summary')!)
      expect(screen.queryByTestId('plan-line-results')).toBeNull()
      expect(screen.getByTestId('plan-line').textContent).toBe(text)
      expect(screen.getByTestId('plan-line').closest('.dip-field')).not.toBeNull()
      expect(count()).toBe(1)
      // fold them again: back under the card
      fireEvent.click(document.querySelector('.settings-panel > summary')!)
      expect(screen.getByTestId('plan-line-results').textContent).toBe('Buying dips: ' + text)
      expect(screen.queryByTestId('plan-line')).toBeNull()
      expect(count()).toBe(1)
    })
  })
  it('on a wide screen the plan is told once, inside the Buying dips box (there is no line under the settings)', () => {
    goTo(wobble(), 'Simulator')
    expect(screen.getByTestId('plan-line').textContent).toBe('5 tiers, 20% each; a tier can buy again after a new high.')
    expect(screen.queryByTestId('plan-line-results')).toBeNull()
  })
  it('on a phone with a bad amount the results copy is gone, so the copy inside the settings is the one drawn (not hidden)', () => {
    atWidth(390, () => {
      goTo(wobble(), 'Simulator')
      type('Amount (RMB)', 'abc')
      expect(screen.queryByTestId('plan-line-results')).toBeNull()
      const inside = screen.getByTestId('plan-line')
      expect(inside.textContent).toBe('5 tiers, 20% each; a tier can buy again after a new high.')
      expect(inside.className).toBe('plan-inline')
    })
  })
  it('gives the account-value chart more room above the plot on a phone, so its key never touches the "RMB" title', async () => {
    const { simulatorOption } = await import('../src/simulator/chartOption.ts')
    goTo(wobble(), 'Simulator')
    const wide = JSON.parse(screen.getByTestId('sim-chart').textContent!) as { grid: { top: number } }
    cleanup()
    atWidth(390, () => {
      goTo(wobble(), 'Simulator')
      const narrow = JSON.parse(screen.getByTestId('sim-chart').textContent!) as { grid: { top: number }; series: { data: unknown[] }[] }
      expect(narrow.grid.top).toBeGreaterThan(wide.grid.top)
      expect(narrow.series.map((s) => s.data.length)).toEqual((wide as unknown as { series: { data: unknown[] }[] }).series.map((s) => s.data.length))
    })
    expect(typeof simulatorOption).toBe('function')
  })
})
