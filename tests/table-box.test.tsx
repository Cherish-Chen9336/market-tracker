import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { lossClass, Unit } from '../src/ui/Money.tsx'
import { measureBox, TableBox } from '../src/ui/TableBox.tsx'
import { simSnapshot } from './fixtures/sim-snapshot.ts'

vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId }: { option: unknown; testId: string }) => <script type="application/json" data-testid={testId}>{JSON.stringify(option)}</script>,
}))
afterEach(cleanup)

/** jsdom has no layout, so a box's sizes are set by hand, then a scroll event makes the box measure itself. */
const size = (el: HTMLElement, sizes: { scrollWidth: number; clientWidth: number; scrollLeft?: number }) => {
  for (const [k, v] of Object.entries({ scrollLeft: 0, ...sizes })) Object.defineProperty(el, k, { configurable: true, writable: true, value: v })
  fireEvent.scroll(el)
}

describe('measureBox', () => {
  it('says "more" only while columns are hidden to the right, and "scrolled" once the box has moved', () => {
    expect(measureBox({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 })).toEqual({ more: false, scrolled: false })
    expect(measureBox({ scrollWidth: 301, clientWidth: 300, scrollLeft: 0 })).toEqual({ more: false, scrolled: false }) // one pixel of rounding is not hidden width
    expect(measureBox({ scrollWidth: 500, clientWidth: 300, scrollLeft: 0 })).toEqual({ more: true, scrolled: false })
    expect(measureBox({ scrollWidth: 500, clientWidth: 300, scrollLeft: 100 })).toEqual({ more: true, scrolled: true })
    expect(measureBox({ scrollWidth: 500, clientWidth: 300, scrollLeft: 200 })).toEqual({ more: false, scrolled: true }) // scrolled to the end: nothing hidden to the right
  })
})

describe('TableBox', () => {
  it('is a named region the keyboard can reach', () => {
    render(
      <TableBox label="Example table" testId="box">
        <table className="data">
          <tbody>
            <tr>
              <td>1</td>
            </tr>
          </tbody>
        </table>
      </TableBox>,
    )
    const box = screen.getByRole('region', { name: 'Example table' })
    expect(box.getAttribute('tabindex')).toBe('0')
    expect(box.classList.contains('table-box')).toBe(true)
    expect(screen.getByTestId('box')).toBe(box)
  })

  it('shows the scroll hint only while there is hidden width, and never announces it', () => {
    render(
      <TableBox label="Example table">
        <table className="data">
          <tbody>
            <tr>
              <td>1</td>
            </tr>
          </tbody>
        </table>
      </TableBox>,
    )
    const box = screen.getByRole('region', { name: 'Example table' })
    expect(screen.queryByTestId('scroll-hint')).toBeNull() // fits (no sizes in jsdom)
    size(box, { scrollWidth: 700, clientWidth: 320 })
    const hint = screen.getByTestId('scroll-hint')
    expect(hint.textContent).toBe('Scroll sideways to see all columns →')
    expect(hint.getAttribute('aria-hidden')).toBe('true') // the box is already announced as a region: nothing is read twice
    expect(box.hasAttribute('data-scrolled')).toBe(false)
    size(box, { scrollWidth: 700, clientWidth: 320, scrollLeft: 120 })
    expect(box.hasAttribute('data-scrolled')).toBe(true) // the first column's shadow
    size(box, { scrollWidth: 700, clientWidth: 320, scrollLeft: 380 })
    expect(screen.queryByTestId('scroll-hint')).toBeNull() // at the end
    size(box, { scrollWidth: 320, clientWidth: 320 })
    expect(screen.queryByTestId('scroll-hint')).toBeNull()
    expect(box.hasAttribute('data-scrolled')).toBe(false)
  })
})

describe('figure cells', () => {
  it('keep the text exactly and set the unit apart', () => {
    const { container } = render(
      <table>
        <tbody>
          <tr>
            <td>
              <Unit text="-1,234.50 RMB" />
            </td>
            <td>
              <Unit text="55,817.12 USD" />
            </td>
            <td>
              <Unit text="12.50%" />
            </td>
            <td>
              <Unit text="n/a" />
            </td>
          </tr>
        </tbody>
      </table>,
    )
    const cells = [...container.querySelectorAll('td')]
    expect(cells.map((c) => c.textContent)).toEqual(['-1,234.50 RMB', '55,817.12 USD', '12.50%', 'n/a'])
    expect(cells.map((c) => c.querySelector('.unit')?.textContent ?? null)).toEqual(['RMB', 'USD', null, null])
  })
  it('draw a loss in the loss colour class, never by colour alone (the minus sign stays in the text)', () => {
    expect(lossClass('-1,234.50 RMB')).toBe('neg')
    expect(lossClass('-<0.01%')).toBe('neg')
    expect(lossClass('+1,234.50 RMB')).toBeUndefined()
    expect(lossClass('0.00 RMB')).toBeUndefined()
    expect(lossClass('n/a')).toBeUndefined()
  })
})

const long = () =>
  simSnapshot({
    from: '2016-12-09',
    to: '2024-12-31',
    price: { '2017-06-01': 120, '2018-02-01': 90, '2018-09-03': 130, '2019-03-01': 100, '2019-12-02': 140, '2020-03-02': 80, '2020-09-01': 150, '2021-06-01': 120, '2022-03-01': 160, '2022-10-03': 100, '2023-08-01': 150, '2024-04-01': 130 },
    rates: { '2018-01-02': 6.5, '2020-06-01': 7.1, '2022-09-01': 7.2 },
  })

