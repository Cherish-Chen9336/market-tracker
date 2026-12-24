import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App, CALC_NOTE, NOTE } from '../src/App.tsx'
import { formatDay, formatRefreshed } from '../src/format.ts'
import { Card } from '../src/ui/Card.tsx'
import { Disclosure } from '../src/ui/Disclosure.tsx'
import { Segmented } from '../src/ui/Segmented.tsx'

vi.mock('../src/heatmap/HeatmapChart.tsx', () => ({ HeatmapChart: () => <div /> }))
vi.mock('../src/simulator/SimulatorChart.tsx', () => ({ SimulatorChart: () => <div /> }))
vi.mock('../src/charts/EChart.tsx', () => ({ EChart: () => <div /> }))

const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
afterEach(cleanup)

describe('date helpers (display only)', () => {
  it('writes a day and a refresh time out', () => {
    expect(formatDay('2026-12-23')).toBe('23 Dec 2026')
    expect(formatDay('2001-01-04')).toBe('4 Jan 2001')
    expect(formatDay('n/a')).toBe('n/a')
    expect(formatRefreshed('2026-12-24T10:25:41.000Z')).toBe('24 Dec 2026 10:25 UTC')
    expect(formatRefreshed('not a time')).toBe('not a time')
  })
})

describe('frame', () => {
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('shows the date line on the heatmap and the simulator, and not on the compound screen', () => {
    render(<App snapshot={snapshot} />)
    for (const tab of ['Heatmap', 'Strategy simulator']) {
      open(tab)
      const text = screen.getByTestId('data-date').textContent!
      expect(text).toContain('US market close')
      expect(text).toContain(formatDay(snapshot.marketDay))
      expect(text).toContain('not live')
      expect(text).toContain('file refreshed ' + formatRefreshed(snapshot.refreshedAt))
    }
    open('Compound interest')
    expect(screen.queryByTestId('data-date')).toBeNull()
  })

  it('names all four sources on the heatmap and the simulator, and not on the compound screen', () => {
    render(<App snapshot={snapshot} />)
    for (const tab of ['Heatmap', 'Strategy simulator']) {
      open(tab)
      const text = screen.getByTestId('sources').textContent!
      for (const name of ['Yahoo Finance chart feed', 'State Street SPY holdings', 'datasets/s-and-p-500-companies', 'Frankfurter']) expect(text).toContain(name)
      expect(text).toContain('European Central Bank')
    }
    open('Compound interest')
    expect(screen.queryByTestId('sources')).toBeNull()
  })

  it('keeps each note text exactly, and exactly one level-2 heading per screen', () => {
    expect(NOTE).toBe('Based on past data. Not investment advice. Past results do not predict future results.')
    expect(CALC_NOTE).toBe('This is arithmetic on the numbers you entered. It is not a forecast and not investment advice.')
    render(<App snapshot={snapshot} />)
    for (const [tab, note] of [['Heatmap', NOTE], ['Strategy simulator', NOTE], ['Compound interest', CALC_NOTE]] as const) {
      open(tab)
      expect(screen.getByTestId('note').textContent).toBe(note)
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    }
  })

  it('keeps the sample banner and the no-data message', () => {
    const { unmount } = render(<App snapshot={snapshot} isSample />)
    expect(screen.getByTestId('sample-banner').textContent).toContain('SAMPLE DATA')
    unmount()
    render(<App />)
    expect(screen.queryByTestId('sample-banner')).toBeNull()
    expect(screen.getByText(/No data loaded\. Run the data refresh/)).toBeTruthy()
    expect(screen.getByTestId('data-date').textContent).toContain('no data loaded')
  })
})

describe('shared pieces', () => {
  it('Disclosure is closed at first and open after a click on its heading', () => {
    const { container } = render(<Disclosure summary="Learn more">Hidden text</Disclosure>)
    const details = container.querySelector('details')!
    expect(details.open).toBe(false)
    fireEvent.click(screen.getByText('Learn more'))
    expect(details.open).toBe(true)
    fireEvent.click(screen.getByText('Learn more'))
    expect(details.open).toBe(false)
  })

  it('Segmented marks the chosen button with aria-pressed and reports a click', () => {
    const onChange = vi.fn()
    render(<Segmented label="Period" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} value="a" onChange={onChange} />)
    expect(screen.getByRole('group', { name: 'Period' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'A' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'B' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(onChange).toHaveBeenCalledWith('b')
  })

  it('Card shows its label, figure and detail as given', () => {
    render(<Card label="Final value" value="1,000.00 RMB" detail="solid line" />)
    expect(screen.getByText('Final value')).toBeTruthy()
    expect(screen.getByText('1,000.00 RMB')).toBeTruthy()
    expect(screen.getByText('solid line')).toBeTruthy()
  })
})

describe('focused controls stay clear of the fixed note bar', () => {
  // jsdom cannot scroll or lay out; the real check is the headless-browser Tab scan.
  it('gives focusable elements a scroll margin built from the bar height', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).toMatch(/scroll-margin-bottom:\s*calc\(var\(--note-h/)
    expect(css).toMatch(/scroll-padding-bottom:\s*calc\(var\(--note-h/)
  })
})

it('also gives the scrollable table region a scroll margin', () => {
  expect(readFileSync('src/style.css', 'utf8')).toMatch(/\.scroll\s*\{\s*scroll-margin-bottom/)
})
