import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App.tsx'
import { DateInput, Field, Select } from '../src/ui/Controls.tsx'
import { isOutOfSight } from '../src/ui/usePopup.ts'
import { Dropdown } from '../src/ui/Dropdown.tsx'
import { DatePicker } from '../src/ui/DatePicker.tsx'
import { doubled } from './fixtures/sim-snapshot.ts'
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
  it('a closed list opens on Home, End, letters and Alt+Down but chooses nothing; only Enter, Space or Tab choose, Escape cancels', () => {
    const seen: string[] = []
    render(<DropHost onValue={(v) => seen.push(v)} />)
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    fireEvent.keyDown(box, { key: 'End' })
    expect(box.getAttribute('aria-expanded')).toBe('true')
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[2].id)
    expect(seen).toEqual([])
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box.getAttribute('aria-expanded')).toBe('false')
    expect(seen).toEqual([]) // looking through the list changed nothing
    expect(box.textContent).toContain('Apple')
    fireEvent.keyDown(box, { key: 'b' })
    expect(box.getAttribute('aria-expanded')).toBe('true')
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1].id)
    expect(seen).toEqual([])
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(seen).toEqual(['b'])
    fireEvent.keyDown(box, { key: 'ArrowDown', altKey: true })
    expect(box.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(box, { key: 'Home' })
    fireEvent.keyDown(box, { key: 'Tab' })
    expect(seen).toEqual(['b', 'a'])
  })
  it('scrolls the active row into view when the list opens, and when the keys move it', () => {
    const calls: Element[] = []
    const was = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      calls.push(this)
    }
    try {
      render(<DropHost />)
      const box = screen.getByRole('combobox', { name: 'Fruit' })
      fireEvent.keyDown(box, { key: 'ArrowDown' })
      expect(calls.at(-1)?.textContent).toBe('Apple')
      fireEvent.keyDown(box, { key: 'End' })
      expect(calls.at(-1)?.textContent).toBe('Cherry')
    } finally {
      Element.prototype.scrollIntoView = was
    }
  })
  it('an Escape the open list handles goes no further (a panel around it stays open); the next Escape reaches the panel', () => {
    const outer: string[] = []
    render(
      <div onKeyDown={(e) => outer.push(e.key)}>
        <DropHost />
      </div>,
    )
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(outer).toEqual(['ArrowDown'])
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(outer).toEqual(['ArrowDown', 'Escape'])
  })
  it('the combobox is named by its visible label alone (the list is not part of the name)', () => {
    render(
      <Field label="Fruit basket">
        {(id) => <Select id={id} label="Fruit basket" value="a" onChange={() => {}}><option value="a">Apple</option><option value="b">Banana</option></Select>}
      </Field>,
    )
    // (coarse pointer by default: the native select is named by the label too)
    expect(screen.getByRole('combobox', { name: 'Fruit basket' })).toBeTruthy()
    cleanup()
    usePointer('fine')
    render(
      <Field label="Fruit basket">
        {(id) => <Select id={id} label="Fruit basket" value="a" onChange={() => {}}><option value="a">Apple</option><option value="b">Banana</option></Select>}
      </Field>,
    )
    const box = screen.getByRole('combobox', { name: 'Fruit basket' })
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getByRole('combobox', { name: 'Fruit basket' })).toBe(box)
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
    // A real key press on a button: the browser turns Enter into a click on that button, unless the page stopped the key.
    const day = focused()
    if (fireEvent.keyDown(day, { key: 'Enter' })) fireEvent.click(day)
    expect(seen).toEqual(['2019-04-15'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })
  it('days outside min and max cannot be chosen and keys stop at the edges; Escape closes and returns focus', () => {
    render(<DateHost seen={[]} min="2020-03-05" max="2020-03-20" />)
    const open = screen.getByRole('button', { name: /Choose start date from a calendar/ })
    fireEvent.click(open)
    const day = (d: string) => document.querySelector<HTMLButtonElement>(`[data-day="${d}"]`)!
    expect(day('2020-03-04').getAttribute('aria-disabled')).toBe('true')
    expect(day('2020-03-05').hasAttribute('aria-disabled')).toBe(false)
    expect(day('2020-03-21').getAttribute('aria-disabled')).toBe('true')
    expect(day('2020-03-07').hasAttribute('aria-disabled')).toBe(false) // a Saturday: allowed, the engine moves the start to the next trading day
    fireEvent.keyDown(document.activeElement!, { key: 'PageUp', shiftKey: true })
    expect((document.activeElement as HTMLElement).getAttribute('data-day')).toBe('2020-03-05')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })
})

