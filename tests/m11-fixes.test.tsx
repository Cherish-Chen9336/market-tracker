import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App, CALC_NOTE } from '../src/App.tsx'
import { COMPOUND_LIMITS_LINE } from '../src/compound/CompoundScreen.tsx'
import { simulatorOption } from '../src/simulator/chartOption.ts'
import { compoundOption, runCompound, COMPOUND_DEFAULTS } from '../src/compound/model.ts'
import { windowsOption } from '../src/simulator/windowsChartOption.ts'
import { wobble } from './fixtures/sim-snapshot.ts'

// A stand-in for the chart that shows its option and has a button that does what the chart's key does when a line is clicked.
vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId, onLegendChange }: { option: { legend?: { data?: string[] }; series?: { name: string }[] }; testId: string; onLegendChange?: (s: Record<string, boolean>) => void }) => {
    const names = (option.legend?.data ?? option.series?.map((s) => s.name) ?? []).filter(Boolean)
    return (
      <div>
        <script type="application/json" data-testid={testId}>{JSON.stringify(option)}</script>
        <button type="button" data-testid={`${testId}-hide-first`} onClick={() => onLegendChange?.(Object.fromEntries(names.map((n, i) => [n, i !== 0])))}>
          hide first
        </button>
      </div>
    )
  },
}))
afterEach(cleanup)

const selectedOf = (id: string) => (JSON.parse(screen.getByTestId(id).textContent!) as { legend: { selected?: Record<string, boolean> } }).legend.selected
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('a line hidden in a chart key stays hidden', () => {
  it('the option builders put the selection into the key, and leave the option alone when nothing is hidden', () => {
    const run = runCompound(COMPOUND_DEFAULTS)
    if (!run.ok) throw new Error('default inputs run')
    const sel = { Balance: false }
    expect((compoundOption(run.output, 'light', sel) as unknown as { legend: { selected: unknown } }).legend.selected).toEqual(sel)
    expect(JSON.stringify(compoundOption(run.output, 'light', {}))).toBe(JSON.stringify(compoundOption(run.output, 'light')))
    expect(JSON.stringify(windowsOption({ rows: [] } as unknown as Parameters<typeof windowsOption>[0], 'light', {}))).toBe(JSON.stringify(windowsOption({ rows: [] } as unknown as Parameters<typeof windowsOption>[0])))
    expect(typeof simulatorOption).toBe('function')
  })

  it('account value: kept when another chart is shown and the first comes back', () => {
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    expect(selectedOf('sim-chart')).toBeUndefined()
    fireEvent.click(screen.getByTestId('sim-chart-hide-first'))
    const hidden = selectedOf('sim-chart')!
    expect(Object.values(hidden)).toEqual([false, true, true])
    fireEvent.click(screen.getByRole('button', { name: 'Cash waiting' }))
    fireEvent.click(screen.getByRole('button', { name: 'Account value' }))
    expect(selectedOf('sim-chart')).toEqual(hidden)
  })

  it('compound: kept when the numbers change', () => {
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Compound interest' }))
    fireEvent.click(screen.getByTestId('compound-chart-hide-first'))
    const hidden = selectedOf('compound-chart')!
    expect(Object.values(hidden).filter((v) => !v)).toHaveLength(1)
    type('Years', '7')
    expect(selectedOf('compound-chart')).toEqual(hidden)
  })

  it('and when the device changes its look', () => {
    let dark = false
    const listeners = new Set<() => void>()
    const was = window.matchMedia
    window.matchMedia = ((q: string) => ({ get matches() { return q.includes('dark') ? dark : false }, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) })) as unknown as typeof window.matchMedia
    try {
      render(<App snapshot={wobble()} />)
      fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
      fireEvent.click(screen.getByTestId('sim-chart-hide-first'))
      const hidden = selectedOf('sim-chart')
      dark = true
      act(() => listeners.forEach((f) => f()))
      expect(selectedOf('sim-chart')).toEqual(hidden)
      expect(screen.getByTestId('sim-chart').textContent).toContain('#9aa1ff')
    } finally {
      window.matchMedia = was
    }
  })
})

describe('the note and the limits where results are shown', () => {
  it('"Year by year" carries the calculator note and its limits line once opened', () => {
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Compound interest' }))
    expect(screen.queryByTestId('compound-years-block')).toBeNull()
    const summary = screen.getByText('Year by year', { selector: 'summary' })
    const details = summary.closest('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    const block = within(screen.getByTestId('compound-years-block'))
    expect(block.getByTestId('note').textContent).toBe(CALC_NOTE)
    expect(block.getByTestId('compound-years-limits').textContent).toBe(COMPOUND_LIMITS_LINE)
  })
})

describe('the buying dips button names what it does', () => {
  it('Edit the buying dips plan, then Done editing the buying dips plan', () => {
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit the buying dips plan' }))
    expect(screen.getByRole('button', { name: 'Done editing the buying dips plan' })).toBeTruthy()
  })
})

describe('the details line keeps "Share x%" together', () => {
  it('has a no-wrap rule for it', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('src/style.css', 'utf8')).toMatch(/\.nowrap \{ white-space: nowrap; \}/)
    expect(readFileSync('src/heatmap/HeatmapScreen.tsx', 'utf8')).toMatch(/<span className="nowrap">Share \{shown\.share\.toFixed\(2\)\}%<\/span>/)
  })
})
