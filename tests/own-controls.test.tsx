import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App.tsx'
import { DateInput, Select } from '../src/ui/Controls.tsx'
import { Dropdown } from '../src/ui/Dropdown.tsx'
import { DatePicker } from '../src/ui/DatePicker.tsx'
import { flat } from './fixtures/sim-snapshot.ts'
import { usePointer } from './setup.ts'

vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId }: { option: unknown; testId: string }) => <script type="application/json" data-testid={testId}>{JSON.stringify(option)}</script>,
}))
afterEach(cleanup)

const OPTIONS = [
  { value: 'a', label: 'Apple' },
  { value: 'b', label: 'Banana' },
  { value: 'c', label: 'Cherry' },
]
function DropHost({ onValue }: { onValue?: (v: string) => void }) {
  const [v, setV] = useState('a')
  return <Dropdown label="Fruit" value={v} options={OPTIONS} onChange={(e) => (setV(e.target.value), onValue?.(e.target.value))} />
}
function DateHost({ min, max, seen }: { min?: string; max?: string; seen: string[] }) {
  const [v, setV] = useState('2020-03-10')
  return <DatePicker label="Start date" value={v} min={min} max={max} onChange={(e) => (setV(e.target.value), seen.push(e.target.value))} />
}

describe('Dropdown (computer path)', () => {
  it('opens with Down, moves with arrows, Home and End, chooses with Enter, closes with Escape', () => {
    const seen: string[] = []
    render(<DropHost onValue={(v) => seen.push(v)} />)
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    expect(box.getAttribute('aria-expanded')).toBe('false')
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-expanded')).toBe('true')
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0].id)
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(box.getAttribute('aria-activedescendant')).toBe(options[1].id)
    fireEvent.keyDown(box, { key: 'End' })
    expect(box.getAttribute('aria-activedescendant')).toBe(options[2].id)
    fireEvent.keyDown(box, { key: 'Home' })
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0].id)
    fireEvent.keyDown(box, { key: 'ArrowUp' }) // stays on the first row
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0].id)
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(seen).toEqual([])
    fireEvent.keyDown(box, { key: ' ' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(seen).toEqual(['b'])
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(box.textContent).toContain('Banana')
  })
  it('type-ahead jumps to a matching row, Tab chooses the active row, a click chooses a row', () => {
    const seen: string[] = []
    render(<DropHost onValue={(v) => seen.push(v)} />)
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'c' })
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[2].id)
    fireEvent.keyDown(box, { key: 'Tab' })
    expect(seen).toEqual(['c'])
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.click(box)
    fireEvent.click(screen.getByRole('option', { name: 'Banana' }))
    expect(seen).toEqual(['c', 'b'])
  })
  it('a closed list reacts to Home, End and letters like a select does', () => {
    const seen: string[] = []
    render(<DropHost onValue={(v) => seen.push(v)} />)
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    fireEvent.keyDown(box, { key: 'End' })
    fireEvent.keyDown(box, { key: 'b' })
    expect(seen).toEqual(['c', 'b'])
  })
})

