import type { PoliteClient } from '../lib/http.ts'
import type { IsoDate } from '../../src/calc/dates.ts'

/**
 * Prices and the S&P 500 index: the Yahoo Finance chart feed (unofficial).
 * Its terms do not permit script downloads; the owner accepted that risk on 2026-12-24
 * for personal, educational use (see docs/data-sources.md).
 */
export const CHART_HOST = 'https://query1.finance.yahoo.com/v8/finance/chart/'
export const INDEX_PRICE_SYMBOL = '^GSPC'
export const INDEX_TOTAL_RETURN_SYMBOL = '^SP500TR'

export interface PriceRow {
  date: IsoDate
  close: number
}

export interface PriceSeries {
  symbol: string
  rows: PriceRow[]
  /** Daily rows the feed gave without a usable price (empty or not above zero). */
  droppedRows: number
  /** The latest bar's date, even when that bar has no usable price (for the future-date check). */
  lastBarDate?: IsoDate | null
}

/** The list's ticker spelling (BRK.B) as the feed writes it (BRK-B). */
export function yahooSymbol(ticker: string): string {
  return ticker.replace(/\./g, '-')
}

/** Null when the stamp does not give a plain YYYY-MM-DD date (for example, one sent in milliseconds). */
function toDate(timestamp: number, gmtoffset: number): IsoDate | null {
  const moment = new Date((timestamp + gmtoffset) * 1000)
  if (Number.isNaN(moment.getTime())) return null
  // A year outside four digits is written "+058947-07-..", which would sort before every real date.
  const date = moment.toISOString().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

/**
 * Read one chart answer. The `close` field is the price adjusted for share splits only;
 * the separate `adjclose` field also removes dividends and is deliberately NOT used,
 * because the heatmap shows price change, not total return.
 */
export function parseChart(json: unknown, symbol: string): PriceSeries {
  const chart = (json as { chart?: { result?: unknown[] | null; error?: { description?: string } | null } } | null)?.chart
  if (!chart) throw new Error(`${symbol}: the price answer has no "chart" part.`)
  if (chart.error) throw new Error(`${symbol}: the feed reported an error: ${chart.error.description ?? 'unknown'}.`)
  const result = chart.result?.[0] as
    | { meta?: { gmtoffset?: number }; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }
    | undefined
  if (!result) throw new Error(`${symbol}: the price answer has no result.`)
  const timestamps = result.timestamp
  const givenCloses = result.indicators?.quote?.[0]?.close
  if (!timestamps) {
    // Prices without their days are damage; neither is the feed's "no data".
    if (givenCloses?.length) throw new Error(`${symbol}: dates and prices do not line up.`)
    return { symbol, rows: [], droppedRows: 0, lastBarDate: null }
  }
  // No close array at all is read as every bar having an empty close, so the dates are still seen.
  const closes = givenCloses ?? timestamps.map(() => null)
  if (timestamps.length !== closes.length) throw new Error(`${symbol}: dates and prices do not line up.`)
  const gmtoffset = result.meta?.gmtoffset ?? 0
  // Every bar's date is checked on its own, whatever its close is: a future-dated bar with an
  // empty close must still be seen by the future-date gate (through `lastBarDate`).
  const bars = timestamps.map((timestamp, order) => {
    const date = typeof timestamp === 'number' && Number.isFinite(timestamp) ? toDate(timestamp, gmtoffset) : null
    if (date === null) throw new Error(`${symbol}: a bar has no readable date.`)
    const close = closes[order]
    const usable = typeof close === 'number' && Number.isFinite(close) && close > 0
    return { order, date, close: usable ? (close as number) : null }
  })
  bars.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order))
  const droppedRows = bars.filter((b) => b.close === null).length
  const lastBarDate = bars.length > 0 ? bars[bars.length - 1].date : null
  // One bar per exchange date. The feed sometimes repeats the latest day right after itself
  // (keep the later usable one); the same date in two places that are not next to each other is damage.
  const rows: PriceRow[] = []
  for (let i = 0; i < bars.length; ) {
    let j = i
    while (j + 1 < bars.length && bars[j + 1].date === bars[i].date) j++
    for (let k = i; k < j; k++) {
      if (bars[k + 1].order !== bars[k].order + 1) throw new Error(`${symbol}: two bars for ${bars[i].date} that are not next to each other.`)
    }
    for (let k = j; k >= i; k--) {
      const close = bars[k].close
      if (close !== null) {
        rows.push({ date: bars[i].date, close })
        break
      }
    }
    i = j + 1
  }
  return { symbol, rows, droppedRows, lastBarDate }
}

export function chartUrl(symbol: string, fromDate: IsoDate, now: Date): string {
  const period1 = Math.floor(Date.parse(`${fromDate}T00:00:00Z`) / 1000)
  const period2 = Math.floor(now.getTime() / 1000) + 86_400
  return `${CHART_HOST}${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d`
}

/**
 * An answer that arrived and that the reader refused. It still tells the refresh which days its
 * stamps name, so a date in the future is not lost along with the rest of the answer.
 */
export class DamagedAnswerError extends Error {
  /** What is wrong, in one line, without the symbol. */
  readonly kind: string
  /** The latest day named by a readable stamp; null if there is none. */
  readonly latestDay: IsoDate | null
  /** A stamp lies after the year 9999, which cannot be written as an ordinary date. */
  readonly afterYear9999: boolean

  constructor(symbol: string, cause: unknown, json: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause)
    const reason = message.startsWith(`${symbol}: `) ? message.slice(symbol.length + 2) : `the price answer is not laid out as expected (${message}).`
    // The reason can quote the feed's own words: keep them on one line, short, and unable to read as a saved result.
    const kind = reason.replace(/\s+/g, ' ').slice(0, 200).replaceAll('ACCEPTED', 'accepted')
    super(`${symbol}: ${kind}`, { cause })
    this.name = 'DamagedAnswerError'
    this.kind = kind
    const days = stampDays(json)
    this.latestDay = days.latestDay
    this.afterYear9999 = days.afterYear9999
  }
}

/** The days named by every stamp that is a number, read as `parseChart` reads them (seconds, the chart's own offset). */
function stampDays(json: unknown): { latestDay: IsoDate | null; afterYear9999: boolean } {
  const result = (json as { chart?: { result?: { meta?: { gmtoffset?: unknown }; timestamp?: unknown }[] } } | null | undefined)?.chart?.result?.[0]
  const given = result?.timestamp
  const stamps: unknown[] = Array.isArray(given) ? given : given !== null && typeof given === 'object' ? Object.values(given) : [given]
  const offset = result?.meta?.gmtoffset
  const gmtoffset = typeof offset === 'number' && Number.isFinite(offset) ? offset : 0
  let latestDay: IsoDate | null = null
  let afterYear9999 = false
  for (const stamp of stamps) {
    if (typeof stamp !== 'number') continue
    const date = toDate(stamp, gmtoffset)
    if (date === null) {
      // Too large to be a date: in the future if positive, plain damage if negative.
      if (stamp > 0) afterYear9999 = true
    } else if (latestDay === null || date > latestDay) latestDay = date
  }
  return { latestDay, afterYear9999 }
}

export async function fetchPrices(client: PoliteClient, symbol: string, fromDate: IsoDate, now: Date): Promise<PriceSeries> {
  const text = await client.getText(chartUrl(symbol, fromDate, now))
  let json: unknown
  try {
    try {
      json = JSON.parse(text)
    } catch {
      throw new Error(`${symbol}: the price answer is not readable data.`)
    }
    return parseChart(json, symbol)
  } catch (error) {
    throw new DamagedAnswerError(symbol, error, json)
  }
}
