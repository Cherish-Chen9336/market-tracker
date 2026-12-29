import path from 'node:path'
import { assemble, formatReport, expectedMarketDay, isCompanyHolding, lastCompleteDay, newYorkClock, publishingReport, PUBLISHING_LINE, settledReport, type Downloads } from './assemble.ts'
import { NotFoundError, PoliteClient, RefusedError } from './lib/http.ts'
import { addDays, FX_LEAD_DAYS, historyStart } from './periods.ts'
import { removeLeftovers, readReport, readSnapshot, readSnapshotStrictly, realFiles, REPORT_FILE, saveReport, stageSnapshot, type FileOps } from './snapshot-io.ts'
import { fetchCompanies } from './sources/companies.ts'
import { fetchRates } from './sources/fx.ts'
import { DamagedAnswerError, fetchPrices, INDEX_PRICE_SYMBOL, INDEX_TOTAL_RETURN_SYMBOL, yahooSymbol, type PriceSeries } from './sources/prices.ts'
import { fetchHoldings } from './sources/weights.ts'
import type { Report } from './types.ts'

export interface RefreshOptions {
  client: PoliteClient
  now?: Date
  dataDir: string
  force?: boolean
  files?: FileOps
  log?: (line: string) => void
}

export interface RefreshResult {
  outcome: 'saved' | 'rejected' | 'stopped' | 'skipped'
  text: string
  report: Report | null
}

/** This many companies with a damaged price answer stop the run: the feed itself looks broken. */
export const DAMAGED_COMPANIES_STOP = 3
const inWords = (n: number) => ['zero', 'one', 'two', 'three', 'four', 'five'][n] ?? String(n)

/** A run killed around publishing leaves a report that does not yet say what happened: say it now. */
async function settleReport(files: FileOps, dir: string): Promise<void> {
  const text = await readReport(files, dir)
  if (text?.split('\n')[0] !== PUBLISHING_LINE) return
  await saveReport(files, dir, settledReport(text, await readSnapshotStrictly(files, dir)))
}