describe('DatePicker (computer path)', () => {
  it('typing reports the text as a date, or "" for anything that is not year-month-day, like a browser date field', () => {
    const seen: string[] = []
    render(<DateHost seen={seen} />)
    const field = screen.getByPlaceholderText('YYYY-MM-DD')
    fireEvent.change(field, { target: { value: '2019-05-06' } })
    fireEvent.change(field, { target: { value: '2019-05-0' } })
    expect(field.getAttribute('aria-invalid')).toBe('true')
    fireEvent.change(field, { target: { value: '' } })
    expect(seen).toEqual(['2019-05-06', '', ''])
    expect(field.getAttribute('aria-invalid')).toBeNull()
  })
  it('the calendar opens on the shown day, moves with the arrow keys, pages by month and year, and Enter chooses', () => {
    const seen: string[] = []
    render(<DateHost seen={seen} min="2019-01-02" max="2021-06-30" />)
    const open = screen.getByRole('button', { name: /Choose start date from a calendar/ })
    fireEvent.click(open)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('March 2020')).toBeTruthy()
    const focused = () => document.activeElement as HTMLElement
    expect(focused().getAttribute('data-day')).toBe('2020-03-10')
    const press = (key: string, extra = {}) => fireEvent.keyDown(focused(), { key, ...extra })
    press('ArrowRight')
    expect(focused().getAttribute('data-day')).toBe('2020-03-11')
    press('ArrowDown')
    expect(focused().getAttribute('data-day')).toBe('2020-03-18')
    press('ArrowLeft')
    press('ArrowUp')
    expect(focused().getAttribute('data-day')).toBe('2020-03-10')
    press('Home')
    expect(focused().getAttribute('data-day')).toBe('2020-03-09') // a Monday
    press('End')
    expect(focused().getAttribute('data-day')).toBe('2020-03-15') // the Sunday
    press('PageDown')
    expect(focused().getAttribute('data-day')).toBe('2020-04-15')
    press('PageUp', { shiftKey: true })
    expect(focused().getAttribute('data-day')).toBe('2019-04-15')
    press('Enter')
    fireEvent.click(focused())
    expect(seen).toEqual(['2019-04-15'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })
  it('days outside min and max cannot be chosen and keys stop at the edges; Escape closes and returns focus', () => {
    render(<DateHost seen={[]} min="2020-03-05" max="2020-03-20" />)
    const open = screen.getByRole('button', { name: /Choose start date from a calendar/ })
    fireEvent.click(open)
    const day = (d: string) => document.querySelector<HTMLButtonElement>(`[data-day="${d}"]`)!
    expect(day('2020-03-04').disabled).toBe(true)
    expect(day('2020-03-05').disabled).toBe(false)
    expect(day('2020-03-21').disabled).toBe(true)
    expect(day('2020-03-07').disabled).toBe(false) // a Saturday: allowed, the engine moves the start to the next trading day
    fireEvent.keyDown(document.activeElement!, { key: 'PageUp', shiftKey: true })
    expect((document.activeElement as HTMLElement).getAttribute('data-day')).toBe('2020-03-05')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })
})

describe('the choice between our controls and the browser\'s own', () => {
  const Both = () => {
    const [v, setV] = useState('a')
    const [d, setD] = useState('2020-03-10')
    return (
      <>
        <Select label="Fruit" value={v} onChange={(e) => setV(e.target.value)}>
          <option value="a">Apple</option>
          <option value="b">Banana</option>
        </Select>
        <DateInput label="Day" value={d} onChange={(e) => setD(e.target.value)} />
      </>
    )
  }
  it('a precise pointer (mouse, trackpad) gets our drop-down and calendar', () => {
    usePointer('fine')
    const { container } = render(<Both />)
    expect(container.querySelector('select')).toBeNull()
    expect(container.querySelector('input[type=date]')).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Fruit' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Choose day from a calendar/ })).toBeTruthy()
  })
  it('a touch device (coarse pointer) keeps the browser\'s own select and date field, same values', () => {
    usePointer('coarse')
    const { container } = render(<Both />)
    expect(container.querySelector('select')?.value).toBe('a')
    expect(container.querySelector<HTMLInputElement>('input[type=date]')?.value).toBe('2020-03-10')
    expect(container.querySelector('.dd-button')).toBeNull()
    fireEvent.change(container.querySelector('select')!, { target: { value: 'b' } })
    expect(container.querySelector('select')?.value).toBe('b')
  })
  it('a browser without matchMedia keeps the browser\'s own controls', () => {
    const was = window.matchMedia
    // @ts-expect-error simulating an old browser
    window.matchMedia = undefined
    try {
      const { container } = render(<Both />)
      expect(container.querySelector('select')).not.toBeNull()
      expect(container.querySelector('input[type=date]')).not.toBeNull()
    } finally {
      window.matchMedia = was
    }
  })
})

describe('the simulator gives the same answers with our controls as with the browser\'s own', () => {
  const run = (kind: 'fine' | 'coarse') => {
    usePointer(kind)
    const snap = flat()
    const { unmount, container } = render(<App snapshot={snap} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    const text = () => container.querySelector('[data-testid="figures"], .figures')?.textContent ?? ''
    if (kind === 'coarse') {
      fireEvent.change(container.querySelector('input[type=date]')!, { target: { value: snap.index[5].date } })
      const sel = container.querySelectorAll<HTMLSelectElement>('.inputs select')
      fireEvent.change(sel[0], { target: { value: sel[0].options[1].value } })
    } else {
      fireEvent.change(screen.getByPlaceholderText('YYYY-MM-DD'), { target: { value: snap.index[5].date } })
      fireEvent.click(screen.getAllByRole('combobox')[0])
      fireEvent.click(screen.getAllByRole('option')[1])
    }
    const out = container.querySelector('table.data')?.textContent ?? text()
    unmount()
    return out
  }
  it('a changed start date and a changed index give identical figures on both paths', () => {
    const a = run('coarse')
    const b = run('fine')
    expect(a.length).toBeGreaterThan(20)
    expect(b).toBe(a)
  })
})
