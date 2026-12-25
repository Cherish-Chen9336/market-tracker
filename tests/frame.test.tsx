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
    for (const tab of ['Heatmap', 'Simulator']) {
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
    for (const tab of ['Heatmap', 'Simulator']) {
      open(tab)
      const text = screen.getByTestId('sources').textContent!
      for (const name of ['Yahoo Finance chart feed', 'State Street SPY holdings', 'datasets/s-and-p-500-companies', 'Frankfurter']) expect(text).toContain(name)
      expect(text).toContain('European Central Bank')
      expect(text).toContain('Wikipedia')
    }
    open('Compound interest')
    expect(screen.queryByTestId('sources')).toBeNull()
  })

  it('keeps each note text exactly, and exactly one level-2 heading per screen', () => {
    expect(NOTE).toBe('Based on past data. Not investment advice. Past results do not predict future results.')
    expect(CALC_NOTE).toBe('This is arithmetic on the numbers you entered. It is not a forecast and not investment advice.')
    render(<App snapshot={snapshot} />)
    for (const [tab, note] of [['Heatmap', NOTE], ['Simulator', NOTE], ['Compound interest', CALC_NOTE]] as const) {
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

describe('the note is a plain line outside every heading', () => {
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  // jsdom cannot lay out; the real-browser checks (no fixed bar, tab scan, reduced motion) are run against the built page.
  it('sits in the page flow on each screen, inside no <details>, summary or heading, with every heading closed or open', () => {
    const { container } = render(<App snapshot={snapshot} />)
    for (const tab of ['Heatmap', 'Simulator', 'Compound interest']) {
      open(tab)
      for (const state of ['closed', 'open']) {
        container.querySelectorAll('details').forEach((d) => {
          d.open = state === 'open'
        })
        const note = screen.getByTestId('note')
        expect(note.closest('details'), `${tab} ${state}`).toBeNull()
        expect(note.closest('summary, h1, h2, h3, h4, [hidden], [aria-hidden="true"]'), `${tab} ${state}`).toBeNull()
        expect(note.tagName).toBe('P')
        expect(container.querySelectorAll('.note-bar')).toHaveLength(0)
      }
    }
  })

  it('is also in sight when no data is loaded (market screens)', () => {
    const { container } = render(<App />)
    expect(screen.getByTestId('note').textContent).toBe(NOTE)
    expect(screen.getByTestId('note').closest('details')).toBeNull()
    expect(container.querySelectorAll('.note-bar')).toHaveLength(0)
  })

  it('is no longer a fixed bar: the style sheet has no fixed note, no reserved bottom padding and no scroll padding built from a bar height', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).not.toMatch(/note-bar/)
    expect(css).not.toMatch(/--note-h/)
    expect(css).not.toMatch(/scroll-padding-bottom/)
    expect(css).not.toMatch(/position:\s*fixed/)
    expect(css).toMatch(/\.note-line\s*\{[^}]*\}/)
  })
})

describe('R1 follow-ups', () => {
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  it('keeps no note-bar height on the page or the scrolling root', () => {
    const { unmount } = render(<App snapshot={snapshot} />)
    expect(document.documentElement.style.getPropertyValue('--note-h')).toBe('')
    expect((document.querySelector('.app') as HTMLElement).getAttribute('style')).toBeNull()
    unmount()
  })

  it('marks the pressed segment with more than colour (heavier type and a raised outlined thumb) and lets the group wrap', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).toMatch(/\.segmented button\[aria-pressed='true'\][^}]*font-weight:\s*650/)
    expect(css).toMatch(/\.seg-thumb\s*\{[^}]*border:[^;}]*solid[^}]*box-shadow/)
    expect(css).toMatch(/\.segmented\s*\{[^}]*flex-wrap:\s*wrap/)
  })

  it('marks the chosen tab with aria-current and a filled pill with heavier type', () => {
    const css = readFileSync('src/style.css', 'utf8')
    render(<App snapshot={snapshot} />)
    expect(screen.getByRole('button', { name: 'Heatmap' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Simulator' }).getAttribute('aria-current')).toBeNull()
    expect(css).toMatch(/\.topbar nav button\[aria-current='page'\][^}]*background:[^}]*font-weight:\s*650/)
  })

  it('switches every transition off when the device asks for less motion, and slides only the period thumb', () => {
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[^}]*\*[^}]*transition:\s*none\s*!important/)
    expect(css).toMatch(/\.segmented\[data-animate\] \.seg-thumb\s*\{[^}]*transition:/)
  })

  it('uses 16-pixel typing fields on a phone', () => {
    const css = readFileSync('src/style.css', 'utf8')
    const phone = css.slice(css.lastIndexOf('@media (max-width: 699px)'))
    expect(phone).toMatch(/input, select[^}]*font-size:\s*16px/)
  })

  it('on a phone the note follows the heatmap results (inside the heatmap section), not the end of the page', () => {
    const { container } = render(<App snapshot={snapshot} />)
    const section = container.querySelector('section.heatmap')!
    expect(section.contains(screen.getByTestId('note'))).toBe(true)
    expect(section.querySelector('[data-testid="details"]')!.compareDocumentPosition(screen.getByTestId('note')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    open('Simulator')
    expect(container.querySelector('main')!.contains(screen.getByTestId('note'))).toBe(true)
  })
})
