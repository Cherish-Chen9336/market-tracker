import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App, CALC_NOTE, NOTE, SCREENS } from '../src/App.tsx'

afterEach(cleanup)

describe('skeleton', () => {
  it('has three screens, each with the right advice note (the data date only where market data is used)', () => {
    render(<App />)
    expect(SCREENS).toHaveLength(3)
    for (const s of SCREENS) {
      fireEvent.click(screen.getByRole('button', { name: s.label }))
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(s.title)
      if (s.id === 'calculator') {
        expect(screen.queryByTestId('data-date')).toBeNull()
        expect(screen.getByTestId('note').textContent).toBe(CALC_NOTE)
      } else {
        expect(screen.getByTestId('data-date').textContent).toContain('US market close')
        expect(screen.getByTestId('note').textContent).toBe(NOTE)
      }
    }
  })
})
