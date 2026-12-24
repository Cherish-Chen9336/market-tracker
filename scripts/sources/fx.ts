import type { PoliteClient } from '../lib/http.ts'
import type { IsoDate } from '../../src/calc/dates.ts'

/** RMB per US dollar: Frankfurter version 1 (European Central Bank reference rates). */
export const FX_HOST = 'https://api.frankfurter.dev/v1/'

export interface RateRow {
  date: IsoDate
  rate: number
}

export function parseRates(json: unknown): RateRow[] {
  const rates = (json as { rates?: Record<string, Record<string, number>> } | null)?.rates
  if (!rates || typeof rates !== 'object') throw new Error('The exchange-rate answer has no "rates" part.')
  const rows: RateRow[] = []
  for (const [date, byCurrency] of Object.entries(rates)) {
    const rate = byCurrency?.CNY
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
      throw new Error(`The exchange-rate answer has a bad row for "${date}".`)
    }
    rows.push({ date, rate })
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : 1))
  if (rows.length === 0) throw new Error('The exchange-rate answer has no rows.')
  return rows
}

export async function fetchRates(client: PoliteClient, from: IsoDate, to: IsoDate): Promise<RateRow[]> {
  const text = await client.getText(`${FX_HOST}${from}..${to}?base=USD&symbols=CNY`)
  try {
    return parseRates(JSON.parse(text))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The exchange-rate answer is not readable data.')
    throw error
  }
}
