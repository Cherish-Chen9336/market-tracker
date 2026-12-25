import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PERIOD_KEYS } from '../scripts/periods.ts'
import type { Snapshot } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { formatDayWithWeekday } from '../src/format.ts'
import { COLOUR_SCALE, NO_DATA_COLOUR, ZERO_COLOUR, colourFor, mapTitle, shortPercent, signedPercent } from '../src/heatmap/colors.ts'
import { legendLabel } from '../src/heatmap/HeatmapScreen.tsx'
import { buildTree, labelFontSize, searchCompanies, sortCompanies } from '../src/heatmap/model.ts'

// The chart itself needs a real browser; here it is replaced by a stand-in that shows the data it was given.
vi.mock('../src/heatmap/HeatmapChart.tsx', () => ({
  HeatmapChart: ({ tree, onHover, onSector }: { tree: { name: string; children: { info: { ticker: string } }[] }[]; onHover: (i: { ticker: string } | null) => void; onSector: (name: string) => void }) => (
    <div>
      <script type="application/json" data-testid="chart-data">{JSON.stringify(tree)}</script>
      {tree.flatMap((s) => s.children).map((l) => (
        <i key={l.info.ticker} data-testid={'hover-' + l.info.ticker} onClick={() => onHover(l.info)} />
      ))}
      {tree.map((s) => (
        <b key={s.name} data-testid={'sector-' + s.name} onClick={() => onSector(s.name)} />
      ))}
    </div>
  ),
}))

const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
afterEach(cleanup)

const chartTree = () => JSON.parse(screen.getByTestId('chart-data').textContent!) as ReturnType<typeof buildTree>

describe('chart data', () => {
  it('gives the chart the snapshot weights, each company under its own sector', () => {
    const tree = buildTree(snapshot, '1D')
    const leaves = tree.flatMap((s) => s.children.map((l) => ({ sector: s.name, leaf: l })))
    expect(leaves).toHaveLength(snapshot.companies.length)
    for (const c of snapshot.companies) {
      const found = leaves.find((x) => x.leaf.name === c.ticker)!
      expect(found.leaf.value).toBe(c.share)
      expect(found.sector).toBe(c.sector)
    }
    for (const s of tree) expect(s.value).toBeCloseTo(s.children.reduce((a, l) => a + l.value, 0), 9)
  })
  it('keeps one box per share class', () => {
    const tickers = buildTree(snapshot, '1D').flatMap((s) => s.children.map((l) => l.name))
    expect(new Set(tickers).size).toBe(tickers.length)
  })
})

describe('colours', () => {
  const scale = COLOUR_SCALE['1D']
  it('gain is green, loss is red, brighter for bigger moves', () => {
    const small = colourFor(0.005, scale).colour
    const big = colourFor(0.025, scale).colour
    const g = (hex: string) => parseInt(hex.slice(3, 5), 16)
    const r = (hex: string) => parseInt(hex.slice(1, 3), 16)
    expect(g(big)).toBeGreaterThan(g(small))
    expect(g(big)).toBeGreaterThan(r(big))
    expect(r(colourFor(-0.025, scale).colour)).toBeGreaterThan(g(colourFor(-0.025, scale).colour))
    expect(colourFor(-0.025, scale).colour).not.toBe(big)
  })
  it('zero is neutral, beyond-scale is full colour and flagged, null is grey no-data', () => {
    expect(colourFor(0, scale)).toEqual({ colour: ZERO_COLOUR, beyondScale: false })
    expect(colourFor(0.03, scale).beyondScale).toBe(false)
    const beyond = colourFor(0.5, scale)
    expect(beyond.beyondScale).toBe(true)
    expect(beyond.colour).toBe(colourFor(0.03, scale).colour)
    expect(colourFor(null, scale)).toEqual({ colour: NO_DATA_COLOUR, beyondScale: false })
  })
  it('signs the numbers', () => {
    expect(signedPercent(0.0123)).toBe('+1.23%')
    expect(signedPercent(-0.005)).toBe('-0.50%')
    expect(signedPercent(0)).toBe('0.00%')
    expect(signedPercent(null)).toBe('no data')
  })
})

