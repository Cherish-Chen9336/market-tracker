import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PERIOD_KEYS } from '../scripts/periods.ts'
import type { Snapshot, SnapshotCompany } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { formatDayWithWeekday } from '../src/format.ts'
import { COLOUR_SCALE, NO_DATA_COLOUR, ZERO_COLOUR, colourFor, mapTitle, shortPercent, signedPercent } from '../src/heatmap/colors.ts'
import { legendLabel } from '../src/heatmap/HeatmapScreen.tsx'
import { browseRows as browseOrder } from '../src/heatmap/BrowsePanel.tsx'
import { buildTree, labelFontSize, largestMoves, searchCompanies, sortCompanies } from '../src/heatmap/model.ts'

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

// "Search or browse": the field that opens the panel, the panel's typing field, its rows, and a short way to pick a company by typing.
const trigger = () => screen.getByRole('button', { name: 'Search or browse' })
const openBrowse = () => {
  fireEvent.click(trigger())
  return screen.getByTestId('browse-panel')
}
const browseBox = () => screen.getByLabelText('Find a company (ticker or name)') as HTMLInputElement
const browseRows = () => within(screen.getByTestId('browse-list')).queryAllByRole('button')
const rowTicker = (row: HTMLElement) => row.querySelector('.b-ticker')!.textContent
/** What is drawn: the text without the words that are only for a screen reader. */
const visibleText = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((n) => n.remove())
  return copy.textContent
}
const pickBySearch = (text: string) => {
  openBrowse()
  fireEvent.change(browseBox(), { target: { value: text } })
  fireEvent.keyDown(browseBox(), { key: 'Enter' })
}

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
    // The keyboard route: Down arrow on the field opens the panel, the typing field takes the name, Enter picks the first row.
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' })
    const box = browseBox()
    fireEvent.change(box, { target: { value: smallest.name } })
    const row = browseRows()[0]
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
    // The words "no data" are in the company's own row, not only in the legend.
    const missing = snapshot.companies.find((c) => c.changes['10Y'] === null)!
    expect(missing).toBeTruthy()
    openBrowse()
    const row = browseRows().find((r) => rowTicker(r) === missing.ticker)!
    expect(visibleText(row.querySelector('.b-change')!)).toBe('no data')
    unmount()
    render(<App snapshot={snapshot} isSample />)
    expect(screen.getByTestId('sample-banner').textContent).toBe('SAMPLE DATA - not real figures')
  })

  it('zooms to one sector and the browse panel sorts by share, change and name', () => {
    render(<App snapshot={snapshot} />)
    const sector = screen.getByLabelText('Sector') as HTMLSelectElement
    fireEvent.change(sector, { target: { value: 'Utilities' } })
    expect(chartTree().map((s) => s.name)).toEqual(['Utilities'])
    fireEvent.change(sector, { target: { value: '' } })
    expect(chartTree().length).toBeGreaterThan(5)
    openBrowse()
    const first = () => rowTicker(browseRows()[0])
    const top = [...snapshot.companies].sort((a, b) => b.share - a.share)[0]
    expect(first()).toBe(top.ticker)
    const sort = (name: RegExp) => within(screen.getByRole('group', { name: 'Sort by' })).getByRole('button', { name })
    fireEvent.click(sort(/^A to Z/))
    expect(browseRows()[0].textContent).toContain([...snapshot.companies].sort((a, b) => a.name.localeCompare(b.name))[0].name)
    fireEvent.click(sort(/^Change/))
    expect(first()).toBe(sortCompanies(snapshot.companies, 'change', true, '1D')[0].ticker)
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
    openBrowse()
    const shareChoice = within(screen.getByRole('group', { name: 'Sort by' })).getByRole('button', { name: /^Share/ })
    expect(shareChoice.getAttribute('title')).toBe(label)
    expect(screen.queryByRole('button', { name: /weight/i })).toBeNull()
    fireEvent.change(browseBox(), { target: { value: snapshot.companies[0].ticker } })
    fireEvent.keyDown(browseBox(), { key: 'Enter' })
    // The details row shows the short word "Share"; the full wording is on the Share sort choice and in "Learn more".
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
    pickBySearch(b.ticker)
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(b.ticker)
    // The browse panel's rows work the same way.
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    openBrowse()
    const row = browseRows()[3]
    fireEvent.click(row)
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(rowTicker(row))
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
        // repeated at the top of the browse panel
        openBrowse()
        expect(screen.getByTestId('browse-members').textContent).toContain("today's index members")
        fireEvent.keyDown(screen.getByTestId('browse-panel'), { key: 'Escape' })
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

  it('each sort choice orders, reverses on a second press and reports its state', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    const choice = (name: RegExp) => within(screen.getByRole('group', { name: 'Sort by' })).getByRole('button', { name })
    const tickers = () => browseRows().map(rowTicker)
    const by = (key: 'share' | 'change' | 'name', desc: boolean) => sortCompanies(snapshot.companies, key, desc, '1D').map((c) => c.ticker)
    // starts on Share, largest first
    expect(choice(/^Share/).getAttribute('aria-pressed')).toBe('true')
    expect(choice(/^Share/).textContent).toContain('high to low')
    expect(choice(/^A to Z/).getAttribute('aria-pressed')).toBe('false')
    expect(tickers()).toEqual(by('share', true))
    fireEvent.click(choice(/^Share/))
    expect(choice(/^Share/).textContent).toContain('low to high')
    expect(tickers()).toEqual(by('share', false))
    fireEvent.click(choice(/^A to Z/))
    expect(choice(/^A to Z/).getAttribute('aria-pressed')).toBe('true')
    expect(choice(/^Share/).getAttribute('aria-pressed')).toBe('false')
    expect(tickers()).toEqual(by('name', false))
    fireEvent.click(choice(/^A to Z/))
    expect(choice(/^A to Z/).textContent).toContain('Z to A')
    expect(tickers()).toEqual(by('name', true))
    fireEvent.click(choice(/^Change/))
    expect(choice(/^Change/).getAttribute('aria-pressed')).toBe('true')
    expect(tickers()).toEqual(by('change', true))
    fireEvent.click(choice(/^Change/))
    expect(tickers()).toEqual(by('change', false))
  })

  it('search finds a company of another sector while the map is zoomed', () => {
    render(<App snapshot={snapshot} />)
    const sectorOf = (t: string) => snapshot.companies.find((c) => c.ticker === t)!.sector
    const other = snapshot.companies.find((c) => c.sector !== 'Utilities')!
    fireEvent.change(screen.getByLabelText('Sector'), { target: { value: 'Utilities' } })
    expect(sectorOf(other.ticker)).not.toBe('Utilities')
    openBrowse()
    // with nothing typed the panel lists every company of the snapshot, whatever the map is zoomed to
    expect(browseRows()).toHaveLength(snapshot.companies.length)
    fireEvent.change(browseBox(), { target: { value: other.ticker } })
    expect(rowTicker(browseRows()[0])).toBe(other.ticker)
  })

  it('lists every match (no cap, no "more" line); Escape closes the panel and returns focus to the field', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: 'Sample' } })
    expect(browseRows()).toHaveLength(snapshot.companies.filter((c) => c.name.toLowerCase().includes('sample') || c.ticker.toLowerCase().includes('sample')).length)
    expect(screen.getByTestId('browse-list').textContent).not.toMatch(/and \d+ more/)
    browseRows()[0].focus()
    fireEvent.keyDown(browseRows()[0], { key: 'Escape' })
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    // typing was dropped with the panel; opening again starts from the full list
    openBrowse()
    expect(browseBox().value).toBe('')
    expect(browseRows()).toHaveLength(snapshot.companies.length)
  })

  it('the legend text and the panel\'s sort choice name the selected period', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.click(periodGroup().getByRole('button', { name: '3M' }))
    expect(screen.getByTestId('legend').getAttribute('aria-label')).toContain('3-month')
    openBrowse()
    expect(within(screen.getByRole('group', { name: 'Sort by' })).getByRole('button', { name: /^Change \(3M\)/ })).toBeTruthy()
  })

  it('keeps the long explanation closed behind a disclosure, the company table gone, and no heading shows the map title', () => {
    const { container } = render(<App snapshot={snapshot} />)
    const details = [...container.querySelectorAll('details')]
    expect(details.map((d) => d.querySelector('summary')!.textContent)).toEqual(['Learn more: how to read this map'])
    for (const d of details) expect(d.open).toBe(false)
    fireEvent.click(screen.getByText('Learn more: how to read this map'))
    expect(details[0].open).toBe(true)
    // the table and its heading are gone from the page
    expect(container.querySelector('table[data-testid="company-list"]')).toBeNull()
    expect(screen.queryByText(/^All companies/)).toBeNull()
    expect(screen.queryByRole('columnheader')).toBeNull()
    expect(container.querySelectorAll('.all-companies')).toHaveLength(0)
    expect(screen.queryByRole('heading', { name: /Performance/ })).toBeNull()
  })

  it('Enter picks the first row of a typed search; a later row click picks that row; focus returns to the field after either', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: 'Sample C' } })
    expect(browseRows().length).toBeGreaterThan(1)
    // Enter with nothing typed picks nothing (it would otherwise pick the largest company by accident)
    fireEvent.change(browseBox(), { target: { value: '' } })
    fireEvent.keyDown(browseBox(), { key: 'Enter' })
    expect(within(screen.getByTestId('details')).queryByRole('heading')).toBeNull()
    expect(screen.getByTestId('browse-panel')).toBeTruthy()
    // Escape closes it; nothing is picked.
    fireEvent.keyDown(browseBox(), { key: 'Escape' })
    expect(within(screen.getByTestId('details')).queryByRole('heading')).toBeNull()
    // A non-first row is picked by its button, and focus returns to the "Search or browse" field.
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: 'Sample Co' } })
    const again = browseRows()
    const target = browseOrder(snapshot.companies, 'Sample Co', 'share', true, '1D')[1]
    expect(rowTicker(again[1])).toBe(target.ticker)
    again[1].focus()
    fireEvent.click(again[1])
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(target.ticker)
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    // Enter on a typed search picks the first row and closes the panel
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: snapshot.companies[5].ticker } })
    fireEvent.keyDown(browseBox(), { key: 'Enter' })
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(snapshot.companies[5].ticker)
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('a picked company wins over hover in either order, including after a period change', () => {
    render(<App snapshot={snapshot} />)
    const [a, b] = snapshot.companies
    const heading = () => within(screen.getByTestId('details')).getByRole('heading').textContent
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    expect(heading()).toContain(a.ticker)
    pickBySearch(b.ticker)
    expect(heading()).toContain(b.ticker)
    // Hover A after picking B: B stays, in the details and in the live region.
    fireEvent.click(screen.getByTestId('hover-' + a.ticker))
    expect(heading()).toContain(b.ticker)
    expect(screen.getByTestId('details').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByTestId('details').textContent).not.toContain(a.name)
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '1M' }))
    expect(heading()).toContain(b.ticker)
  })

  it('announces the count once per change in a status line, and a press outside the panel closes it on a computer', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    const status = screen.getByTestId('search-status')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.textContent).toBe(`${snapshot.companies.length} companies listed.`)
    fireEvent.change(browseBox(), { target: { value: snapshot.companies[0].ticker } })
    expect(status.textContent).toMatch(/^\d+ compan(y|ies) found\.$/)
    fireEvent.change(browseBox(), { target: { value: 'zzzzqq' } })
    expect(status.textContent).toBe('No companies found.')
    expect(screen.getByTestId('browse-list').textContent).toContain('No company found.')
    // the same text twice in a row is not a new announcement: re-rendering with the same count leaves the text as it was
    fireEvent.change(browseBox(), { target: { value: 'zzzzqx' } })
    expect(status.textContent).toBe('No companies found.')
    fireEvent.change(browseBox(), { target: { value: 'Sample' } })
    expect(status.textContent).toBe(`${browseRows().length} companies found.`)
    // a click on the dimmed screen around the card closes it; nothing under it is pressed (jsdom is wide here)
    fireEvent.click(screen.getByTestId('browse-backdrop'))
    expect(screen.queryByTestId('browse-panel')).toBeNull()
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

  it('keeps the company name in the browse rows on a phone (it wraps under the ticker, the sector is read out but not drawn)', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).not.toMatch(/\.b-name\s*\{[^}]*display:\s*none/)
    expect(css).not.toMatch(/\.b-sector\s*\{[^}]*display:\s*none/)
    expect(css).toMatch(/\.b-sector\s*\{[^}]*clip-path:\s*inset\(50%\)/)
    render(<App snapshot={snapshot} />)
    openBrowse()
    const c = snapshot.companies[0]
    const row = screen.getByRole('button', { // (the test library's name routine drops the space inside a hidden-label span; Chrome's own tree is checked in a real browser)
    name: new RegExp(`^${c.ticker} ${c.name} ${c.sector} Index share\\s*${c.share.toFixed(2)}% Change over 1-day\\s*`) })
    expect(row).toBeTruthy()
  })

  it('shows the eight changes in one real table of eight headed rows, at a computer and at a phone width', () => {
    const pick = () => pickBySearch(snapshot.companies[0].ticker)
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

  it('shows the same eight signed changes whether a company is picked by tapping its box, by the search (keyboard Enter) or by a row of the browse panel', () => {
    const company = snapshot.companies[2]
    const expected = PERIOD_KEYS.map((p) => signedPercent(company.changes[p]))
    const cells = () => within(screen.getByTestId('details')).getAllByRole('cell').map((c) => c.textContent)
    render(<App snapshot={snapshot} />)
    fireEvent.click(screen.getByTestId('hover-' + company.ticker)) // the stand-in for a tap on the box
    expect(cells()).toEqual(expected)
    cleanup()
    render(<App snapshot={snapshot} />)
    pickBySearch(company.ticker) // typing, then the keyboard's Enter
    expect(cells()).toEqual(expected)
    cleanup()
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: company.ticker } })
    fireEvent.click(browseRows()[0]) // a row of the panel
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
      pickBySearch(company.ticker)
      expect(seen).toHaveLength(0) // not at the moment of the pick, before React has drawn the new row
      await waitFor(() => expect(seen.length).toBeGreaterThan(0))
      expect(seen.every((t) => t.includes(company.ticker))).toBe(true)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})

