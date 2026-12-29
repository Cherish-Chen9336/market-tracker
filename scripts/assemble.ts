import type { IsoDate } from '../src/calc/dates.ts'
import {
  checkNoDuplicates,
  checkNoFutureDates,
  checkSameDay,
  checkUnpriced,
  checkWeightTotal,
} from './gates.ts'
import { alignMarket } from '../src/calc/market.ts'
import { PERIOD_KEYS, periodStartDay, previousBusinessDay, type PeriodKey } from './periods.ts'
import type { ListedCompany } from './sources/companies.ts'
import type { RateRow } from './sources/fx.ts'
import type { PriceRow, PriceSeries } from './sources/prices.ts'
import type { Holdings } from './sources/weights.ts'
import type { DroppedRow, Report, Snapshot, SnapshotCompany } from './types.ts'

/** Everything downloaded in one run, before any checking. */
export interface Downloads {
  now: Date
  list: ListedCompany[]
  holdings: Holdings
  indexPrice: PriceSeries
  indexTotalReturn: PriceSeries
  fx: RateRow[]
  /** Price series by the list's ticker. null = the feed has nothing for that ticker. */
  companyPrices: Map<string, PriceSeries | null>
  requestsMade: number
  /** Tickers whose price answer arrived damaged (their entry in `companyPrices` is null). */
  damagedPrices?: Set<string>
}

