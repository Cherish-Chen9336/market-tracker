import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { App, NOTE, SCREENS } from '../src/App.tsx'

afterEach(cleanup)

describe('skeleton', () => {
  it('has three screens, each with the data-date line and the advice note', () => {
    render(<App />)
    expect(SCREENS).toHaveLength(3)
    for (const s of SCREENS) {
      fireEvent.click(screen.getByRole('button', { name: s.label }))
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(s.title)
      expect(screen.getByTestId('data-date').textContent).toContain('Data date')
      expect(screen.getByTestId('note').textContent).toBe(NOTE)
    }
  })
})
