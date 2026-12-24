import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SettingsPanel } from '../src/ui/SettingsPanel.tsx'

afterEach(cleanup)

const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true })
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
}

describe('the settings panel', () => {
  const was = window.innerWidth
  afterEach(() => Object.defineProperty(window, 'innerWidth', { value: was, configurable: true }))

  const panel = () => screen.getByRole('textbox', { hidden: true }).closest('details')!
  const draw = () =>
    render(
      <SettingsPanel brief="x">
        <input aria-label="field" />
      </SettingsPanel>,
    )

  it('keeps the phone choice through a trip to a wide screen and back', () => {
    setWidth(390)
    draw()
    expect(panel().open).toBe(false)
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(true)
    setWidth(1000)
    expect(panel().open).toBe(true)
    setWidth(390)
    expect(panel().open).toBe(true) // the person had opened it
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(false)
    setWidth(1000)
    expect(panel().open).toBe(true)
    setWidth(390)
    expect(panel().open).toBe(false) // the person had closed it
  })

  it('stays open, with the focused and edited field in sight, when the screen becomes narrow', () => {
    setWidth(1000)
    draw()
    expect(panel().open).toBe(true)
    const field = screen.getByLabelText('field') as HTMLInputElement
    field.focus()
    fireEvent.change(field, { target: { value: '123' } })
    setWidth(390)
    expect(panel().open).toBe(true)
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('123')
    // closing it by hand is still possible, and it is remembered
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(false)
    setWidth(1000)
    setWidth(390)
    expect(panel().open).toBe(false)
  })

  it('closes on narrowing when no field inside has focus', () => {
    setWidth(1000)
    draw()
    setWidth(390)
    expect(panel().open).toBe(false)
  })

  it('stays open while a field is changed on a phone', () => {
    setWidth(320)
    draw()
    fireEvent.click(panel().querySelector('summary')!)
    const field = screen.getByLabelText('field') as HTMLInputElement
    field.focus()
    for (const v of ['1', '12', '123']) fireEvent.change(field, { target: { value: v } })
    expect(panel().open).toBe(true)
  })

  it('one click flips what is seen after the browser opened the closed panel by itself', () => {
    setWidth(390)
    draw()
    expect(panel().open).toBe(false)
    // Browser Find (or any native toggle) opens the details element without a click.
    act(() => {
      panel().open = true
      panel().dispatchEvent(new Event('toggle'))
    })
    expect(panel().open).toBe(true)
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(false)
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(true)
  })

  it('reconciles a width that crossed 700 px before the effect subscribed, keeping focus', () => {
    setWidth(1000)
    // This child narrows the window while the panel is first drawn (after its first render, before its effect), and takes focus.
    const Narrowing = () => {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
      return <input aria-label="field" ref={(el) => el?.focus()} />
    }
    render(
      <SettingsPanel brief="x">
        <Narrowing />
      </SettingsPanel>,
    )
    const field = screen.getByLabelText('field')
    expect(document.activeElement).toBe(field)
    expect(panel().open).toBe(true) // narrow now, and a field inside has focus: the panel stays open
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(false)
  })

  it('one click closes the panel even when the browser opened it a moment before (state not yet caught up)', () => {
    setWidth(390)
    draw()
    // The element is open natively and no toggle event has reached the component yet.
    panel().open = true
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(false)
    fireEvent.click(panel().querySelector('summary')!)
    expect(panel().open).toBe(true)
  })

  it('moves focus to the heading when the browser closes the panel while a field has focus', () => {
    setWidth(390)
    draw()
    fireEvent.click(panel().querySelector('summary')!)
    const field = screen.getByLabelText('field') as HTMLInputElement
    field.focus()
    expect(document.activeElement).toBe(field)
    act(() => {
      panel().open = false
      panel().dispatchEvent(new Event('toggle'))
    })
    expect(panel().open).toBe(false)
    expect(document.activeElement).toBe(panel().querySelector('summary'))
  })
})
