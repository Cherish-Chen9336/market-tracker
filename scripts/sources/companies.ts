import { parseCsv } from '../lib/csv.ts'
import type { PoliteClient } from '../lib/http.ts'

/** Company list and sectors: the open `datasets/s-and-p-500-companies` list (built from Wikipedia). */
export const COMPANIES_URL = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv'

export interface ListedCompany {
  /** Ticker as written in the list, e.g. BRK.B */
  ticker: string
  name: string
  /** Empty string when the list gives none. */
  sector: string
}

export function parseCompanies(csvText: string): ListedCompany[] {
  const rows = parseCsv(csvText)
  if (rows.length === 0) throw new Error('The company list is empty.')
  for (const need of ['Symbol', 'Security', 'GICS Sector']) {
    if (!(need in rows[0])) throw new Error(`The company list has no "${need}" column.`)
  }
  return rows.map((r) => ({ ticker: r['Symbol'], name: r['Security'], sector: r['GICS Sector'] }))
}

export async function fetchCompanies(client: PoliteClient): Promise<ListedCompany[]> {
  return parseCompanies(await client.getText(COMPANIES_URL))
}