/** New York date and clock for a moment: US markets are over for the day after 17:00 there (the close is 16:00). */
export function newYorkClock(now: Date): { today: IsoDate; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { today: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

/** The last calendar day that is completely over in New York (today after 17:00, otherwise yesterday). */
export function lastCompleteDay(now: Date): IsoDate {
  const { today, hour } = newYorkClock(now)
  if (hour >= 17) return today
  const d = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
  return d.toISOString().slice(0, 10)
}

/**
 * The most recent completed US weekday session expected at `now`: the last completed day,
 * moved back to Friday over a weekend. (Market holidays are not known here; on one the feed's
 * latest day stays earlier and a second refresh is simply allowed.)
 */
export function expectedMarketDay(now: Date): IsoDate {
  const day = lastCompleteDay(now)
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return weekday === 0 || weekday === 6 ? previousBusinessDay(day) : day
}

/** The shape of an ordinary stock ticker, share classes included (BRK.B, BF.B, GOOG). */
const STOCK_TICKER_SHAPE = /^[A-Z]{1,6}(\.[A-Z])?$/
/** Cash codes written where a ticker would be. */
const CASH_CODES = new Set(['USD', 'CASH', 'EUR', 'GBP', 'JPY', 'CAD', 'CHF'])
/** Contingent value rights: a payout claim, not a share. */
const CVR_NAME = /\b(CVR|CONTINGENT VALUE)\b/i
const CVR_TICKER = /(^|[.-])CVR$/

export type HoldingClass =
  | { kind: 'company'; listed: boolean }
  | { kind: 'other'; reason: string; ambiguous: boolean }

/**
 * Company or not. Membership in the company list decides first; then explicit non-equity
 * markers (foreign currency, no ticker, cash codes, CVRs); only then the ticker's shape,
 * and a shape-only match (not in the list) is reported as unmatched.
 */
export function classifyHolding(h: { name: string; ticker: string; currency: string }, listed: Set<string>): HoldingClass {
  if (h.currency !== 'USD') return { kind: 'other', reason: `not a US-dollar company holding (currency "${h.currency}")`, ambiguous: false }
  if (listed.has(h.ticker)) return { kind: 'company', listed: true }
  if (h.ticker === '' || h.ticker === '-') return { kind: 'other', reason: 'cash or other non-company row (no stock ticker)', ambiguous: false }
  if (CASH_CODES.has(h.ticker)) return { kind: 'other', reason: `cash row (code "${h.ticker}")`, ambiguous: false }
  if (CVR_TICKER.test(h.ticker) || CVR_NAME.test(h.name)) return { kind: 'other', reason: 'contingent value right, not a share', ambiguous: false }
  if (STOCK_TICKER_SHAPE.test(h.ticker)) return { kind: 'company', listed: false }
  return { kind: 'other', reason: `ambiguous: "${h.ticker}" is not in the company list and does not look like a stock ticker`, ambiguous: true }
}

export function isCompanyHolding(h: { name?: string; ticker: string; currency: string }, listed: Set<string>): boolean {
  return classifyHolding({ name: h.name ?? '', ticker: h.ticker, currency: h.currency }, listed).kind === 'company'
}

function lastDate(rows: { date: IsoDate }[]): IsoDate | null {
  return rows.length > 0 ? rows[rows.length - 1].date : null
}

/** The latest date in a series, counting bars without a usable price too. */
function latestBar(series: PriceSeries): IsoDate | null {
  const rowsDate = lastDate(series.rows)
  const barDate = series.lastBarDate ?? null
  return rowsDate && barDate ? (rowsDate > barDate ? rowsDate : barDate) : (rowsDate ?? barDate)
}

const NOT_PRICED: Record<PeriodKey, number | null> = { '1D': null, '1W': null, '1M': null, '3M': null, '6M': null, '1Y': null, '5Y': null, '10Y': null }

export function assemble(input: Downloads): { snapshot: Snapshot | null; report: Report } {
  const failures: string[] = []
  const warnings: string[] = []
  const dropped: DroppedRow[] = []
  const refreshedAt = input.now.toISOString()
  const complete = lastCompleteDay(input.now)
  const today = newYorkClock(input.now).today

  // --- no date in the future (checked on the raw downloads, before today's unfinished bar is cut) ---
  failures.push(
    ...checkNoFutureDates(
      [
        { what: 'The S&P 500 price index', date: latestBar(input.indexPrice) },
        { what: 'The S&P 500 dividends-reinvested index', date: latestBar(input.indexTotalReturn) },
        { what: 'The weights file', date: input.holdings.asOf },
        { what: 'The exchange rates', date: lastDate(input.fx) },
        ...[...input.companyPrices.entries()].map(([ticker, s]) => ({ what: `The prices of ${ticker}`, date: s ? latestBar(s) : null })),
      ],
      today,
    ),
  )

  // --- cut bars of a day that is not over yet ---
  const cut = (rows: PriceRow[]) => rows.filter((r) => r.date <= complete)
  const indexPrice = cut(input.indexPrice.rows)
  const indexTR = cut(input.indexTotalReturn.rows)
  const marketDay = lastDate(indexPrice)
  // Rates published after the market day (a US holiday, or the next day's rate) are set aside;
  // the latest one kept must then be the market day's or the business day before it (see checkSameDay).
  const fx = input.fx.filter((r) => r.date <= (marketDay ?? complete))

  // --- the fund's rows: companies versus cash and other non-company rows ---
  const listByTicker = new Map<string, ListedCompany>()
  for (const c of input.list) if (!listByTicker.has(c.ticker)) listByTicker.set(c.ticker, c)
  failures.push(...checkNoDuplicates(input.list.map((c) => c.ticker), 'the company list'))

  const listedTickers = new Set(listByTicker.keys())
  const unmatchedKept: string[] = []
  const ambiguousDropped: string[] = []
  const companyRows = input.holdings.holdings.filter((h) => {
    const c = classifyHolding(h, listedTickers)
    if (c.kind === 'other') {
      dropped.push({ what: 'fund row', name: h.currency !== 'USD' ? h.name : `${h.name} (${h.ticker})`, reason: c.reason, weight: h.weight })
      if (c.ambiguous) ambiguousDropped.push(`${h.name} (${h.ticker}, ${h.weight}%)`)
      return false
    }
    if (!c.listed) unmatchedKept.push(h.ticker)
    return true
  })
  if (unmatchedKept.length > 0) warnings.push(`In the fund file but not in the company list (kept as companies because the ticker looks like a stock): ${unmatchedKept.join(', ')}.`)
  if (ambiguousDropped.length > 0) warnings.push(`Fund rows that could not be classified were left out: ${ambiguousDropped.join('; ')}.`)
  failures.push(...checkNoDuplicates(companyRows.map((h) => h.ticker), 'the weights file'))
  failures.push(...checkWeightTotal(companyRows.map((h) => h.weight)))
  for (const h of companyRows) {
    if (h.weight < 0) failures.push(`${h.ticker} has a negative weight (${h.weight}).`)
  }

  const fundTickers = new Set(companyRows.map((h) => h.ticker))
  const listNotInFund = input.list.filter((c) => !fundTickers.has(c.ticker))
  for (const c of listNotInFund) dropped.push({ what: 'list entry', name: `${c.name} (${c.ticker})`, reason: 'in the company list but not in the fund file, so it has no weight' })

  // --- the one trading day ---
  const tradingDays = indexPrice.map((r) => r.date)
  const fxLatest = lastDate(fx)
  failures.push(
    ...checkSameDay({
      indexPriceDay: marketDay,
      indexTotalReturnDay: lastDate(indexTR),
      weightsAsOf: input.holdings.asOf,
      fxLatest,
      tradingDays,
      lastCompleteDay: complete,
    }),
  )

  const emptyReport = (): Report => ({
    accepted: false,
    failures,
    warnings,
    marketDay,
    refreshedAt,
    weightsAsOf: input.holdings.asOf,
    fxLatest,
    companiesExpected: input.list.length,
    companiesMatched: 0,
    companiesInSnapshot: 0,
    unpriced: [],
    lacking5Y: [],
    lacking10Y: [],
    droppedRows: dropped,
    otherSector: [],
    diagnostic: null,
    requestsMade: input.requestsMade,
  })
  if (!marketDay) return { snapshot: null, report: emptyReport() }

  // --- prices: end price on the market day, start price on each period's start day ---
  const periodStarts = Object.fromEntries(PERIOD_KEYS.map((k) => [k, periodStartDay(marketDay, k, tradingDays)])) as Record<PeriodKey, IsoDate | null>
  for (const k of PERIOD_KEYS) {
    if (periodStarts[k] === null) failures.push(`The S&P 500 history does not reach back far enough for the ${k} period.`)
  }

  const totalWeight = companyRows.reduce((a, h) => a + h.weight, 0)
  const companies: SnapshotCompany[] = []
  const otherSector: string[] = []
  const unpricedList: { ticker: string; weight: number }[] = []
  const lacking5Y: string[] = []
  const lacking10Y: string[] = []
  const dayCloses = new Map<string, Map<IsoDate, number>>()
  for (const h of companyRows) {
    const listed = listByTicker.get(h.ticker)
    const series = input.companyPrices.get(h.ticker)
    const closes = new Map<IsoDate, number>((series?.rows ?? []).filter((r) => r.date <= complete).map((r) => [r.date, r.close]))
    dayCloses.set(h.ticker, closes)
    const price = closes.get(marketDay) ?? null
    if (price === null) unpricedList.push({ ticker: h.ticker, weight: h.weight })
    const changes = { ...NOT_PRICED }
    if (price !== null) {
      for (const k of PERIOD_KEYS) {
        const start = periodStarts[k]
        const startPrice = start ? closes.get(start) : undefined
        if (startPrice !== undefined) changes[k] = price / startPrice - 1
      }
      if (changes['5Y'] === null) lacking5Y.push(h.ticker)
      if (changes['10Y'] === null) lacking10Y.push(h.ticker)
    }
    let sector = listed?.sector ?? ''
    if (sector === '') {
      sector = 'Other'
      otherSector.push(h.ticker)
    }
    companies.push({
      ticker: h.ticker,
      name: listed?.name || h.name,
      sector,
      weight: h.weight,
      share: totalWeight > 0 ? (h.weight / totalWeight) * 100 : 0,
      price,
      changes,
    })
  }
  failures.push(...checkUnpriced(companies.map((c) => ({ ticker: c.ticker, weight: c.weight, priced: c.price !== null }))))
  for (const c of companies) {
    if (c.price === null) {
      const series = input.companyPrices.get(c.ticker)
      const why = input.damagedPrices?.has(c.ticker)
        ? 'its price answer was damaged'
        : series === null || series === undefined
          ? 'the feed has no prices for it'
          : `its last price is not from ${marketDay}`
      dropped.push({ what: 'company price', name: `${c.name} (${c.ticker})`, reason: `no price on the market day: ${why}`, weight: c.weight })
    }
  }
  if (otherSector.length > 0) warnings.push(`No sector in the company list for ${otherSector.join(', ')}; shown under "Other".`)

  // --- both index versions on the same dates ---
  const trByDate = new Map(indexTR.map((r) => [r.date, r.close]))
  const priceByDate = new Map(indexPrice.map((r) => [r.date, r.close]))
  const index: Snapshot['index'] = []
  for (const r of indexPrice) {
    const tr = trByDate.get(r.date)
    if (tr === undefined) dropped.push({ what: 'index row', name: r.date, reason: 'price index has the day, dividends-reinvested index does not' })
    else index.push({ date: r.date, level: tr, priceLevel: r.close })
  }
  for (const r of indexTR) if (!priceByDate.has(r.date)) dropped.push({ what: 'index row', name: r.date, reason: 'dividends-reinvested index has the day, price index does not' })
  if (input.indexPrice.droppedRows + input.indexTotalReturn.droppedRows > 0) {
    dropped.push({ what: 'index row', name: 'empty days', reason: `${input.indexPrice.droppedRows + input.indexTotalReturn.droppedRows} index rows without a usable price` })
  }
  const emptyDays = [...input.companyPrices.values()].reduce((a, s) => a + (s?.droppedRows ?? 0), 0)
  if (emptyDays > 0) dropped.push({ what: 'company price rows', name: 'empty days', reason: `${emptyDays} daily rows without a usable price (they count as missing days)` })

  // --- diagnostic: weighted 1-day change of all companies against the index's 1-day change ---
  let diagnostic: Report['diagnostic'] = null
  const prevDay = periodStarts['1D']
  if (prevDay) {
    const restate = input.holdings.asOf === marketDay
    let num = 0
    let den = 0
    let used = 0
    for (const c of companies) {
      const r = c.changes['1D']
      if (r === null) continue
      const w = restate ? c.weight / (1 + r) : c.weight
      num += w * r
      den += w
      used++
    }
    const idx1 = (priceByDate.get(marketDay) as number) / (priceByDate.get(prevDay) as number) - 1
    if (den > 0) {
      const weightedChange = num / den
      const gapPp = Math.abs(weightedChange - idx1) * 100
      diagnostic = {
        weightedChange,
        indexChange: idx1,
        gapPp,
        usedWeights: restate ? 'restated to previous close' : 'as published (dated the previous trading day)',
        companiesUsed: used,
      }
      if (gapPp > 0.1) {
        warnings.push(`Check: the weighted 1-day change of the companies (${(weightedChange * 100).toFixed(3)}%) differs from the S&P 500's (${(idx1 * 100).toFixed(3)}%) by ${gapPp.toFixed(3)} percentage points (more than 0.1). Look into it.`)
      }
    }
  }

  // --- the simulator's own check: the rates must cover every index day (and be in order) ---
  if (index.length > 0) {
    try {
      alignMarket(index, fx)
    } catch (error) {
      failures.push(`The index and exchange rates do not line up for the simulator: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const accepted = failures.length === 0
  const report: Report = {
    accepted,
    failures,
    warnings,
    marketDay,
    refreshedAt,
    weightsAsOf: input.holdings.asOf,
    fxLatest,
    companiesExpected: input.list.length,
    companiesMatched: companies.filter((c) => c.price !== null).length,
    companiesInSnapshot: companies.length,
    unpriced: unpricedList,
    lacking5Y,
    lacking10Y,
    droppedRows: dropped,
    otherSector,
    diagnostic,
    requestsMade: input.requestsMade,
  }
  if (!accepted) return { snapshot: null, report }
  const snapshot: Snapshot = {
    version: 1,
    marketDay,
    refreshedAt,
    weightsAsOf: input.holdings.asOf,
    periodStarts,
    companies,
    index,
    fx,
  }
  return { snapshot, report }
}

/** First line of a report once its snapshot is live. */
export const SAVED_LINE = 'RESULT: snapshot ACCEPTED and saved.'
/** First line saved before publishing, true before and after it: a report left like this is unfinished. */
export const PUBLISHING_LINE = 'RESULT: snapshot accepted, publishing not yet confirmed.'

/** The accepted report as it is kept on disk until the snapshot is live. */
export function publishingReport(text: string): string {
  return text.replace(SAVED_LINE, PUBLISHING_LINE)
}

/**
 * What an unfinished report should say now, given the live snapshot (null = none readable).
 * The refresh time tells the two apart: the market day can be the same for two saves.
 */
export function settledReport(unfinished: string, live: { marketDay: IsoDate; refreshedAt: string } | null): string {
  const lines = unfinished.trimEnd().split('\n')
  const value = (label: string) => lines.find((l) => l.startsWith(label))?.slice(label.length)
  const marketDay = value('Market day (last completed US trading day): ')
  const refreshedAt = value('Refresh time (UTC): ')
  if (live && refreshedAt === live.refreshedAt) return [SAVED_LINE, ...lines.slice(1)].join('\n')
  return [
    'RESULT: the earlier refresh was interrupted before publishing.',
    `Its snapshot (market day ${marketDay ?? 'unknown'}, refresh attempted ${refreshedAt ?? 'at an unknown time'}) did not go live.`,
    ...(live
      ? ['The live snapshot is:', `Market day (last completed US trading day): ${live.marketDay}`, `Refresh time (UTC): ${live.refreshedAt}`]
      : ['There is no readable live snapshot.']),
  ].join('\n')
}

/** Plain-text report for the person running the refresh. */
export function formatReport(r: Report): string {
  const lines: string[] = []
  const list = (items: string[]) => (items.length === 0 ? 'none' : items.join(', '))
  lines.push(r.accepted ? SAVED_LINE : 'RESULT: snapshot REJECTED. The previous snapshot (if any) is kept.')
  for (const f of r.failures) lines.push(`  FAILED: ${f}`)
  lines.push(`Market day (last completed US trading day): ${r.marketDay ?? 'unknown'}`)
  lines.push(`Refresh time (UTC): ${r.refreshedAt}`)
  lines.push(`Weights file date: ${r.weightsAsOf ?? 'unknown'}   Latest exchange rate: ${r.fxLatest ?? 'unknown'}`)
  lines.push(`Companies expected (list): ${r.companiesExpected}   in snapshot: ${r.companiesInSnapshot}   matched with a price: ${r.companiesMatched}`)
  lines.push(`Without a price on the market day: ${r.unpriced.length === 0 ? 'none' : r.unpriced.map((u) => `${u.ticker} (${u.weight.toFixed(4)}%)`).join(', ')}`)
  lines.push(`Lacking 5Y history (${r.lacking5Y.length}): ${list(r.lacking5Y)}`)
  lines.push(`Lacking 10Y history (${r.lacking10Y.length}): ${list(r.lacking10Y)}`)
  lines.push(`Shown as "Other" sector (${r.otherSector.length}): ${list(r.otherSector)}`)
  lines.push(`Rows dropped (${r.droppedRows.length}):`)
  for (const d of r.droppedRows) lines.push(`  - ${d.what}: ${d.name}: ${d.reason}${d.weight !== undefined ? ` [weight ${d.weight}%]` : ''}`)
  if (r.diagnostic) {
    const d = r.diagnostic
    lines.push(
      `Check, 1-day change: companies weighted ${(d.weightedChange * 100).toFixed(3)}% (${d.companiesUsed} companies, weights ${d.usedWeights}) against S&P 500 ${(d.indexChange * 100).toFixed(3)}%; gap ${d.gapPp.toFixed(3)} percentage points`,
    )
  } else lines.push('Check, 1-day change: not computed.')
  for (const w of r.warnings) lines.push(`WARNING: ${w}`)
  lines.push(`Requests made (retries included): ${r.requestsMade}`)
  return lines.join('\n')
}