/** Download everything, check it, and save a snapshot only if every gate passes. */
export async function runRefresh(options: RefreshOptions): Promise<RefreshResult> {
  const { client, dataDir } = options
  const files = options.files ?? realFiles
  const log = options.log ?? (() => {})
  const now = options.now ?? new Date()

  // Before anything else, the skip below included.
  try {
    await settleReport(files, dataDir)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const text = `STOPPED: the report of an interrupted refresh could not be brought up to date (${reason}). Nothing was downloaded or changed.\nTo recover: Fix the file or disk problem named above, then run again. If that is not possible, delete the unfinished report file ${REPORT_FILE} in the data folder, then run again.`
    return { outcome: 'stopped', text, report: null }
  }

  await removeLeftovers(files, dataDir)

  // At most one refresh per trading day, unless forced.
  const existing = await readSnapshot(files, dataDir)
  if (existing && !options.force && existing.marketDay >= expectedMarketDay(now)) {
    const text = `SKIPPED: the snapshot (market day ${existing.marketDay}, refreshed ${existing.refreshedAt}) is already up to date. Use --force to refresh anyway.`
    return { outcome: 'skipped', text, report: null }
  }

  // Kept outside the `try`, so that a run which stops later still names them.
  const damaged = new Map<string, string>()
  const damagedWarning = (ticker: string, kind: string, effect: string) => `${ticker}: damaged price answer: ${kind} ${effect}`

  try {
    const from = historyStart(lastCompleteDay(now))
    log('Company list and sectors...')
    const list = await fetchCompanies(client)
    log('SPY weights...')
    const holdings = await fetchHoldings(client)
    log('USD/RMB exchange rates...')
    const fx = await fetchRates(client, addDays(from, -FX_LEAD_DAYS), lastCompleteDay(now))
    log('S&P 500 index (price, then dividends reinvested)...')
    const indexPrice = await fetchPrices(client, INDEX_PRICE_SYMBOL, from, now)
    const indexTotalReturn = await fetchPrices(client, INDEX_TOTAL_RETURN_SYMBOL, from, now)

    const listed = new Set(list.map((c) => c.ticker))
    const tickers = holdings.holdings.filter((h) => isCompanyHolding(h, listed)).map((h) => h.ticker)
    const companyPrices = new Map<string, PriceSeries | null>()
    const noteFailures: string[] = []
    let n = 0
    for (const ticker of tickers) {
      if (companyPrices.has(ticker)) continue
      n++
      if (n % 25 === 0 || n === 1) log(`Prices ${n} of ${tickers.length} (${ticker})...`)
      try {
        companyPrices.set(ticker, await fetchPrices(client, yahooSymbol(ticker), from, now))
      } catch (error) {
        if (error instanceof NotFoundError) companyPrices.set(ticker, null)
        else if (error instanceof RefusedError) {
          if (client.stopped) throw error
          companyPrices.set(ticker, null)
          noteFailures.push(`${ticker}: ${error.message}`)
        } else if (error instanceof DamagedAnswerError) {
          // Nothing from a damaged answer is used: the company has no price, like any other without one.
          companyPrices.set(ticker, null)
          damaged.set(ticker, error.kind)
          const { today } = newYorkClock(now)
          if (error.afterYear9999 || (error.latestDay !== null && error.latestDay > today)) {
            const day = error.afterYear9999 ? 'a year after 9999' : error.latestDay
            throw new Error(`The damaged price answer for ${ticker} has a date in the future (${day}; today is ${today}).`, { cause: error })
          }
          if (damaged.size >= DAMAGED_COMPANIES_STOP) {
            throw new Error(`The price answers for ${[...damaged.keys()].join(', ')} were damaged: ${inWords(DAMAGED_COMPANIES_STOP)} or more damaged answers stop the run.`, { cause: error })
          }
        } else throw error
      }
    }
    for (const f of noteFailures) log(`  note: ${f}`)

    const downloads: Downloads = { now, list, holdings, indexPrice, indexTotalReturn, fx, companyPrices, requestsMade: client.requests, damagedPrices: new Set(damaged.keys()) }
    const { snapshot, report } = assemble(downloads)
    if (noteFailures.length > 0) report.warnings.push(`Prices could not be downloaded for: ${noteFailures.join('; ')}`)
    for (const [ticker, kind] of damaged) {
      report.warnings.push(damagedWarning(ticker, kind, snapshot ? 'The company is shown as "no data".' : 'The company counts as one without a price.'))
    }
    const text = formatReport(report)
    if (snapshot) {
      // Stage the snapshot, save a report that says "publishing not yet confirmed", publish with one rename,
      // and only then save the report that says "saved".
      // If anything before the rename fails, the previous snapshot is still the live one.
      const staged = await stageSnapshot(files, dataDir, snapshot)
      try {
        await saveReport(files, dataDir, publishingReport(text))
        await staged.commit()
      } catch (error) {
        await staged.discard()
        throw error
      }
      // The snapshot is live from here on, so a failure must not reach the "kept untouched" answer below.
      try {
        await saveReport(files, dataDir, text)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        const note = `WARNING: The new snapshot is live, but the report file could not be updated (${reason}). The next run will correct it.`
        return { outcome: 'saved', text: `${text}\n${note}`, report }
      }
      return { outcome: 'saved', text, report }
    }
    await saveReport(files, dataDir, text)
    return { outcome: 'rejected', text, report }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const stopped = error instanceof RefusedError
    const named = [...damaged].map(([ticker, kind]) => `\nWARNING: ${damagedWarning(ticker, kind, 'Nothing was saved.')}`).join('')
    const text = `${stopped ? 'STOPPED' : 'FAILED'}: ${reason}${named}\nThe previous snapshot (if any) is kept untouched. Requests made: ${client.requests}.`
    await saveReport(files, dataDir, text).catch(() => undefined)
    return { outcome: 'stopped', text, report: null }
  }
}

export const DEFAULT_DATA_DIR = path.resolve(import.meta.dirname, '..', 'data')
