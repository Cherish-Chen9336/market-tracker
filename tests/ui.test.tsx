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
})
