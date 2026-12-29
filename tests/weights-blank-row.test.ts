import { describe, expect, it } from 'vitest'
import { parseHoldings } from '../scripts/sources/weights.ts'
import { makeXlsx } from './fixtures/world.ts'

describe('holdings workbook with a blank separator row', () => {
  it('reads the holdings after the blank row, and still leaves out the footer', () => {
    const parsed = parseHoldings(
      makeXlsx([
        ['Holdings:', 'As of 02-Jan-2026'],
        [],
        ['Name', 'Ticker', 'Weight', 'Local Currency'],
        ['ALPHA INC', 'AAA', 60.5, 'USD'],
        [],
        ['BETA INC', 'BBB', 39.5, 'USD'],
        [],
        ['Invented footer text.'],
      ]),
    )
    expect(parsed.holdings.map((h) => h.ticker)).toEqual(['AAA', 'BBB'])
  })
})
