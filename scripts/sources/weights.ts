import { readFirstSheet } from '../lib/xlsx.ts'
import type { PoliteClient } from '../lib/http.ts'
import type { IsoDate } from '../../src/calc/dates.ts'

/** Weights: State Street's daily SPY holdings file (an .xlsx workbook). */
export const WEIGHTS_URL = 'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx'

export interface Holding {
  name: string
  /** Ticker as written in the file, e.g. BRK.B, or "-" for cash. */
  ticker: string
  /** Percent of the whole fund, as published (all rows add to about 100). */
  weight: number
  currency: string
}

export interface Holdings {
  asOf: IsoDate
  holdings: Holding[]
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "As of 22-Dec-2026" -> "2026-12-22" */
export function parseAsOf(text: string): IsoDate {
  const m = /(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(text)
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1
  if (!m || month < 0) throw new Error(`The holdings file's date "${text}" is not in the form "As of 22-Dec-2026".`)
  const day = Number(m[1])
  const check = new Date(Date.UTC(Number(m[3]), month, day))
  if (check.getUTCMonth() !== month || check.getUTCDate() !== day) throw new Error(`The holdings file's date "${text}" is not a real date.`)
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseHoldings(xlsx: Buffer): Holdings {
  const rows = readFirstSheet(xlsx)
  const dateRow = rows.find((r) => /^holdings/i.test(r['A'] ?? ''))
  if (!dateRow) throw new Error('The holdings file has no "Holdings: As of ..." line.')
  const asOf = parseAsOf(dateRow['B'] ?? '')
  const headerIndex = rows.findIndex((r) => r['A'] === 'Name' && r['B'] === 'Ticker')
  if (headerIndex < 0) throw new Error('The holdings file has no header row (Name, Ticker, ...).')
  const header = rows[headerIndex]
  const col = (title: string): string => {
    const found = Object.entries(header).find(([, v]) => v === title)
    if (!found) throw new Error(`The holdings file has no "${title}" column.`)
    return found[0]
  }
  const nameCol = col('Name')
  const tickerCol = col('Ticker')
  const weightCol = col('Weight')
  const currencyCol = col('Local Currency')
  const holdings: Holding[] = []
  for (const row of rows.slice(headerIndex + 1)) {
    // A wholly blank row only separates: holdings may follow it.
    if (Object.values(row).every((v) => v.trim() === '')) continue
    const weightText = (row[weightCol] ?? '').trim()
    const ticker = (row[tickerCol] ?? '').trim()
    if (weightText === '') {
      // A company row (it has a ticker) without a weight is a damaged file, never skipped silently.
      if (ticker !== '') throw new Error(`The holdings file has a row for "${ticker}" (${row[nameCol] ?? ''}) with no weight.`)
      if (holdings.length > 0) break // no ticker and no weight after the holdings: the footer starts
      continue
    }
    const weight = Number(weightText)
    if (!Number.isFinite(weight)) throw new Error(`A weight in the holdings file is not a number: "${weightText}" (row "${ticker}").`)
    holdings.push({ name: row[nameCol] ?? '', ticker, weight, currency: row[currencyCol] ?? '' })
  }
  if (holdings.length === 0) throw new Error('The holdings file has no holdings rows.')
  return { asOf, holdings }
}

export async function fetchHoldings(client: PoliteClient): Promise<Holdings> {
  return parseHoldings(await client.get(WEIGHTS_URL))
}