// ---------------------------------------------------------------------------------------------------------------------------------
// Step M3: "Search or browse" and the gains and losses panel
// ---------------------------------------------------------------------------------------------------------------------------------
const company = (ticker: string, share: number, change: number | null, name = ticker + ' Inc.'): SnapshotCompany => ({
  ticker,
  name,
  sector: 'Utilities',
  weight: share,
  share,
  price: null,
  changes: Object.fromEntries(PERIOD_KEYS.map((p) => [p, change])) as SnapshotCompany['changes'],
})

describe('largestMoves: the exact rules (a selection of existing changes, nothing worked out)', () => {
  const set = [
    company('UP1', 1, 0.05),
    company('UP2', 2, 0.01),
    company('DN1', 1, -0.05),
    company('DN2', 3, -0.01),
    company('ZERO', 9, 0),
    company('NODATA', 9, null),
  ]
  it('gains are changes above zero only, the biggest first; losses are below zero only, the biggest fall first', () => {
    const m = largestMoves(set, '1D', 5)
    expect(m.gains.map((c) => c.ticker)).toEqual(['UP1', 'UP2'])
    expect(m.losses.map((c) => c.ticker)).toEqual(['DN1', 'DN2'])
  })
  it('leaves out exactly zero and no data, and counts the no-data companies', () => {
    const m = largestMoves(set, '1D', 5)
    for (const t of ['ZERO', 'NODATA']) expect([...m.gains, ...m.losses].map((c) => c.ticker)).not.toContain(t)
    expect(m.noData).toBe(1)
  })
  it('orders equal changes by the larger share, then by ticker', () => {
    const ties = [company('B', 1, 0.02), company('A', 1, 0.02), company('C', 5, 0.02), company('Y', 2, -0.03), company('X', 2, -0.03), company('Z', 7, -0.03)]
    const m = largestMoves(ties, '1D', 5)
    expect(m.gains.map((c) => c.ticker)).toEqual(['C', 'A', 'B'])
    expect(m.losses.map((c) => c.ticker)).toEqual(['Z', 'X', 'Y'])
  })
  it('keeps at most `count` of each side, and uses the changes of the selected period', () => {
    const many = Array.from({ length: 8 }, (_, i) => company('G' + i, 1, 0.01 * (i + 1)))
    expect(largestMoves(many, '1D', 5).gains.map((c) => c.ticker)).toEqual(['G7', 'G6', 'G5', 'G4', 'G3'])
    expect(largestMoves(many, '1D', 3).gains).toHaveLength(3)
    const mixed = [{ ...company('M', 1, 0.5), changes: { ...company('M', 1, 0.5).changes, '1W': -0.2 } }]
    expect(largestMoves(mixed, '1D', 5).gains).toHaveLength(1)
    expect(largestMoves(mixed, '1W', 5).losses).toHaveLength(1)
    expect(largestMoves(mixed, '1W', 5).gains).toHaveLength(0)
  })
  it('only picks the very figures that are in the snapshot (no new number)', () => {
    for (const p of PERIOD_KEYS) {
      const m = largestMoves(snapshot.companies, p, 5)
      for (const c of [...m.gains, ...m.losses]) expect(snapshot.companies.find((x) => x.ticker === c.ticker)!.changes[p]).toBe(c.changes[p])
    }
  })
})

