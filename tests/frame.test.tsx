import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App, CALC_NOTE, NOTE } from '../src/App.tsx'
import { OUT_OF_DATE_TEXT, formatDay, formatDayWithWeekday, formatRefreshed, daysSinceMarketDay, maybeOutOfDate } from '../src/format.ts'
import { MAP_GROUND, treemapOption } from '../src/heatmap/chartOption.ts'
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

  it('adds the weekday to a day (display only) and leaves anything that is not a real day as it came', () => {
    expect(formatDayWithWeekday('2026-12-24')).toBe('Thu 24 Dec 2026')
    expect(formatDayWithWeekday('2026-12-23')).toBe('Wed 23 Dec 2026')
    expect(formatDayWithWeekday('2001-01-04')).toBe('Thu 4 Jan 2001')
    expect(formatDayWithWeekday('2024-02-29')).toBe('Thu 29 Feb 2024')
    expect(formatDayWithWeekday('2026-02-30')).toBe('2026-02-30')
    expect(formatDayWithWeekday('n/a')).toBe('n/a')
  })
})

describe('the "may be out of date" hint (New York days after the market day)', () => {
  // Market day Thursday 24 Dec 2026. New York is 5 hours behind UTC in winter.
  const at = (iso: string) => new Date(iso)
  it('is absent 0 to 3 New York days after the market day and present from 4', () => {
    expect(maybeOutOfDate('2026-12-24', at('2026-12-24T22:00:00Z'))).toBe(false)
    expect(maybeOutOfDate('2026-12-24', at('2026-12-27T12:00:00Z'))).toBe(false) // Sunday, day 3: a normal weekend
    expect(maybeOutOfDate('2026-12-24', at('2026-12-28T12:00:00Z'))).toBe(true) // Monday, day 4
    expect(maybeOutOfDate('2026-12-24', at('2027-01-10T12:00:00Z'))).toBe(true)
  })
  it('turns at New York midnight, not at UTC midnight', () => {
    // 28 Dec 04:59:59 UTC is still 27 Dec 23:59:59 in New York (day 3); one second later it is 28 Dec 00:00 (day 4).
    expect(maybeOutOfDate('2026-12-24', at('2026-12-28T04:59:59Z'))).toBe(false)
    expect(maybeOutOfDate('2026-12-24', at('2026-12-28T05:00:00Z'))).toBe(true)
    // 27 Dec 23:30 UTC is 18:30 in New York: day 3 even though UTC is nearly 28 Dec.
    expect(maybeOutOfDate('2026-12-24', at('2026-12-27T23:30:00Z'))).toBe(false)
  })
  it('gives no hint, and does not throw, for a day that does not exist or a clock that is not a time', () => {
    const now = at('2027-03-10T12:00:00Z')
    expect(daysSinceMarketDay('2026-02-31', now)).toBeNull()
    expect(maybeOutOfDate('2026-02-31', now)).toBe(false)
    expect(maybeOutOfDate('2026-13-01', now)).toBe(false)
    expect(maybeOutOfDate('2026-00-10', now)).toBe(false)
    expect(maybeOutOfDate('2026-04-31', now)).toBe(false)
    expect(daysSinceMarketDay('2024-02-29', at('2024-03-02T12:00:00Z'))).toBe(2) // a real leap day still works
    const bad = new Date(Number.NaN)
    expect(() => daysSinceMarketDay('2026-12-24', bad)).not.toThrow()
    expect(daysSinceMarketDay('2026-12-24', bad)).toBeNull()
    expect(maybeOutOfDate('2026-12-24', bad)).toBe(false)
  })
  it('does not depend on the device time zone', () => {
    const was = process.env.TZ
    try {
      for (const tz of ['UTC', 'Asia/Dubai', 'Pacific/Auckland', 'America/Los_Angeles']) {
        process.env.TZ = tz
        expect(maybeOutOfDate('2026-12-24', at('2026-12-28T04:59:59Z')), tz).toBe(false)
        expect(maybeOutOfDate('2026-12-24', at('2026-12-28T05:00:00Z')), tz).toBe(true)
      }
    } finally {
      if (was === undefined) delete process.env.TZ
      else process.env.TZ = was
    }
  })
  it('is shown on the heatmap headline with a fixed clock: absent at 3 days, present at 4, in words, outside every heading', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const marketDay = snapshot.marketDay
      const [y, m, d] = marketDay.split('-').map(Number)
      const noonNy = (plus: number) => new Date(Date.UTC(y, m - 1, d + plus, 17)) // 12:00 or 13:00 in New York
      vi.setSystemTime(noonNy(3))
      const { unmount } = render(<App snapshot={snapshot} />)
      expect(screen.queryByTestId('stale-hint')).toBeNull()
      unmount()
      vi.setSystemTime(noonNy(4))
      render(<App snapshot={snapshot} />)
      const hint = screen.getByTestId('stale-hint')
      expect(hint.textContent).toBe(OUT_OF_DATE_TEXT)
      expect(OUT_OF_DATE_TEXT).toBe('This file may be out of date.')
      expect(hint.closest('details, h1, h2, h3, summary')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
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
      expect(text).toContain(formatDayWithWeekday(snapshot.marketDay))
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
    expect(css).not.toMatch(/\.note-line[^}]*position:\s*fixed/)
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
    const phone = css.split('@media ').filter((b) => b.startsWith('(max-width: 699px)')).join('\n')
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

describe('M2 frame: the date line once per screen on a phone, the map on the page colour', () => {
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  it('marks the top-bar copy as the headline duplicate on the heatmap only, and carries the refresh time to the sources line there', () => {
    render(<App snapshot={snapshot} />)
    expect(screen.getByTestId('data-date').className).toContain('in-headline')
    expect(screen.getByTestId('sources').textContent).toContain('File refreshed ' + formatRefreshed(snapshot.refreshedAt))
    // the headline holds the market day once
    expect(screen.getByTestId('map-asof').textContent).toContain(formatDayWithWeekday(snapshot.marketDay))
    open('Simulator')
    expect(screen.getByTestId('data-date').className).not.toContain('in-headline')
    expect(screen.getByTestId('sources').textContent).not.toContain('File refreshed')
    open('Compound interest')
    expect(screen.queryByTestId('data-date')).toBeNull()
  })
  it('keeps the top-bar date and refresh time when no data is loaded', () => {
    render(<App />)
    expect(screen.getByTestId('data-date').className).not.toContain('in-headline')
    expect(screen.getByTestId('data-date').textContent).toContain('no data loaded')
  })
  it('draws the map on the page colour: ground, box borders and sector captions', () => {
    const css = readFileSync('src/style.css', 'utf8')
    const bg = /--bg: (#[0-9a-f]{6})/.exec(css)![1]
    expect(css).toMatch(/--map-ground: var\(--bg\)/)
    expect(MAP_GROUND).toBe(bg)
    const opt = JSON.stringify(treemapOption([]))
    expect(opt).not.toContain('#111418')
    expect(opt).toContain(MAP_GROUND)
    expect(css).toMatch(/\.sector-name\s*\{[^}]*fill:\s*var\(--ink\)/)
  })
})