describe('heatmap screen', () => {
  it('each of the eight buttons changes the title and the colours', () => {
    render(<App snapshot={snapshot} />)
    const seenTitles = new Set<string>()
    const seenColours = new Set<string>()
    const group = within(screen.getByRole('group', { name: 'Period' }))
    for (const p of PERIOD_KEYS) {
      fireEvent.click(group.getByRole('button', { name: p }))
      // The title is the map's accessible name now (it is no longer a visible heading).
      const title = screen.getByRole('figure').getAttribute('aria-label')
      expect(title).toBe(mapTitle(p))
      expect(screen.getByRole('figure', { name: mapTitle(p) })).toBeTruthy()
      seenTitles.add(title!)
      const colours = chartTree().flatMap((s) => s.children.map((l) => l.itemStyle.color))
      seenColours.add(colours.join())
      const expected = buildTree(snapshot, p).flatMap((s) => s.children.map((l) => l.itemStyle.color))
      expect(colours).toEqual(expected)
    }
    expect(seenTitles.size).toBe(8)
    expect(seenColours.size).toBe(8)
  })

  it('finds the smallest company by keyboard alone and shows its signed change', () => {
    render(<App snapshot={snapshot} />)
    const smallest = [...snapshot.companies].sort((a, b) => a.share - b.share)[0]
    const box = screen.getByLabelText('Find a company (ticker or name)')
    fireEvent.change(box, { target: { value: smallest.name } })
    const results = within(screen.getByTestId('search-results'))
    const row = results.getByRole('button')
    expect(row.textContent).toContain(smallest.ticker)
    expect(row.textContent).toContain(signedPercent(smallest.changes['1D']))
    fireEvent.keyDown(box, { key: 'Enter' })
    const details = within(screen.getByTestId('details'))
    expect(details.getByRole('heading').textContent).toContain(smallest.ticker)
    for (const p of PERIOD_KEYS) expect(details.getAllByRole('cell').map((c) => c.textContent)).toContain(signedPercent(smallest.changes[p]))
  })

  it('shows no data as text, the sample banner only for sample data, and the notes', () => {
    const { unmount } = render(<App snapshot={snapshot} />)
    expect(screen.queryByTestId('sample-banner')).toBeNull()
    expect(screen.getByTestId('note')).toBeTruthy()
    expect(screen.getByTestId('map-dates').textContent).toContain(snapshot.marketDay)
    expect(screen.getByTestId('map-dates').textContent).toContain(`starts from ${snapshot.periodStarts['1D']}`)
    // The visible caption only exists on 5Y and 10Y (the full sentence stays in "Learn more" all the time).
    expect(screen.getByTestId('members-note').textContent).toContain("today's members")
    expect(screen.queryByTestId('members-caption')).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '10Y' }))
    expect(screen.getByTestId('members-caption').textContent).toContain("today's index members")
    expect(screen.getAllByText('no data').length).toBeGreaterThan(0)
    // The words "no data" are in the company's own Change cell, not only in the legend.
    const missing = snapshot.companies.find((c) => c.changes['10Y'] === null)!
    expect(missing).toBeTruthy()
    fireEvent.click(screen.getByText(/^All companies/))
    const row = within(screen.getByTestId('company-list')).getAllByRole('row').find((r) => r.textContent!.startsWith(missing.ticker))!
    expect(within(row).getAllByRole('cell').at(-1)!.textContent).toBe('no data')
    unmount()
    render(<App snapshot={snapshot} isSample />)
    expect(screen.getByTestId('sample-banner').textContent).toBe('SAMPLE DATA - not real figures')
  })

  it('zooms to one sector and the list sorts by weight, change and name', () => {
    render(<App snapshot={snapshot} />)
    const sector = screen.getByLabelText('Sector') as HTMLSelectElement
    fireEvent.change(sector, { target: { value: 'Utilities' } })
    expect(chartTree().map((s) => s.name)).toEqual(['Utilities'])
    fireEvent.change(sector, { target: { value: '' } })
    expect(chartTree().length).toBeGreaterThan(5)
    const first = () => within(screen.getByTestId('company-list')).getAllByRole('row')[1].textContent
    const top = [...snapshot.companies].sort((a, b) => b.share - a.share)[0]
    expect(first()).toContain(top.ticker)
    const heading = (name: RegExp) => screen.getByRole('columnheader', { name })
    fireEvent.click(within(heading(/^Company/)).getByRole('button'))
    expect(first()).toContain([...snapshot.companies].sort((a, b) => a.name.localeCompare(b.name))[0].name)
    fireEvent.click(within(heading(/^Change/)).getByRole('button'))
    expect(first()).toContain(sortCompanies(snapshot.companies, 'change', true, '1D')[0].ticker)
  })

  it('search finds by ticker or name, any size', () => {
    expect(searchCompanies(snapshot.companies, 'sample company 44')[0].name).toBe('Sample Company 44')
    expect(searchCompanies(snapshot.companies, '')).toEqual([])
  })
})