describe('the gains and losses panel on the screen', () => {
  const panel = () => within(screen.getByTestId('gains-losses'))
  it('shows while nothing is picked, for the selected period, five of each side, over the whole index; gone once a company is shown', () => {
    render(<App snapshot={snapshot} />)
    const m = largestMoves(snapshot.companies, '1D', 5)
    const rows = () => panel().getAllByRole('button').filter((b) => b.className === 'gl-row')
    expect(rows().map((r) => r.querySelector('.gl-ticker')!.textContent)).toEqual([...m.gains, ...m.losses].map((c) => c.ticker))
    expect(rows()[0].textContent).toContain(signedPercent(m.gains[0].changes['1D']))
    expect(panel().getByLabelText(/^Largest gains · 1-day/)).toBeTruthy()
    expect(panel().getByLabelText(/^Largest losses · 1-day/)).toBeTruthy()
    // it follows the period
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '1Y' }))
    const m1y = largestMoves(snapshot.companies, '1Y', 5)
    expect(rows().map((r) => r.querySelector('.gl-ticker')!.textContent)).toEqual([...m1y.gains, ...m1y.losses].map((c) => c.ticker))
    expect(panel().getByLabelText(/^Largest gains · 1-year/)).toBeTruthy()
    // the map being zoomed to one sector does not narrow it
    fireEvent.change(screen.getByLabelText('Sector'), { target: { value: 'Utilities' } })
    expect(rows().map((r) => r.querySelector('.gl-ticker')!.textContent)).toEqual([...m1y.gains, ...m1y.losses].map((c) => c.ticker))
    // picking a row of it shows that company's details instead
    fireEvent.click(rows()[0])
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(m1y.gains[0].ticker)
    expect(screen.queryByTestId('gains-losses')).toBeNull()
  })
  it('keeps no heading and is not announced as a whole (live region off inside the polite details)', () => {
    render(<App snapshot={snapshot} />)
    expect(within(screen.getByTestId('details')).queryByRole('heading')).toBeNull()
    expect(screen.getByTestId('gains-losses').getAttribute('aria-live')).toBe('off')
  })
  it('says "none" for an empty side, and names how many companies without data are left out, in words', () => {
    const only = { ...snapshot, companies: [company('ONLY', 1, 0.02), company('NOPE', 1, null)] }
    render(<App snapshot={only} />)
    expect(panel().getByLabelText(/^Largest losses/).textContent).toContain('none')
    expect(panel().getByLabelText(/^Largest gains/).textContent).not.toContain('none')
    expect(screen.getByTestId('gl-nodata').textContent).toBe('1 company has no data for this period and is left out.')
  })
  it('says the "today\'s members only" sentence once while nothing is picked (under the map), not again in the panel; the browse panel has its own at the top', () => {
    render(<App snapshot={snapshot} />)
    expect(screen.queryByTestId('gl-members')).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '5Y' }))
    expect(screen.queryByTestId('gl-members')).toBeNull()
    expect(panel().queryByText(/today's index members/)).toBeNull()
    expect(screen.getAllByText(/today's index members/)).toHaveLength(1)
    expect(screen.getByTestId('members-caption').textContent).toContain("today's index members")
    openBrowse()
    expect(screen.getByTestId('browse-members').textContent).toContain("today's index members")
  })
  it('shows three of each on a phone, and "Browse all N companies" opens the panel with focus in its typing field', () => {
    const wide = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    try {
      render(<App snapshot={snapshot} />)
      const rows = panel().getAllByRole('button').filter((b) => b.className === 'gl-row')
      expect(rows).toHaveLength(Math.min(3, largestMoves(snapshot.companies, '1D', 3).gains.length) + Math.min(3, largestMoves(snapshot.companies, '1D', 3).losses.length))
      expect(screen.getByTestId('gl-browse').textContent).toContain(`Browse all ${snapshot.companies.length} companies`)
      fireEvent.click(screen.getByTestId('gl-browse'))
      expect(screen.getByTestId('browse-panel')).toBeTruthy()
      expect(document.activeElement).toBe(browseBox())
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true })
    }
  })
})

