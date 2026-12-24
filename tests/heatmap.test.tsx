import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PERIOD_KEYS } from '../scripts/periods.ts'
import type { Snapshot } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { COLOUR_SCALE, NO_DATA_COLOUR, ZERO_COLOUR, colourFor, mapTitle, signedPercent } from '../src/heatmap/colors.ts'
import { buildTree, searchCompanies, sortCompanies } from '../src/heatmap/model.ts'

// The chart itself needs a real browser; here it is replaced by a stand-in that shows the data it was given.
vi.mock('../src/heatmap/HeatmapChart.tsx', () => ({
  HeatmapChart: ({ tree }: { tree: unknown }) => <script type="application/json" data-testid="chart-data">{JSON.stringify(tree)}</script>,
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
      const title = screen.getByTestId('map-title').textContent
      expect(title).toBe(mapTitle(p))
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
    expect(screen.getByTestId('members-note').textContent).toContain("today's members")
    fireEvent.click(within(screen.getByRole('group', { name: 'Period' })).getByRole('button', { name: '10Y' }))
    expect(screen.getAllByText('no data').length).toBeGreaterThan(0)
    unmount()
    render(<App snapshot={snapshot} isSample />)
    expect(screen.getByTestId('sample-banner').textContent).toBe('SAMPLE DATA - not real figures')
  })

  it('zooms to one sector and the list sorts by weight, change and name', () => {
    render(<App snapshot={snapshot} />)
    fireEvent.click(screen.getByRole('button', { name: 'Utilities' }))
    expect(chartTree().map((s) => s.name)).toEqual(['Utilities'])
    fireEvent.click(screen.getByRole('button', { name: 'All sectors' }))
    expect(chartTree().length).toBeGreaterThan(5)
    const first = () => within(screen.getByTestId('company-list')).getAllByRole('row')[1].textContent
    const top = [...snapshot.companies].sort((a, b) => b.share - a.share)[0]
    expect(first()).toContain(top.ticker)
    fireEvent.click(screen.getByRole('button', { name: /Sort by name/ }))
    expect(first()).toContain([...snapshot.companies].sort((a, b) => a.name.localeCompare(b.name))[0].name)
    fireEvent.click(screen.getByRole('button', { name: /Sort by change/ }))
    expect(first()).toContain(sortCompanies(snapshot.companies, 'change', true, '1D')[0].ticker)
  })

  it('search finds by ticker or name, any size', () => {
    expect(searchCompanies(snapshot.companies, 'sample company 44')[0].name).toBe('Sample Company 44')
    expect(searchCompanies(snapshot.companies, '')).toEqual([])
  })
})