describe('review fixes', () => {
  it('shows 0.00% only for exactly zero; tiny moves keep their sign', () => {
    for (const f of [signedPercent, shortPercent]) {
      expect(f(0)).toBe('0.00%')
      expect(f(-0)).toBe('0.00%')
      expect(f(0.00001)).toBe('+<0.01%')
      expect(f(-0.00001)).toBe('-<0.01%')
      expect(f(0.00004999)).toBe('+<0.01%')
      expect(f(-0.0001)).toBe('-0.01%')
      expect(f(0.0001)).toBe('+0.01%')
    }
  })

  it('says "no data" in words for a missing company change, in both texts, and a tiny box hides it instead of overflowing', () => {
    expect(signedPercent(null)).toBe('no data')
    expect(shortPercent(null)).toBe('no data')
    // 'no data' is wider than '+1.23%', so a box that fits the number may be too small for the words: then no label is drawn.
    const fits = labelFontSize(60, 40, 'AB', 0.0123)
    expect(fits).toBeGreaterThan(0)
    expect(labelFontSize(60, 40, 'AB', null)).toBeLessThanOrEqual(fits)
    expect(labelFontSize(30, 40, 'AB', null)).toBe(0)
    // Whatever font size is chosen, the text (7 characters at 0.68 em each) stays inside the box width.
    for (const w of [20, 40, 60, 90, 140]) {
      const size = labelFontSize(w, 80, 'AB', null)
      if (size > 0) expect(7 * 0.68 * size).toBeLessThanOrEqual(w - 6)
    }
  })

  it('labels the share precisely (rescaled to 100, from the fund weights) and never calls it the fund weight', () => {
    render(<App snapshot={snapshot} />)
    const label = `Share of the S&P 500 (from SPY fund weights, as of ${snapshot.weightsAsOf}; sums to 100%)`
    const shareHeading = screen.getByRole('columnheader', { name: /^Share/ })
    expect(shareHeading.getAttribute('title')).toBe(label)
    expect(screen.queryByRole('columnheader', { name: /weight/i })).toBeNull()
    fireEvent.change(screen.getByLabelText('Find a company (ticker or name)'), { target: { value: snapshot.companies[0].ticker } })
    fireEvent.keyDown(screen.getByLabelText('Find a company (ticker or name)'), { key: 'Enter' })
    // The details row shows the short word "Share"; the full wording is on the Share heading and in "Learn more".
    expect(screen.getByTestId('details').textContent).toMatch(/Share \d/)
    expect(screen.getByTestId('details').textContent).not.toContain('SPY fund weight')
    expect(screen.getByText('Learn more: how to read this map').closest('details')!.textContent).toContain(label.charAt(0).toLowerCase() + label.slice(1))
    expect(document.body.textContent).toContain(`the company's share of the S&P 500 (from SPY fund weights, as of ${snapshot.weightsAsOf}; sums to 100%)`)
    expect(document.body.textContent).not.toContain('SPY fund weight, as of')
    expect(snapshot.companies.reduce((a, c) => a + c.share, 0)).toBeCloseTo(100, 3)
  })

  it('shows the company that was just picked even when a hover is still active', () => {
    // The stand-in chart cannot hover; this drives the real screen with a chart stand-in that reports a hover.
    render(<App snapshot={snapshot} />)
    const a = snapshot.companies[0]
    const b = snapshot.companies[1]
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(a.ticker)
    const box = screen.getByLabelText('Find a company (ticker or name)')
    fireEvent.change(box, { target: { value: b.ticker } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(b.ticker)
    // The list works the same way.
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    // Buttons inside the table's heading row sort; take one from a body row.
    const row = within(within(screen.getByTestId('company-list')).getAllByRole('row')[3]).getByRole('button')
    fireEvent.click(row)
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(row.textContent!.split(' ')[0])
  })

  it('keeps sample losses within -100% and still has gains beyond the colour scale', () => {
    for (const c of snapshot.companies) for (const p of PERIOD_KEYS) if (c.changes[p] !== null) expect(c.changes[p]!).toBeGreaterThanOrEqual(-1)
    expect(snapshot.companies.some((c) => c.changes['10Y']! > COLOUR_SCALE['10Y'])).toBe(true)
  })

  it('has readable text colours for gains and losses in the list (at least 4.5 to 1)', () => {
    const css = readFileSync('src/style.css', 'utf8')
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const named = (name: string) => new RegExp(`${name}: (#[0-9a-f]{6})`).exec(css)![1]
    // The list sits on the white panel colour; the page behind it has its own colour.
    for (const name of ['--gain', '--loss']) {
      for (const ground of ['--bg', '--surface']) expect(ratio(named(name), named(ground))).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('heatmap redesign (row 2, legend, drop-down, sorting, search, caption)', () => {
  const periodGroup = () => within(screen.getByRole('group', { name: 'Period' }))
  const insideDisclosure = (el: Element) => el.closest('details') !== null

  it('the headline shows the market close, the weekday and day, and "not live" outside every heading and disclosure, and the period start follows the period', () => {
    render(<App snapshot={snapshot} />)
    const seen = new Set<string>()
    for (const p of PERIOD_KEYS) {
      fireEvent.click(periodGroup().getByRole('button', { name: p }))
      const row = screen.getByTestId('map-asof')
      expect(insideDisclosure(row)).toBe(false)
      expect(row.closest('h1, h2, h3, h4, summary')).toBeNull()
      expect(row.querySelector('h1, h2, h3, h4')).toBeNull()
      expect(row.textContent).toContain('US market close')
      expect(row.textContent).toContain(formatDayWithWeekday(snapshot.marketDay))
      expect(row.textContent).toMatch(/US market close · (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2} \d{4} · not live/)
      expect(row.textContent).toContain('not live')
      const what = screen.getByTestId('map-what').textContent!
      expect(what).toContain('price change, from ' + formatDayWithWeekday(snapshot.periodStarts[p] ?? 'n/a'))
      // "Box size = share of the index" moved to the line under the map's colour key
      const key = screen.getByTestId('map-key-note')
      expect(insideDisclosure(key)).toBe(false)
      expect(key.textContent).toContain('Box size = share of the index')
      expect(key.textContent).toContain('colour = ')
      seen.add(what)
    }
    expect(seen.size).toBe(8)
  })

  it('the legend has seven numbered steps whose colours are the map colour function at those values', () => {
    render(<App snapshot={snapshot} />)
    for (const p of PERIOD_KEYS) {
      fireEvent.click(periodGroup().getByRole('button', { name: p }))
      const legend = screen.getByTestId('legend')
      const steps = [...legend.querySelectorAll('.step:not(.nodata)')]
      expect(steps).toHaveLength(7)
      const probe = document.createElement('i')
      steps.forEach((step, k) => {
        const change = Number(step.getAttribute('data-change'))
        expect(change).toBeCloseTo((-1 + (2 * k) / 6) * COLOUR_SCALE[p], 12)
        probe.style.background = colourFor(change, COLOUR_SCALE[p]).colour
        expect((step.querySelector('i') as HTMLElement).style.background).toBe(probe.style.background)
        expect(step.textContent).toMatch(/^[+-]?\d+(\.\d)?%$/)
      })
      expect(legend.textContent).toContain('no data')
      expect(legend.getAttribute('aria-label')).toContain(p === '1D' ? '1-day' : p === '10Y' ? '10-year' : '-')
    }
    expect(legendLabel(-0.03)).toBe('-3%')
    fireEvent.click(periodGroup().getByRole('button', { name: '1D' }))
    expect([...screen.getByTestId('legend').querySelectorAll('.step:not(.nodata)')].map((s) => s.textContent)).toEqual(['-3%', '-2%', '-1%', '0%', '+1%', '+2%', '+3%'])
  })

  it('the members caption is outside every disclosure on 5Y and 10Y and absent on the other periods', () => {
    render(<App snapshot={snapshot} />)
    for (const p of PERIOD_KEYS) {
      fireEvent.click(periodGroup().getByRole('button', { name: p }))
      const caption = screen.queryByTestId('members-caption')
      if (p === '5Y' || p === '10Y') {
        expect(caption).not.toBeNull()
        expect(insideDisclosure(caption!)).toBe(false)
        // repeated at the top of the company list
        expect(screen.getByText('All companies (' + snapshot.companies.length + ')').closest('details')!.textContent).toContain("today's index members")
      } else expect(caption).toBeNull()
    }
  })

  it('the drop-down zooms, "All sectors" restores, and a zoom started from the map shows in the drop-down', () => {
    render(<App snapshot={snapshot} />)
    const sector = screen.getByLabelText('Sector') as HTMLSelectElement
    expect(sector.value).toBe('')
    fireEvent.change(sector, { target: { value: 'Utilities' } })
    expect(chartTree().map((s) => s.name)).toEqual(['Utilities'])
    fireEvent.change(sector, { target: { value: '' } })
    expect(chartTree().length).toBeGreaterThan(5)
    fireEvent.click(screen.getByTestId('sector-Energy'))
    expect(sector.value).toBe('Energy')
    expect(chartTree().map((s) => s.name)).toEqual(['Energy'])
  })

  it('each column heading sorts, flips and sets aria-sort', () => {
    render(<App snapshot={snapshot} />)
    const head = (name: RegExp) => screen.getByRole('columnheader', { name })
    const first = () => within(screen.getByTestId('company-list')).getAllByRole('row')[1].textContent!
    expect(head(/^Share/).getAttribute('aria-sort')).toBe('descending')
    expect(head(/^Company/).getAttribute('aria-sort')).toBeNull()
    fireEvent.click(within(head(/^Share/)).getByRole('button'))
    expect(head(/^Share/).getAttribute('aria-sort')).toBe('ascending')
    expect(first()).toContain([...snapshot.companies].sort((a, b) => a.share - b.share)[0].ticker)
    fireEvent.click(within(head(/^Company/)).getByRole('button'))
    expect(head(/^Company/).getAttribute('aria-sort')).toBe('ascending')
    expect(head(/^Share/).getAttribute('aria-sort')).toBeNull()
    fireEvent.click(within(head(/^Company/)).getByRole('button'))
    expect(head(/^Company/).getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(within(head(/^Change/)).getByRole('button'))
    expect(head(/^Change/).getAttribute('aria-sort')).toBe('descending')
    expect(first()).toContain(sortCompanies(snapshot.companies, 'change', true, '1D')[0].ticker)
  })

  it('search finds a company of another sector while the map is zoomed', () => {
    render(<App snapshot={snapshot} />)
    const sectorOf = (t: string) => snapshot.companies.find((c) => c.ticker === t)!.sector
    const other = snapshot.companies.find((c) => c.sector !== 'Utilities')!
    fireEvent.change(screen.getByLabelText('Sector'), { target: { value: 'Utilities' } })
    expect(sectorOf(other.ticker)).not.toBe('Utilities')
    fireEvent.change(screen.getByLabelText('Find a company (ticker or name)'), { target: { value: other.ticker } })
    expect(within(screen.getByTestId('search-results')).getAllByRole('button')[0].textContent).toContain(other.ticker)
  })

  it('shows at most 8 search results with a "more" line, and Escape closes the list and keeps focus in the box', () => {
    render(<App snapshot={snapshot} />)
    const box = screen.getByLabelText('Find a company (ticker or name)') as HTMLInputElement
    fireEvent.change(box, { target: { value: 'Sample' } })
    const results = screen.getByTestId('search-results')
    expect(within(results).getAllByRole('button')).toHaveLength(8)
    expect(results.textContent).toMatch(/and \d+ more/)
    within(results).getAllByRole('button')[0].focus()
    fireEvent.keyDown(within(results).getAllByRole('button')[0], { key: 'Escape' })
    expect(screen.queryByTestId('search-results')).toBeNull()
    expect(document.activeElement).toBe(box)
    fireEvent.change(box, { target: { value: 'Sample C' } })
    expect(screen.getByTestId('search-results')).toBeTruthy()
  })

  it('the legend text and the list heading name the selected period', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.click(periodGroup().getByRole('button', { name: '3M' }))
    expect(screen.getByTestId('legend').getAttribute('aria-label')).toContain('3-month')
    expect(screen.getByRole('columnheader', { name: /^Change \(3M\)/ })).toBeTruthy()
  })

  it('keeps the long explanations and the full list closed behind disclosures, and no heading shows the map title', () => {
    const { container } = render(<App snapshot={snapshot} />)
    const details = [...container.querySelectorAll('details')]
    expect(details.map((d) => d.querySelector('summary')!.textContent)).toEqual([`All companies (${snapshot.companies.length})`, 'Learn more: how to read this map'])
    for (const d of details) expect(d.open).toBe(false)
    fireEvent.click(screen.getByText('Learn more: how to read this map'))
    expect(details[1].open).toBe(true)
    expect(screen.queryByRole('heading', { name: /Performance/ })).toBeNull()
  })

  it('Enter picks the first match only while the list is open; a later result click picks that result and keeps focus in the box', () => {
    render(<App snapshot={snapshot} />)
    const box = screen.getByLabelText('Find a company (ticker or name)') as HTMLInputElement
    fireEvent.change(box, { target: { value: 'Sample C' } })
    const buttons = within(screen.getByTestId('search-results')).getAllByRole('button')
    expect(buttons.length).toBeGreaterThan(1)
    // Escape closes the list; Enter afterwards picks nothing.
    fireEvent.keyDown(box, { key: 'Escape' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(screen.getByTestId('details')).queryByRole('heading')).toBeNull()
    // Typing reopens it; a non-first result is picked by its button, and focus returns to the box.
    fireEvent.change(box, { target: { value: 'Sample Co' } })
    const again = within(screen.getByTestId('search-results')).getAllByRole('button')
    const target = searchCompanies(snapshot.companies, 'Sample Co')[1]
    expect(again[1].textContent).toContain(target.ticker)
    again[1].focus()
    fireEvent.click(again[1])
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(target.ticker)
    expect(screen.queryByTestId('search-results')).toBeNull()
    expect(document.activeElement).toBe(box)
  })

  it('a picked company wins over hover in either order, including after a period change', () => {
    render(<App snapshot={snapshot} />)
    const [a, b] = snapshot.companies
    const heading = () => within(screen.getByTestId('details')).getByRole('heading').textContent
    const box = screen.getByLabelText('Find a company (ticker or name)')
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    expect(heading()).toContain(a.ticker)
    fireEvent.change(box, { target: { value: b.ticker } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(heading()).toContain(b.ticker)
    // Hover A after picking B: B stays, in the details and in the live region.
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    expect(heading()).toContain(b.ticker)
    expect(screen.getByTestId('details').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByTestId('details').textContent).not.toContain(a.name)
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '1M' }))
    expect(heading()).toContain(b.ticker)
  })

  it('announces the search result count, and closes the list when focus leaves the search area', () => {
    render(<App snapshot={snapshot} />)
    const box = screen.getByLabelText('Find a company (ticker or name)')
    const status = screen.getByTestId('search-status')
    expect(status.textContent).toBe('')
    fireEvent.change(box, { target: { value: snapshot.companies[0].ticker } })
    expect(status.textContent).toMatch(/^\d+ compan(y|ies) found\.$/)
    expect(status.getAttribute('aria-live')).toBe('polite')
    fireEvent.change(box, { target: { value: 'zzzzqq' } })
    expect(status.textContent).toBe('No companies found.')
    fireEvent.change(box, { target: { value: 'Sample' } })
    expect(screen.getByTestId('search-results')).toBeTruthy()
    // Focus moves to a control outside the search area.
    fireEvent.blur(box, { relatedTarget: screen.getByLabelText('Sector') })
    expect(screen.queryByTestId('search-results')).toBeNull()
    // Focus moving to a result inside the area keeps it open.
    fireEvent.change(box, { target: { value: 'Sample C' } })
    fireEvent.blur(box, { relatedTarget: within(screen.getByTestId('search-results')).getAllByRole('button')[0] })
    expect(screen.getByTestId('search-results')).toBeTruthy()
  })

  it('keeps the search and drop-down borders at 3 to 1 or more on the page and on white', () => {
    const css = readFileSync('src/style.css', 'utf8')
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    const named = (name: string) => new RegExp(`${name}: (#[0-9a-f]{6})`).exec(css)![1]
    for (const ground of ['--bg', '--surface']) expect(ratio(named('--line-strong'), named(ground))).toBeGreaterThanOrEqual(3)
  })

  it('keeps the company name in the list rows on a phone (it wraps under the ticker, not hidden)', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).not.toMatch(/\.name\s*\{\s*display:\s*none/)
    expect(css).not.toMatch(/,\s*\.name\s*\{\s*display:\s*none/)
    render(<App snapshot={snapshot} />)
    fireEvent.click(screen.getByText(/^All companies/))
    const c = snapshot.companies[0]
    expect(screen.getByRole('button', { name: new RegExp(`${c.ticker}.*${c.name}`) })).toBeTruthy()
  })

  it('shows the eight changes in one real table of eight headed rows, at a computer and at a phone width', () => {
    const pick = (box = screen.getByLabelText('Find a company (ticker or name)')) => {
      fireEvent.change(box, { target: { value: snapshot.companies[0].ticker } })
      fireEvent.keyDown(box, { key: 'Enter' })
    }
    const check = () => {
      const details = within(screen.getByTestId('details'))
      expect(details.getAllByRole('table')).toHaveLength(1)
      expect(details.getAllByRole('rowheader').map((h) => h.textContent)).toEqual([...PERIOD_KEYS])
      expect(details.getAllByRole('cell').map((c) => c.textContent)).toEqual(PERIOD_KEYS.map((p) => signedPercent(snapshot.companies[0].changes[p])))
    }
    const wide = window.innerWidth
    render(<App snapshot={snapshot} />)
    pick()
    check()
    cleanup()
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    try {
      render(<App snapshot={snapshot} />)
      pick()
      check()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true })
    }
  })

  it('shows the same eight signed changes whether a company is picked by tapping its box, by the search (keyboard Enter) or by a search result button', () => {
    const company = snapshot.companies[2]
    const expected = PERIOD_KEYS.map((p) => signedPercent(company.changes[p]))
    const cells = () => within(screen.getByTestId('details')).getAllByRole('cell').map((c) => c.textContent)
    const box = () => screen.getByLabelText('Find a company (ticker or name)')
    render(<App snapshot={snapshot} />)
    fireEvent.click(screen.getByTestId('hover-' + company.ticker)) // the stand-in for a tap on the box
    expect(cells()).toEqual(expected)
    cleanup()
    render(<App snapshot={snapshot} />)
    fireEvent.change(box(), { target: { value: company.ticker } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(cells()).toEqual(expected)
    cleanup()
    render(<App snapshot={snapshot} />)
    fireEvent.change(box(), { target: { value: company.ticker } })
    fireEvent.click(within(screen.getByTestId('search-results')).getAllByRole('button')[0])
    expect(cells()).toEqual(expected)
    // the selected period is marked in the table and the large figure is that period's change
    fireEvent.click(periodGroup().getByRole('button', { name: '3M' }))
    const current = within(screen.getByTestId('details')).getAllByRole('row').filter((r) => r.getAttribute('aria-current') === 'true')
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toContain('3M')
    expect(screen.getByTestId('details').querySelector('.details-big-number')!.textContent).toBe(signedPercent(company.changes['3M']))
  })

  it('draws the key strip with the map colour function: each step is the colour of a box at that change, and the ends are the full colours', () => {
    render(<App snapshot={snapshot} />)
    for (const p of PERIOD_KEYS) {
      fireEvent.click(periodGroup().getByRole('button', { name: p }))
      const scale = COLOUR_SCALE[p]
      const tile = (change: number) => colourFor(change, scale).colour
      const probe = document.createElement('i')
      const rgb = (c: string) => {
        probe.style.background = c
        return probe.style.background
      }
      const steps = [...screen.getByTestId('legend').querySelectorAll('.step:not(.nodata)')].map((st) => (st.querySelector('i') as HTMLElement).style.background)
      expect(steps).toHaveLength(7)
      expect(new Set(steps).size).toBe(7)
      // the boxes of the map itself: a box at or beyond the scale has the end colour, a box with exactly zero has the middle one
      for (const leaf of chartTree().flatMap((sec) => sec.children)) {
        const c = leaf.info.change
        if (c === null) continue
        if (c >= scale) expect(rgb(leaf.itemStyle.color)).toBe(steps[6])
        if (c <= -scale) expect(rgb(leaf.itemStyle.color)).toBe(steps[0])
        if (c === 0) expect(rgb(leaf.itemStyle.color)).toBe(steps[3])
      }
      expect(steps[6]).toBe(rgb(tile(scale)))
      expect(steps[0]).toBe(rgb(tile(-scale)))
      expect((screen.getByTestId('legend').querySelector('.nodata i') as HTMLElement).style.background).toBe(rgb(NO_DATA_COLOUR))
    }
  })

  it('brings the details row into view only after it has been drawn with the picked company (real check: the browser)', async () => {
    // jsdom has no layout and cannot scroll, so this only proves the ORDER: the call comes after the row shows the company.
    // That the whole row really ends above the fixed note at 800x600 and 720x500 is checked in a real browser.
    const seen: string[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent ?? '')
    }
    try {
      render(<App snapshot={snapshot} />)
      const company = snapshot.companies[3]
      const box = screen.getByLabelText('Find a company (ticker or name)')
      fireEvent.change(box, { target: { value: company.ticker } })
      fireEvent.keyDown(box, { key: 'Enter' })
      expect(seen).toHaveLength(0) // not at the moment of the pick, before React has drawn the new row
      await waitFor(() => expect(seen.length).toBeGreaterThan(0))
      expect(seen.every((t) => t.includes(company.ticker))).toBe(true)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})