describe('the "Search or browse" panel', () => {
  it('is a field-shaped button that exists closed, and nothing of the panel is on the page until asked', () => {
    render(<App snapshot={snapshot} />)
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(screen.queryByTestId('browse-list')).toBeNull()
    openBrowse()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('dialog', { name: 'Search or browse companies' })).toBeTruthy()
    expect(document.activeElement).toBe(browseBox())
  })
  it('with nothing typed lists every company of the snapshot (the count is the snapshot\'s), each row with ticker, name, sector, share and signed change', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    expect(browseRows()).toHaveLength(snapshot.companies.length)
    expect(screen.getByTestId('search-status').textContent).toBe(`${snapshot.companies.length} companies listed.`)
    for (const c of snapshot.companies) {
      const row = browseRows().find((r) => rowTicker(r) === c.ticker)!
      // what is drawn is unchanged; the screen-reader-only labels ("Index share", "Change over 1-day") sit before the two figures
      expect(visibleText(row)).toBe(`${c.ticker} ${c.name} ${c.sector} ${c.share.toFixed(2)}% ${signedPercent(c.changes['1D'])}`)
      expect(row.textContent).toBe(`${c.ticker} ${c.name} ${c.sector} Index share ${c.share.toFixed(2)}% Change over 1-day ${signedPercent(c.changes['1D'])}`)
    }
  })
  it('opens on the Down arrow from the field, and Enter or a click on it opens it too', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' })
    expect(screen.getByTestId('browse-panel')).toBeTruthy()
    cleanup()
    render(<App snapshot={snapshot} />)
    fireEvent.click(trigger())
    expect(screen.getByTestId('browse-panel')).toBeTruthy()
  })
  it('names the "no data" companies in words in the rows, and shows no members line on 1D', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '10Y' }))
    openBrowse()
    const missing = snapshot.companies.filter((c) => c.changes['10Y'] === null)
    expect(missing.length).toBeGreaterThan(0)
    for (const c of missing) expect(browseRows().find((r) => rowTicker(r) === c.ticker)!.textContent).toContain('no data')
    fireEvent.keyDown(screen.getByTestId('browse-panel'), { key: 'Escape' })
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '1D' }))
    openBrowse()
    expect(screen.queryByTestId('browse-members')).toBeNull()
  })
  it('typing narrows the list, the chosen sort still applies, and an exact ticker is first under any sort', () => {
    const co = [company('AA', 1, 0.01, 'Alpha'), company('AAA', 9, 0.02, 'Alpha Two'), company('XAA', 5, 0.03, 'Other AA'), company('B', 9, 0.04, 'Bee')]
    // a ticker "AA" typed: AA is first even though AAA and XAA have more share
    for (const [key, desc] of [['share', true], ['share', false], ['change', true], ['name', false]] as const) {
      const rows = browseOrder(co, 'aa', key, desc, '1D')
      expect(rows[0].ticker, `${key} ${desc}`).toBe('AA')
      expect(rows.map((c) => c.ticker).sort()).toEqual(['AA', 'AAA', 'XAA'])
      // the rest keep the chosen order
      expect(rows.slice(1).map((c) => c.ticker)).toEqual(sortCompanies(co.filter((c) => c.ticker !== 'AA' && c.ticker.toLowerCase().includes('aa')), key, desc, '1D').map((c) => c.ticker))
    }
    expect(browseOrder(co, '', 'share', true, '1D').map((c) => c.ticker)).toEqual(['AAA', 'B', 'XAA', 'AA'])
    expect(browseOrder(co, 'zzz', 'share', true, '1D')).toEqual([])
  })
  it('keeps focus inside the panel: Tab from the last control goes to the first, Shift+Tab from the first to the last', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    const items = [...screen.getByTestId('browse-panel').querySelectorAll<HTMLElement>('button:not(:disabled), input')]
    const first = items[0]
    const last = items[items.length - 1]
    expect(first).toBe(browseBox())
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    // the Close button closes it and returns focus to the field
    fireEvent.click(within(screen.getByTestId('browse-panel')).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })
  it('with the keyboard alone, finds the smallest company without typing its name and reads its eight changes, at a computer and at 320, 360 and 393 pixels', () => {
    const smallest = [...snapshot.companies].sort((a, b) => a.share - b.share || a.ticker.localeCompare(b.ticker))[0]
    const wide = window.innerWidth
    try {
      for (const width of [wide, 320, 360, 393]) {
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
        render(<App snapshot={snapshot} />)
        fireEvent.keyDown(trigger(), { key: 'ArrowDown' }) // open
        // press "Share" again: smallest first (a second press reverses)
        fireEvent.click(within(screen.getByRole('group', { name: 'Sort by' })).getByRole('button', { name: /^Share/ }))
        const row = browseRows()[0]
        expect(rowTicker(row), `${width}`).toBe(smallest.ticker)
        fireEvent.click(row)
        const cells = within(screen.getByTestId('details')).getAllByRole('cell').map((c) => c.textContent)
        expect(cells, `${width}`).toEqual(PERIOD_KEYS.map((p) => signedPercent(smallest.changes[p])))
        expect(document.activeElement).toBe(trigger())
        cleanup()
      }
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true })
    }
  })
  it('walks the rows with the arrow keys and back up to the typing field', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.keyDown(browseBox(), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(browseRows()[0])
    fireEvent.keyDown(browseRows()[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(browseRows()[1])
    fireEvent.keyDown(browseRows()[1], { key: 'ArrowUp' })
    fireEvent.keyDown(browseRows()[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(browseBox())
  })
  it('no longer has the "All companies" table, its heading or the old search drop-down on the page', () => {
    const { container } = render(<App snapshot={snapshot} />)
    expect(container.querySelector('table[data-testid="company-list"]')).toBeNull()
    expect(container.textContent).not.toMatch(/All companies \(/)
    expect(screen.queryByTestId('search-results')).toBeNull()
    expect(container.querySelectorAll('.all-companies')).toHaveLength(0)
  })
})

describe('the browse panel as a real modal (fix round)', () => {
  const pageRoot = (container: HTMLElement) => container
  it('makes the rest of the page inert and the page unscrollable while open, and puts both back on close', () => {
    const { container } = render(<App snapshot={snapshot} />)
    const root = document.documentElement
    expect(pageRoot(container).hasAttribute('inert')).toBe(false)
    openBrowse()
    expect(pageRoot(container).hasAttribute('inert')).toBe(true)
    expect(screen.getByTestId('browse-backdrop').closest('[inert]')).toBeNull() // the panel itself is outside the inert part
    expect(screen.getByTestId('browse-panel').closest('[inert]')).toBeNull()
    expect(root.style.overflow).toBe('hidden')
    fireEvent.keyDown(browseBox(), { key: 'Escape' })
    expect(pageRoot(container).hasAttribute('inert')).toBe(false)
    expect(root.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('')
  })
  it('puts the page back when the panel goes away by picking a row too', () => {
    const { container } = render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.click(browseRows()[0])
    expect(pageRoot(container).hasAttribute('inert')).toBe(false)
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.querySelector('[data-testid="browse-backdrop"]')).toBeNull()
  })
  it('does not close on a press of something behind it (nothing behind can be pressed); a click on the dimmed backdrop closes, a click inside the card does not', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.pointerDown(screen.getByLabelText('Sector'))
    expect(screen.queryByTestId('browse-panel')).not.toBeNull()
    fireEvent.click(screen.getByTestId('browse-panel'))
    expect(screen.queryByTestId('browse-panel')).not.toBeNull()
    fireEvent.click(screen.getByTestId('browse-backdrop'))
    expect(screen.queryByTestId('browse-panel')).toBeNull()
  })
  it('brings focus back into the panel if it ever lands outside it', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    ;(screen.getByLabelText('Sector') as HTMLSelectElement).focus()
    expect(document.activeElement).toBe(browseBox())
  })
  it('gives focus back to the control that opened it: the field, or the "Browse all" link; the field if that link is gone', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.keyDown(browseBox(), { key: 'Escape' })
    expect(document.activeElement).toBe(trigger())
    const link = screen.getByTestId('gl-browse')
    fireEvent.click(link)
    expect(document.activeElement).toBe(browseBox())
    fireEvent.keyDown(browseBox(), { key: 'Escape' })
    expect(document.activeElement).toBe(link)
    fireEvent.click(link)
    fireEvent.click(browseRows()[0]) // a pick removes the link (the details take the ranking's place): focus goes to the field
    expect(screen.queryByTestId('gl-browse')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })
  it('ignores Enter, Escape and the arrow keys while an input method is composing (isComposing, or key code 229)', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    fireEvent.change(browseBox(), { target: { value: snapshot.companies[0].ticker } })
    fireEvent.keyDown(browseBox(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(browseBox(), { key: 'Enter', keyCode: 229 })
    expect(screen.queryByTestId('browse-panel')).not.toBeNull()
    fireEvent.keyDown(browseBox(), { key: 'ArrowDown', isComposing: true })
    expect(document.activeElement).toBe(browseBox())
    fireEvent.keyDown(browseBox(), { key: 'Escape', isComposing: true })
    fireEvent.keyDown(browseBox(), { key: 'Escape', keyCode: 229 })
    expect(screen.queryByTestId('browse-panel')).not.toBeNull()
    // the same keys with no composing do act
    fireEvent.keyDown(browseBox(), { key: 'Enter' })
    expect(screen.queryByTestId('browse-panel')).toBeNull()
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(snapshot.companies[0].ticker)
  })
  it('labels the two figures in a row for a screen reader: "Index share" before the share, "Change over <period>" before the change', () => {
    render(<App snapshot={snapshot} />)
    openBrowse()
    const row = browseRows()[0]
    expect(row.querySelector('.b-share .sr-only')!.textContent).toBe('Index share ')
    expect(row.querySelector('.b-change .sr-only')!.textContent).toBe('Change over 1-day ')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '10Y' }))
    openBrowse()
    expect(browseRows()[0].querySelector('.b-change .sr-only')!.textContent).toBe('Change over 10-year ')
  })
  it('moves focus to the details after a pick in the gains and losses panel, and "Back to largest gains and losses" restores the ranking with focus on its first row', () => {
    render(<App snapshot={snapshot} />)
    const first = within(screen.getByTestId('gains-losses')).getAllByRole('button').find((b) => b.className === 'gl-row')!
    const ticker = first.querySelector('.gl-ticker')!.textContent!
    first.focus()
    fireEvent.click(first)
    const heading = within(screen.getByTestId('details')).getByRole('heading')
    expect(heading.textContent).toContain(ticker)
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(heading)
    const back = within(screen.getByTestId('details')).getByRole('button', { name: /Back to largest gains and losses/ })
    fireEvent.click(back)
    expect(screen.getByTestId('gains-losses')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Back to largest gains and losses/ })).toBeNull()
    expect(document.activeElement).toBe(within(screen.getByTestId('gains-losses')).getAllByRole('button').find((b) => b.className === 'gl-row'))
  })
  it('nothing picked still shows the ranking; a hover alone shows details without the Back control', () => {
    render(<App snapshot={snapshot} />)
    expect(screen.getByTestId('gains-losses')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Back to largest gains and losses/ })).toBeNull()
    fireEvent.click(screen.getByTestId('hover-' + snapshot.companies[0].ticker))
    expect(within(screen.getByTestId('details')).getByRole('heading').textContent).toContain(snapshot.companies[0].ticker)
    expect(screen.queryByRole('button', { name: /Back to largest gains and losses/ })).toBeNull()
  })
  it('is a centred card with a dimming backdrop on a computer and fills the visible screen on a phone or a short window (sizes follow the visible viewport)', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).toMatch(/\.browse-layer\s*\{[^}]*position:\s*fixed[^}]*overscroll-behavior:\s*contain/)
    expect(css).toMatch(/\.browse-panel\s*\{[^}]*overscroll-behavior:\s*contain/)
    const block = css.slice(css.indexOf('@media (max-width: 699px), (max-height: 500px)'))
    expect(block).toMatch(/\.browse-layer\s*\{[^}]*100dvh[^}]*var\(--vv-h/)
    expect(block).toMatch(/\.browse-layer\s*\{[^}]*var\(--vv-top/)
    expect(block).toMatch(/\.browse-panel\s*\{[^}]*inset:\s*0/)
    expect(block).toMatch(/\.b-sector\s*\{[^}]*clip-path:\s*inset\(50%\)/)
    expect(block).toMatch(/\.browse-top input\s*\{[^}]*font-size:\s*16px/)
  })
})

