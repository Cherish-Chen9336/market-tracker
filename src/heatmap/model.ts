import type { PeriodKey } from '../../scripts/periods.ts'
import type { Snapshot, SnapshotCompany } from '../../scripts/types.ts'
import { COLOUR_SCALE, colourFor, shortPercent } from './colors.ts'

export interface LeafInfo {
  ticker: string
  name: string
  sector: string
  share: number
  change: number | null
}

export interface TreeLeaf {
  name: string
  value: number
  itemStyle: { color: string }
  info: LeafInfo
}

export interface TreeSector {
  name: string
  value: number
  isSector: true
  children: TreeLeaf[]
}

/** Companies grouped by sector (largest sector first). The value of each box is the company's `share` from the snapshot, untouched. */
export function buildTree(snapshot: Snapshot, period: PeriodKey, onlySector?: string | null): TreeSector[] {
  const scale = COLOUR_SCALE[period]
  const bySector = new Map<string, TreeLeaf[]>()
  for (const c of snapshot.companies) {
    if (onlySector && c.sector !== onlySector) continue
    const change = c.changes[period]
    const leaf: TreeLeaf = {
      name: c.ticker,
      value: c.share,
      itemStyle: { color: colourFor(change, scale).colour },
      info: { ticker: c.ticker, name: c.name, sector: c.sector, share: c.share, change },
    }
    const list = bySector.get(c.sector)
    if (list) list.push(leaf)
    else bySector.set(c.sector, [leaf])
  }
  return [...bySector.entries()]
    .map(([name, children]) => ({
      name,
      value: children.reduce((sum, l) => sum + l.value, 0),
      isSector: true as const,
      children: children.sort((a, b) => b.value - a.value),
    }))
    .sort((a, b) => b.value - a.value)
}

export const sectorsOf = (snapshot: Snapshot): { name: string; share: number }[] =>
  buildTree(snapshot, '1D').map((s) => ({ name: s.name, share: s.value }))

/** Boxes with a name and a number that fit: the font size for a box of this size, or 0 when the label must be hidden. */
export function labelFontSize(width: number, height: number, ticker: string, change: number | null): number {
  const chars = Math.max(ticker.length, shortPercent(change).length)
  const byWidth = (width - 6) / (chars * 0.68)
  const byHeight = (height - 4) / 2.4
  const size = Math.min(byWidth, byHeight, 20)
  return size >= 7 ? Math.floor(size) : 0
}

/** Search: ticker or name contains the text (ignoring case); an exact or starting ticker comes first. */
export function searchCompanies(companies: SnapshotCompany[], text: string): SnapshotCompany[] {
  const q = text.trim().toLowerCase()
  if (!q) return []
  const rank = (c: SnapshotCompany): number => {
    const t = c.ticker.toLowerCase()
    const n = c.name.toLowerCase()
    if (t === q) return 0
    if (t.startsWith(q)) return 1
    if (n.startsWith(q)) return 2
    return 3
  }
  return companies
    .filter((c) => c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || b.share - a.share)
}

export type SortKey = 'share' | 'change' | 'name'

/** Sorted copy for the list. Missing changes always go last. */
export function sortCompanies(companies: SnapshotCompany[], key: SortKey, descending: boolean, period: PeriodKey): SnapshotCompany[] {
  const dir = descending ? -1 : 1
  return [...companies].sort((a, b) => {
    if (key === 'name') return dir * a.name.localeCompare(b.name) || a.ticker.localeCompare(b.ticker)
    if (key === 'share') return dir * (a.share - b.share) || a.ticker.localeCompare(b.ticker)
    const x = a.changes[period]
    const y = b.changes[period]
    if (x === null && y === null) return a.ticker.localeCompare(b.ticker)
    if (x === null) return 1
    if (y === null) return -1
    return dir * (x - y) || a.ticker.localeCompare(b.ticker)
  })
}

export interface LargestMoves {
  /** Companies with a change above zero, the biggest first. */
  gains: SnapshotCompany[]
  /** Companies with a change below zero, the biggest fall first. */
  losses: SnapshotCompany[]
  /** How many companies have no change for this period; they are in neither list. */
  noData: number
}

/**
 * The largest gains and losses of one period, picked from the changes that already exist (nothing is worked out here).
 * A gain is a change above zero, a loss below zero; companies at exactly zero or without data are left out. Equal changes are ordered
 * by the larger share, then by ticker. At most `count` of each; always the whole index, whatever the map is zoomed to.
 */
export function largestMoves(companies: SnapshotCompany[], period: PeriodKey, count: number): LargestMoves {
  const tie = (a: SnapshotCompany, b: SnapshotCompany) => b.share - a.share || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0)
  const withChange = companies.filter((c) => c.changes[period] !== null && Number.isFinite(c.changes[period]))
  const ch = (c: SnapshotCompany) => c.changes[period] as number
  const gains = withChange.filter((c) => ch(c) > 0).sort((a, b) => ch(b) - ch(a) || tie(a, b))
  const losses = withChange.filter((c) => ch(c) < 0).sort((a, b) => ch(a) - ch(b) || tie(a, b))
  return { gains: gains.slice(0, count), losses: losses.slice(0, count), noData: companies.length - withChange.length }
}
