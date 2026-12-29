import { describe, expect, it } from 'vitest'
import { parseChart } from '../scripts/sources/prices.ts'

describe('price answers with timestamps but no close array', () => {
  const T0 = Date.parse('2026-12-01T12:00:00Z') / 1000
  const DAY = 86_400

  it('still reports the last bar date', () => {
    const answer = {
      chart: { error: null, result: [{ meta: { gmtoffset: 0 }, timestamp: [T0, T0 + DAY], indicators: { quote: [{}] } }] },
    }
    const series = parseChart(answer, 'AAA')
    expect(series.lastBarDate).toBe('2026-12-02')
    expect(series.rows).toEqual([])
    expect(series.droppedRows).toBe(2)
  })
})