describe('DatePicker details', () => {
  it('a day that does not exist counts as no date, like a browser date field: text stays, field is invalid, value is empty; a real day outside the data passes through', () => {
    const seen: string[] = []
    render(<DateHost seen={seen} min="2019-01-02" max="2021-06-30" />)
    const field = screen.getByPlaceholderText('YYYY-MM-DD') as HTMLInputElement
    for (const bad of ['2023-02-29', '2020-13-45', '2021-04-31', '2023-00-10']) {
      fireEvent.change(field, { target: { value: bad } })
      expect(field.value).toBe(bad)
      expect(field.getAttribute('aria-invalid')).toBe('true')
      expect(seen.at(-1)).toBe('')
    }
    fireEvent.change(field, { target: { value: '2024-02-29' } }) // a real leap day, outside the data: the engine will say so
    expect(field.getAttribute('aria-invalid')).toBeNull()
    expect(seen.at(-1)).toBe('2024-02-29')
    fireEvent.change(field, { target: { value: '1990-01-01' } })
    expect(seen.at(-1)).toBe('1990-01-01')
  })
  it('Escape on the calendar button or the typing field closes an open calendar and goes no further; Escape inside the calendar returns focus to the button', () => {
    const outer: string[] = []
    render(
      <div onKeyDown={(e) => outer.push(e.key)}>
        <DateHost seen={[]} />
      </div>,
    )
    const open = screen.getByRole('button', { name: /Choose start date from a calendar/ })
    fireEvent.click(open)
    fireEvent.keyDown(open, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(outer).toEqual([])
    fireEvent.click(open)
    fireEvent.keyDown(screen.getByPlaceholderText('YYYY-MM-DD'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(open)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(open)
    expect(outer).toEqual([]) // none of the three Escapes reached the panel around the picker
    fireEvent.keyDown(open, { key: 'Escape' }) // nothing open now: this one is for the panel
    expect(outer).toEqual(['Escape'])
  })
  it('focus leaving the calendar for the button (Shift+Tab) or for anywhere else closes it; a press on the button closes it once and does not reopen it', () => {
    render(
      <>
        <DateHost seen={[]} />
        <button>elsewhere</button>
      </>,
    )
    const open = screen.getByRole('button', { name: /Choose start date from a calendar/ })
    fireEvent.click(open)
    const day = document.activeElement as HTMLElement
    expect(day.getAttribute('data-day')).toBeTruthy()
    fireEvent.blur(day, { relatedTarget: open }) // Shift+Tab from the first control back to the button
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(open)
    fireEvent.blur(document.activeElement!, { relatedTarget: screen.getByRole('button', { name: 'elsewhere' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    // pressing the button while focus is in the calendar: mouse down (focus moves to the button), then click
    fireEvent.click(open)
    const inside = document.activeElement as HTMLElement
    fireEvent.mouseDown(open)
    fireEvent.blur(inside, { relatedTarget: open })
    fireEvent.click(open)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('the typing field is named by its visible label alone; hint, button and calendar are not part of the name', () => {
    usePointer('fine')
    render(<Field label="Start date">{(id) => <DateInput id={id} label="Start date" value="2020-03-10" onChange={() => {}} />}</Field>)
    const field = screen.getByRole('textbox', { name: 'Start date' })
    expect(field.getAttribute('aria-describedby')).toBeTruthy()
    expect(field.closest('label')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Choose start date from a calendar/ }))
    expect(screen.getByRole('textbox', { name: 'Start date' })).toBe(field)
    expect(document.querySelector('label')?.contains(screen.getByRole('dialog'))).toBe(false)
  })
  it('the chosen day is marked on the grid cell (aria-selected), today with aria-current, and today is the local calendar day', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2023, 5, 15, 23, 30)) // 15 June, late evening local time (already the 16th in UTC in some zones)
    try {
      const Host = () => {
        const [v, setV] = useState('2023-06-10')
        return <DatePicker label="Start date" value={v} onChange={(e) => setV(e.target.value)} />
      }
      render(<Host />)
      fireEvent.click(screen.getByRole('button', { name: /Choose start date from a calendar/ }))
      const cell = document.querySelector('[data-day="2023-06-10"]')!.closest('td')!
      expect(cell.getAttribute('aria-selected')).toBe('true')
      expect(document.querySelector('[data-day="2023-06-10"]')!.hasAttribute('aria-selected')).toBe(false)
      expect(document.querySelector('[data-day="2023-06-11"]')!.closest('td')!.getAttribute('aria-selected')).toBe('false')
      expect(document.querySelector('[aria-current="date"]')?.getAttribute('data-day')).toBe('2023-06-15')
    } finally {
      vi.useRealTimers()
    }
  })
  it('a press on a greyed day does not move focus off the days', () => {
    render(<DateHost seen={[]} min="2020-03-05" max="2020-03-20" />)
    fireEvent.click(screen.getByRole('button', { name: /Choose start date from a calendar/ }))
    const grey = document.querySelector<HTMLElement>('[data-day="2020-03-25"]')!
    expect(fireEvent.mouseDown(grey)).toBe(false) // the press is cancelled, so the browser leaves focus where it was
    const seen = document.querySelectorAll('[role=dialog]').length
    fireEvent.click(grey) // and a greyed day cannot be chosen
    expect(document.querySelectorAll('[role=dialog]').length).toBe(seen)
  })
})

describe('isOutOfSight', () => {
  const box = (l: number, t: number, r: number, b: number) => ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t, x: l, y: t, toJSON() {} }) as DOMRect
  const make = (anchor: DOMRect, clip?: { rect: DOMRect; overflow: string }) => {
    const parent = document.createElement('div')
    const el = document.createElement('div')
    parent.appendChild(el)
    document.body.appendChild(parent)
    el.getBoundingClientRect = () => anchor
    if (clip) {
      parent.getBoundingClientRect = () => clip.rect
      parent.style.overflow = clip.overflow
    }
    return { el, done: () => parent.remove() }
  }
  it('is true outside the window on either axis, or scrolled out of a box that clips it; false for a field partly in view', () => {
    const cases: [DOMRect, { rect: DOMRect; overflow: string } | undefined, boolean][] = [
      [box(10, 10, 110, 50), undefined, false],
      [box(10, -80, 110, -10), undefined, true], // above
      [box(10, 900, 110, 940), undefined, true], // below
      [box(-200, 10, -10, 50), undefined, true], // left (sideways scrolling)
      [box(1300, 10, 1400, 50), undefined, true], // right
      [box(10, -20, 110, 20), undefined, false], // partly in view
      [box(10, 300, 110, 340), { rect: box(0, 0, 500, 200), overflow: 'auto' }, true], // below the bottom of a scroll box
      [box(10, 150, 110, 190), { rect: box(0, 0, 500, 200), overflow: 'auto' }, false],
      [box(600, 100, 700, 140), { rect: box(0, 0, 500, 200), overflow: 'hidden' }, true], // out to the right of a clipping box
      [box(600, 100, 700, 140), { rect: box(0, 0, 500, 200), overflow: 'visible' }, false],
    ]
    for (const [anchor, clip, expected] of cases) {
      const { el, done } = make(anchor, clip)
      expect(isOutOfSight(el, 1000, 800), JSON.stringify([anchor.top, anchor.left, clip?.overflow])).toBe(expected)
      done()
    }
  })
  it('counts a field with no size (a page without layout) as seen', () => {
    const { el, done } = make(box(0, 0, 0, 0))
    expect(isOutOfSight(el, 1000, 800)).toBe(false)
    done()
  })
})

describe('the pointer changes while a control is in use', () => {
  const Host = () => {
    const [v, setV] = useState('a')
    const [d, setD] = useState('2020-03-10')
    return (
      <>
        <Field label="Fruit">
          {(id) => (
            <Select id={id} label="Fruit" value={v} onChange={(e) => setV(e.target.value)}>
              <option value="a">Apple</option>
              <option value="b">Banana</option>
            </Select>
          )}
        </Field>
        <Field label="Day">{(id) => <DateInput id={id} label="Day" value={d} onChange={(e) => setD(e.target.value)} />}</Field>
      </>
    )
  }
  it('fine to coarse with the list open: no error, the list is gone, focus is on the browser\'s own select', () => {
    usePointer('fine')
    const { container } = render(<Host />)
    const box = screen.getByRole('combobox', { name: 'Fruit' })
    box.focus()
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeTruthy()
    usePointer('coarse')
    expect(screen.queryByRole('listbox')).toBeNull()
    const native = container.querySelector('select')!
    expect(native).not.toBeNull()
    expect(document.activeElement).toBe(native)
    expect(native.value).toBe('a')
  })
  it('fine to coarse with a calendar day focused: focus lands on the browser\'s own date field; and back again', () => {
    usePointer('fine')
    const { container } = render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /Choose day from a calendar/ }))
    expect((document.activeElement as HTMLElement).getAttribute('data-day')).toBe('2020-03-10')
    usePointer('coarse')
    expect(screen.queryByRole('dialog')).toBeNull()
    const native = container.querySelector<HTMLInputElement>('input[type=date]')!
    expect(document.activeElement).toBe(native)
    expect(native.value).toBe('2020-03-10')
    usePointer('fine')
    expect(document.activeElement).toBe(screen.getByPlaceholderText('YYYY-MM-DD'))
  })
  it('a change while focus is elsewhere does not move focus', () => {
    usePointer('fine')
    render(
      <>
        <Host />
        <button>other</button>
      </>,
    )
    const other = screen.getByRole('button', { name: 'other' })
    other.focus()
    usePointer('coarse')
    expect(document.activeElement).toBe(other)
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
  // The two index series differ (dividends reinvested triples, price only doubles), so choosing the price-only index must change the figures.
  const run = (kind: 'fine' | 'coarse') => {
    usePointer(kind)
    const snap = doubled()
    const { unmount, container } = render(<App snapshot={snap} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    const figures = () => container.querySelector('table.data')?.textContent ?? ''
    const before = figures()
    const start = snap.index[5].date
    if (kind === 'coarse') {
      fireEvent.change(container.querySelector('input[type=date]')!, { target: { value: start } })
      const sel = container.querySelector<HTMLSelectElement>('.inputs select')!
      fireEvent.change(sel, { target: { value: 'price' } })
    } else {
      fireEvent.change(screen.getByRole('textbox', { name: 'Start date' }), { target: { value: start } })
      fireEvent.click(screen.getByRole('combobox', { name: 'Index' }))
      fireEvent.click(screen.getByRole('option', { name: /price change only/ }))
    }
    const after = figures()
    unmount()
    return { before, after }
  }
  it('a changed start date and the price-only index give a changed figure, identical on both paths', () => {
    const a = run('coarse')
    const b = run('fine')
    expect(a.before.length).toBeGreaterThan(20)
    expect(a.after).not.toBe(a.before)
    expect(b.before).toBe(a.before)
    expect(b.after).toBe(a.after)
  })
})
