/**
 * Invented sample files for the refresh script. Nothing here is real market data.
 * `makeWorld` writes a small pretend market (55 companies, weekdays from 2016-12-01 to the
 * market day, prices growing 0.1% a day) as the same kinds of files the real sources give:
 * a company list (csv), a holdings workbook (xlsx), price answers (json) and exchange rates (json).
 * Tests change one thing in the spec, or break one file, to see a gate react.
 */
import { deflateRawSync, crc32 } from 'node:zlib'
import { parseCompanies, type ListedCompany } from '../../scripts/sources/companies.ts'
import type { RateRow } from '../../scripts/sources/fx.ts'
import { parseChart, type PriceSeries } from '../../scripts/sources/prices.ts'
import { parseHoldings, type Holdings } from '../../scripts/sources/weights.ts'
import type { Downloads } from '../../scripts/assemble.ts'

// ---------- a tiny .xlsx writer ----------

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function colLetter(i: number): string {
  return String.fromCharCode(65 + i)
}

/** Rows of cells (string = text, number = number, undefined = empty) into a one-sheet .xlsx file. */
export function makeXlsx(rows: (string | number | undefined)[][]): Buffer {
  const shared: string[] = []
  const sharedIndex = new Map<string, number>()
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => {
          const ref = `${colLetter(c)}${r + 1}`
          if (cell === undefined) return ''
          if (typeof cell === 'number') return `<c r="${ref}" t="n"><v>${cell}</v></c>`
          if (!sharedIndex.has(cell)) {
            sharedIndex.set(cell, shared.length)
            shared.push(cell)
          }
          return `<c r="${ref}" t="s"><v>${sharedIndex.get(cell)}</v></c>`
        })
        .join('')
      return cells === '' ? `<row r="${r + 1}"/>` : `<row r="${r + 1}">${cells}</row>`
    })
    .join('')
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const files: [string, string][] = [
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['xl/sharedStrings.xml', `<?xml version="1.0"?><sst ${ns}>${shared.map((s) => `<si><t xml:space="preserve">${xmlEscape(s)}</t></si>`).join('')}</sst>`],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet ${ns}><sheetData>${sheetRows}</sheetData></worksheet>`],
  ]
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8')
    const packed = deflateRawSync(data)
    const nameBuf = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(20, 4)
    dir.writeUInt16LE(20, 6)
    dir.writeUInt16LE(8, 10)
    dir.writeUInt32LE(crc32(data), 16)
    dir.writeUInt32LE(packed.length, 20)
    dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBuf.length, 28)
    dir.writeUInt32LE(offset, 42)
    parts.push(local, nameBuf, packed)
    central.push(dir, nameBuf)
    offset += local.length + nameBuf.length + packed.length
  }
  const centralBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, centralBuf, end])
}

// ---------- the pretend market ----------

export interface SpecCompany {
  ticker: string
  name: string
  /** '' = the list gives no sector. */
  sector: string
  /** Percent of the fund. */
  weight: number
  /** Leave the company out of the company list (but keep it in the fund file). */
  notInList?: boolean
  /** The price feed has nothing for it (404). */
  noPrices?: boolean
  /** First trading day it has prices (a recent listing). */
  firstPriceDay?: string
  /** Trading days it has no price on (the feed leaves the day out). */
  missingDays?: string[]
  /** Its last price is from this earlier day. */
  lastPriceDay?: string
  /** Change the close on the market day by this factor (a big last-day move). */
  lastDayFactor?: number
}

export interface Spec {
  /** The last trading day in the index. */
  marketDay: string
  /** The moment the refresh runs. */
  now: string
  holdingsAsOf: string
  /** Weekdays that are market holidays (no bars anywhere). */
  holidays: string[]
  companies: SpecCompany[]
  /** Extra rows in the fund file after the companies (cash, futures...). */
  extraHoldings: { name: string; ticker: string; weight: number; currency: string }[]
  fxLastDay: string
  totalReturnLastDay?: string
  /** Extra bars after the market day for the price index (for a future-date test). */
  indexExtraDays?: string[]
}

export const FIRST_DAY = '2016-12-01'

export function weekdaysBetween(from: string, to: string, holidays: string[] = []): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (d <= end) {
    const dow = d.getUTCDay()
    const iso = d.toISOString().slice(0, 10)
    if (dow !== 0 && dow !== 6 && !holidays.includes(iso)) out.push(iso)
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

const SECTORS = ['Information Technology', 'Health Care', 'Financials', 'Energy']

/** 55 companies, weights adding to exactly 100 (the first is the largest). */
export function defaultCompanies(): SpecCompany[] {
  const out: SpecCompany[] = []
  const raw = Array.from({ length: 55 }, (_, i) => 56 - i) // 56 ... 2
  const sum = raw.reduce((a, b) => a + b, 0)
  for (let i = 0; i < 55; i++) {
    out.push({
      ticker: `T${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`, // TAA, TAB, ... (letters only, like real tickers)
      name: `Invented Company ${i + 1} Inc.`,
      sector: SECTORS[i % SECTORS.length],
      weight: (raw[i] / sum) * 100,
    })
  }
  return out
}

export function defaultSpec(): Spec {
  return {
    marketDay: '2026-12-23',
    // 09:00 in New York on the 24th: the 23rd is the last completed day.
    now: '2026-12-24T14:00:00Z',
    holdingsAsOf: '2026-12-22',
    holidays: [],
    companies: defaultCompanies(),
    extraHoldings: [{ name: 'US DOLLAR', ticker: '-', weight: 0.27, currency: 'USD' }],
    fxLastDay: '2026-12-23',
  }
}

/** Closes grow 0.1% per trading day, counted from the first day. */
export function growth(i: number): number {
  return Math.pow(1.001, i)
}

export interface World {
  spec: Spec
  /** Trading days of the price index. */
  days: string[]
  listCsv: string
  holdingsXlsx: Buffer
  charts: Map<string, unknown>
  fxJson: unknown
}

function chartJson(symbol: string, rows: { date: string; close: number | null; adjclose?: number | null }[]): unknown {
  return {
    chart: {
      error: null,
      result: [
        {
          meta: { symbol, gmtoffset: -18000, timezone: 'EST' },
          // 09:30 New York local time, written as a UTC moment, like the real feed
          timestamp: rows.map((r) => Math.floor(Date.parse(`${r.date}T09:30:00Z`) / 1000) + 18000),
          indicators: {
            quote: [{ close: rows.map((r) => r.close) }],
            adjclose: [{ adjclose: rows.map((r) => r.adjclose ?? r.close) }],
          },
        },
      ],
    },
  }
}

export function makeWorld(spec: Spec = defaultSpec()): World {
  const days = weekdaysBetween(FIRST_DAY, spec.marketDay, spec.holidays)
  const dayIndex = new Map(days.map((d, i) => [d, i]))
  const headerLine = 'Symbol,Security,GICS Sector,GICS Sub-Industry,Headquarters Location,Date added,CIK,Founded'
  const listCsv =
    [headerLine, ...spec.companies.filter((c) => !c.notInList).map((c) => `${c.ticker},"${c.name}",${c.sector},Sub,"City, State",2000-01-01,1,1900`)].join('\n') + '\n'

  const holdingRows: (string | number | undefined)[][] = [
    ['Fund Name:', 'Invented Fund'],
    ['Ticker Symbol:', 'INV'],
    ['Holdings:', `As of ${formatAsOf(spec.holdingsAsOf)}`],
    [],
    ['Name', 'Ticker', 'Identifier', 'SEDOL', 'Weight', 'Sector', 'Shares Held', 'Local Currency'],
    ...spec.companies.map((c) => [c.name.toUpperCase(), c.ticker, 'ID', 'SEDOL', c.weight, '-', 1000, 'USD']),
    ...spec.extraHoldings.map((h) => [h.name, h.ticker, 'ID', '-', h.weight, '-', 1, h.currency]),
    [],
    ['Invented footer text that is not a holding.'],
  ]
  const holdingsXlsx = makeXlsx(holdingRows)

  const charts = new Map<string, unknown>()
  const level = (base: number, i: number) => base * growth(i)
  const indexDays = [...days, ...(spec.indexExtraDays ?? [])]
  const indexClose = (base: number, d: string) => {
    const i = dayIndex.get(d)
    return i === undefined ? base * growth(days.length) : level(base, i)
  }
  charts.set('^GSPC', chartJson('^GSPC', indexDays.map((d) => ({ date: d, close: indexClose(1000, d) }))))
  const trDays = spec.totalReturnLastDay ? days.filter((d) => d <= (spec.totalReturnLastDay as string)) : days
  charts.set('^SP500TR', chartJson('^SP500TR', trDays.map((d) => ({ date: d, close: level(2000, dayIndex.get(d) as number) }))))
  spec.companies.forEach((c, k) => {
    if (c.noPrices) return
    const own = days.filter(
      (d) => (!c.firstPriceDay || d >= c.firstPriceDay) && (!c.lastPriceDay || d <= c.lastPriceDay) && !(c.missingDays ?? []).includes(d),
    )
    charts.set(
      c.ticker.replace(/\./g, '-'),
      chartJson(
        c.ticker,
        own.map((d) => ({ date: d, close: level(10 + k, dayIndex.get(d) as number) * (d === spec.marketDay ? (c.lastDayFactor ?? 1) : 1) })),
      ),
    )
  })

  const fxDays = weekdaysBetween('2016-11-01', spec.fxLastDay, spec.holidays)
  const rates: Record<string, { CNY: number }> = {}
  for (const d of fxDays) rates[d] = { CNY: 6.5 }
  const fxJson = { amount: 1, base: 'USD', start_date: fxDays[0], end_date: spec.fxLastDay, rates }
  return { spec, days, listCsv, holdingsXlsx, charts, fxJson }
}

function formatAsOf(iso: string): string {
  const [y, m, d] = iso.split('-')
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${d}-${months[Number(m) - 1]}-${y}`
}

/** Read the files the way the script reads them: with the real parsers. */
export function downloadsFrom(world: World, tweak?: (d: Downloads) => void): Downloads {
  const list: ListedCompany[] = parseCompanies(world.listCsv)
  const holdings: Holdings = parseHoldings(world.holdingsXlsx)
  const companyPrices = new Map<string, PriceSeries | null>()
  for (const h of holdings.holdings) {
    const json = world.charts.get(h.ticker.replace(/\./g, '-'))
    if (json !== undefined) companyPrices.set(h.ticker, parseChart(json, h.ticker))
    else if (/^[A-Z]/.test(h.ticker)) companyPrices.set(h.ticker, null)
  }
  const fxRows: RateRow[] = Object.entries((world.fxJson as { rates: Record<string, { CNY: number }> }).rates)
    .map(([date, v]) => ({ date, rate: v.CNY }))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  const downloads: Downloads = {
    now: new Date(world.spec.now),
    list,
    holdings,
    indexPrice: parseChart(world.charts.get('^GSPC'), '^GSPC'),
    indexTotalReturn: parseChart(world.charts.get('^SP500TR'), '^SP500TR'),
    fx: fxRows,
    companyPrices,
    requestsMade: 0,
  }
  tweak?.(downloads)
  return downloads
}