function checkEveryTable(container: HTMLElement) {
  // EVERY <table> on the screen is checked (there is no layout table in the app); only the data tables have column headings.
  const tables = [...container.querySelectorAll('table')]
  expect(tables.length).toBeGreaterThan(0)
  for (const t of tables) {
    const box = t.closest('.table-box')
    expect(box, `a data table (${t.getAttribute('data-testid') ?? t.querySelector('caption')?.textContent}) has a scroll box`).not.toBeNull()
    expect(box!.getAttribute('tabindex')).toBe('0')
    expect(box!.getAttribute('role')).toBe('region')
    expect((box!.getAttribute('aria-label') ?? '').trim().length).toBeGreaterThan(5)
    if (t.classList.contains('data')) expect(t.querySelector('thead th[scope="col"]'), 'column headings keep their scope').not.toBeNull()
  }
  // the old mixed classes are gone
  expect(container.querySelectorAll('.scroll, .scroll-x')).toHaveLength(0)
  return tables
}

describe('every data table sits in the one scroll box', () => {
  it('on the heatmap: the Price change by period table of the details panel', () => {
    const heat = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
    const { container } = render(<App snapshot={heat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Search or browse' }))
    fireEvent.click(document.querySelector('.browse-row')!) // choosing a company opens its details
    const tables = container.querySelectorAll('table')
    expect(tables.length).toBeGreaterThan(0)
    for (const t of tables) {
      const box = t.closest('.table-box')
      expect(box, t.querySelector('caption')?.textContent ?? 'a table').not.toBeNull()
      expect(box!.getAttribute('tabindex')).toBe('0')
      expect(box!.getAttribute('role')).toBe('region')
      expect(box!.getAttribute('aria-label')).toBe('Price change by period table')
    }
  })

  it('the long lists are bounded (tall) with headings kept in view; the wide-but-short tables are not', async () => {
    const snap: Snapshot = long()
    const { container } = render(<App snapshot={snap} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2017-01-02' } })
    for (const name of ['Compare all figures', 'Tier signals', 'Purchases']) fireEvent.click(screen.getByText(name, { selector: 'summary' }))
    fireEvent.click(screen.getByText('Other start dates', { selector: 'summary' }))
    await screen.findByTestId('windows-summary')
    const tall = [...container.querySelectorAll('.table-box.tall')].map((b) => b.getAttribute('aria-label'))
    expect(tall).toEqual(expect.arrayContaining(['Tier signals table', 'Lump sum purchases table', 'Dollar-cost averaging purchases table', 'Buying dips purchases table', 'Every window table']))
    expect(container.querySelector('.table-box.tall [aria-label="Compare all figures table"]')).toBeNull()
    expect(screen.getByRole('region', { name: 'Compare all figures table' }).classList.contains('tall')).toBe(false)
    // the style sheet: 260px like the old list, sticky column headings, sticky first column, the corner above both
    const css = readFileSync('src/style.css', 'utf8')
    expect(css).toMatch(/\.table-box\.tall \{[^}]*max-height: 260px;[^}]*overflow: auto/)
    expect(css).toMatch(/\.table-box\.tall table\.data thead th \{[^}]*position: sticky;[^}]*top: 0/)
    expect(css).toMatch(/table\.data thead > tr > :first-child, table\.data tbody > tr > :first-child \{[^}]*position: sticky;[^}]*left: 0/)
    expect(css).toMatch(/\.table-box\.tall table\.data thead > tr > :first-child \{[^}]*z-index: 3/)
  })

  it('on the simulator: Compare all figures, Tier signals, Purchases, the nine plans, the windows summary and Every window', async () => {
    const snap: Snapshot = long()
    const { container } = render(<App snapshot={snap} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2017-01-02' } })
    for (const name of ['Compare all figures', 'Tier signals', 'Purchases']) fireEvent.click(screen.getByText(name, { selector: 'summary' }))
    fireEvent.click(screen.getByText('The same period with other dip plans', { selector: 'summary' }))
    await screen.findByTestId('plans-table')
    fireEvent.click(screen.getByText('Other start dates', { selector: 'summary' }))
    await screen.findByTestId('windows-summary')
    const tables = checkEveryTable(container)
    const names = tables.map((t) => t.closest('.table-box')!.getAttribute('aria-label'))
    expect(names).toEqual(expect.arrayContaining(['Compare all figures table', 'Tier signals table', 'Lump sum purchases table', 'Dollar-cost averaging purchases table', 'Buying dips purchases table', 'Plans table', 'Summary table', 'Every window table']))
    // the table's own caption and column headings are unchanged
    expect(screen.getByTestId('sim-table').querySelector('caption')!.textContent).toMatch(/^Results at the end of the data \(\d{4}-\d{2}-\d{2}\), in RMB$/)
    expect([...screen.getByTestId('sim-table').querySelectorAll('thead th')].map((h) => h.textContent!.replace(/\u00a0/g, ' ').trim())).toEqual(['', 'Lump sum', 'Dollar-cost averaging', 'Buying dips'])
    expect(tables.length).toBeGreaterThanOrEqual(8)
  })

  it('on the compound screen: Year by year', () => {
    const { container } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Compound interest' }))
    fireEvent.click(screen.getByText('Year by year', { selector: 'summary' }))
    const tables = checkEveryTable(container)
    expect(tables[0].closest('.table-box')!.getAttribute('aria-label')).toBe('Year by year table')
    expect(screen.getByTestId('compound-years').textContent).toContain('RMB')
  })
})