describe('the headline index figure (step M4)', () => {
  const figure = () => screen.getByTestId('headline-figure')
  it('shows the index\'s price-only change for the period, large, with sign, a "price only" label and the title kept as "S&P 500"', () => {
    render(<App snapshot={snapshot} />)
    expect(screen.getByTestId('map-asof').querySelector('.headline-title')!.textContent).toBe('S&P 500')
    const want = signedPercent(snapshot.index.at(-1)!.priceLevel / snapshot.index.at(-2)!.priceLevel - 1)
    expect(screen.getByTestId('headline-number').textContent).toBe(want)
    expect(want).toMatch(/^[+-]/)
    expect(visibleText(figure())).toBe(`${want} price only`)
    expect(figure().textContent).toContain('S&P 500, price only, 1-day change')
    expect(figure().closest('h1,h2,h3')).toBeNull()
  })
  it('follows the period, and says n/a (no number) where the fixture has no start level (5Y, 10Y)', () => {
    render(<App snapshot={snapshot} />)
    const level = (d: string) => snapshot.index.find((r) => r.date === d)!.priceLevel
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '1Y' }))
    expect(screen.getByTestId('headline-number').textContent).toBe(signedPercent(level(snapshot.marketDay) / level(snapshot.periodStarts['1Y']!) - 1))
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '5Y' }))
    expect(screen.getByTestId('headline-number').textContent).toBe('n/a')
    expect(figure().textContent).not.toMatch(/\d%/)
  })
  it('says n/a when the start day is missing, and uses the price-only level, not the dividends-reinvested one', () => {
    const missing = { ...snapshot, periodStarts: { ...snapshot.periodStarts, '1D': null } }
    render(<App snapshot={missing} />)
    expect(screen.getByTestId('headline-number').textContent).toBe('n/a')
    cleanup()
    const idx = snapshot.index.map((r, i, a) => (i === a.length - 1 ? { ...r, level: r.level * 2 } : r))
    render(<App snapshot={{ ...snapshot, index: idx }} />)
    const want = signedPercent(snapshot.index.at(-1)!.priceLevel / snapshot.index.at(-2)!.priceLevel - 1)
    expect(screen.getByTestId('headline-number').textContent).toBe(want)
  })
  it('keeps the side panel breakpoint at 1300 pixels in the style sheet (the real-window check is /tmp/t14/bp.mjs)', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css.match(/@media \(min-width: 1300px\)/g)).toHaveLength(2)
    expect(css).not.toMatch(/min-width: 1000px/)
  })
  it('selecting each of the eight periods shows that period\'s own price-only change (eight distinct values, hand-set levels)', () => {
    // Market day 2001-01-04 at 200; each period's start day gets its own level, so each percentage is different and easy to check by hand.
    const levels: Record<string, number> = { '2001-01-04': 200, '2001-01-03': 198, '2000-12-28': 205, '2000-12-04': 160, '2000-10-04': 250, '2000-07-04': 100, '2000-01-04': 125, '1996-01-04': 50, '1991-01-04': 400 }
    const byDate = new Map(snapshot.index.map((r) => [r.date, { ...r }]))
    for (const [date, priceLevel] of Object.entries(levels)) byDate.set(date, { date, level: byDate.get(date)?.level ?? priceLevel, priceLevel })
    const index = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
    render(<App snapshot={{ ...snapshot, index }} />)
    const want: Record<string, string> = { '1D': '+1.01%', '1W': '-2.44%', '1M': '+25.00%', '3M': '-20.00%', '6M': '+100.00%', '1Y': '+60.00%', '5Y': '+300.00%', '10Y': '-50.00%' }
    expect(new Set(Object.values(want)).size).toBe(8)
    for (const p of PERIOD_KEYS) {
      fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: p }))
      expect(screen.getByTestId('headline-number').textContent, p).toBe(want[p])
    }
  })
  it('scopes the 5Y and 10Y caption to the tiles, so it is not read as being about the headline figure', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '5Y' }))
    expect(screen.getByTestId('members-caption').textContent).toBe("On 5Y and 10Y the tiles show today's index members only, including how they did before they joined. The tiles are not the index's own history.")
  })
})
