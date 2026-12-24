import type { IsoDate } from '../src/calc/dates.ts'
import type { PeriodKey } from './periods.ts'

/** One company box. `change` values are fractions (0.012 = +1.2%); null = "no data". */
export interface SnapshotCompany {
  /** Ticker as the list writes it, e.g. BRK.B */
  ticker: string
  name: string
  sector: string
  /** Percent of the whole SPY fund, as published on `weightsAsOf`. */
  weight: number
  /** Percent of the company holdings (all companies add to 100): the box size. */
  share: number
  /** Latest close on the market day (split-adjusted, dividends not counted); null = no price. */
  price: number | null
  changes: Record<PeriodKey, number | null>
}

export interface Snapshot {
  version: 1
  /** The last completed US trading day all prices are from. */
  marketDay: IsoDate
  /** When the refresh ran (UTC, ISO 8601). */
  refreshedAt: string
  /** The date of the weights file (may be one trading day before the market day). */
  weightsAsOf: IsoDate
  /** The trading day (or date for 1D) each period starts from. */
  periodStarts: Record<PeriodKey, IsoDate | null>
  companies: SnapshotCompany[]
  /** S&P 500 closes: `level` dividends reinvested (^SP500TR), `priceLevel` price only (^GSPC). */
  index: { date: IsoDate; level: number; priceLevel: number }[]
  /** RMB per US dollar. */
  fx: { date: IsoDate; rate: number }[]
}

export interface DroppedRow {
  /** What it was in the source ("fund row", "list entry", "index row", ...) */
  what: string
  name: string
  reason: string
  /** Fund weight in percent, when it has one. */
  weight?: number
}

export interface Diagnostic {
  weightedChange: number
  indexChange: number
  /** Gap in percentage points (absolute). */
  gapPp: number
  usedWeights: 'restated to previous close' | 'as published (dated the previous trading day)'
  companiesUsed: number
}

export interface Report {
  accepted: boolean
  /** Reasons the snapshot was rejected (empty when accepted). */
  failures: string[]
  warnings: string[]
  marketDay: IsoDate | null
  refreshedAt: string
  weightsAsOf: IsoDate | null
  fxLatest: IsoDate | null
  companiesExpected: number
  /** Companies in the snapshot with a price on the market day. */
  companiesMatched: number
  companiesInSnapshot: number
  unpriced: { ticker: string; weight: number }[]
  lacking5Y: string[]
  lacking10Y: string[]
  droppedRows: DroppedRow[]
  otherSector: string[]
  diagnostic: Diagnostic | null
  requestsMade: number
}
