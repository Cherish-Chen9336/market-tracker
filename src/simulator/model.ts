import type { Snapshot } from '../../scripts/types.ts'
import {
  CalcError,
  EQUAL_TIERS,
  GROWING_TIERS,
  MAX_TIERS,
  alignMarket,
  buyDipTiers,
  buyDipsWithSignals,
  checkPurchasesFit,
  comparePlans,
  daysInMonth,
  dollarCostAveraging,
  fallFromHigh,
  formatDate,
  lumpSum,
  parseDate,
  separateWindows,
  simpleDipLevels,
  simulate,
  simulateWindows,
  summariseWindows,
  type AfterNewHigh,
  type Day,
  type DipPlanSpec,
  type DipSignal,
  type HighKind,
  type PlanKey,
  type PlanRow,
  type Purchase,
  type IsoDate,
  type Simulation,
  type StrategyResult,
  type Tier,
  type WindowSimulation,
  type WindowsSummary,
} from '../calc/index.ts'
import { formatPctSigned, formatRmbPlain } from '../format.ts'

export type IndexMode = 'total' | 'price'
export type DcaWindow = 'whole' | '12' | '36'

export const INDEX_MODES: { id: IndexMode; label: string }[] = [
  { id: 'total', label: 'S&P 500 with dividends reinvested' },
  { id: 'price', label: 'S&P 500 price change only' },
]

export type DipPlan = 'tiers' | 'simple'

/** One row of the tier editor, as typed: the fall in percent and the share of the dip money in percent. */
export interface TierRow {
  fall: string
  share: string
}

/** The fall as typed text, in percent, without arithmetic dust (0.15 is "15"). */
const percentText = (fraction: number) => String(Number((fraction * 100).toFixed(6)))
export const tierRows = (tiers: readonly Tier[]): TierRow[] => tiers.map((t) => ({ fall: percentText(t.fall), share: String(t.share) }))

export const DEFAULTS = {
  amount: '100000',
  dcaWindow: 'whole' as DcaWindow,
  dipPercent: '10',
  parts: '4',
  mode: 'total' as IndexMode,
  /** When the simulator opens, the dip line is the Tiers plan, 5/10/15/20/30% with 20% each. Simple stays one click away. */
  dipPlan: 'tiers' as DipPlan,
  tiers: tierRows(EQUAL_TIERS),
  startPercent: '0',
  afterNewHigh: 'again' as AfterNewHigh,
  high: 'start' as HighKind,
}

/** The two ready-made tier lists the editor can fill in. */
export const TIER_PRESETS = { equal: tierRows(EQUAL_TIERS), growing: tierRows(GROWING_TIERS) } as const

/** What the person typed. Kept as text so an empty or half-typed box can be answered with a message. */
export interface SimInputs {
  amount: string
  start: string
  mode: IndexMode
  dcaWindow: DcaWindow
  /** Simple plan: dip size and number of parts. */
  dipPercent: string
  parts: string
  /** The dip plan. Left out, it is the Simple plan (inputs written before the Tiers plan existed). */
  dipPlan?: DipPlan
  /** Tiers plan. */
  tiers?: TierRow[]
  startPercent?: string
  afterNewHigh?: AfterNewHigh
  high?: HighKind
}

export const STRATEGIES = [
  { key: 'lumpSum', name: 'Lump sum' },
  { key: 'dollarCostAveraging', name: 'Dollar-cost averaging' },
  { key: 'buyDips', name: 'Buying dips' },
] as const
export type StrategyKey = (typeof STRATEGIES)[number]['key']

/** The date ten years before the last data date (29 February becomes 28 February), but never before the first data date. */
export function defaultStartDate(snapshot: Snapshot): IsoDate | null {
  const first = snapshot.index[0]?.date
  const last = snapshot.index[snapshot.index.length - 1]?.date
  if (!first || !last) return null
  const { year, month, day } = parseDate(last)
  const target = formatDate(year - 10, month, Math.min(day, daysInMonth(year - 10, month)))
  return target < first ? first : target
}

/** Index closes joined with exchange rates; the holding is valued with the chosen index. */
export function buildDays(snapshot: Snapshot, mode: IndexMode): Day[] {
  const index = snapshot.index.map((r) => ({ date: r.date, level: mode === 'total' ? r.level : r.priceLevel, priceLevel: r.priceLevel }))
  return alignMarket(index, snapshot.fx)
}

const PLAIN_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/
const GROUPED_NUMBER = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/

/** The largest money amount accepted: 1,000,000,000,000 RMB, so that cents stay exactly representable. */
export const MAX_AMOUNT = 1_000_000_000_000

const cap = (what: string) => `${what.charAt(0).toUpperCase()}${what.slice(1)}`

/**
 * A number typed by a person. Accepts plain numbers (1000.5) and thousands grouping (1,000.50) where every
 * group has exactly 3 digits. Anything else with a comma or a space inside is refused: "7,5" is not 75.
 * Leading and trailing spaces are ignored. Returns a message instead of a number when it cannot be read.
 */
export function readNumber(text: string, what: string): { value: number } | { message: string } {
  const trimmed = text.trim()
  if (trimmed === '') return { message: `Enter ${what}.` }
  const plain = PLAIN_NUMBER.test(trimmed)
  const grouped = GROUPED_NUMBER.test(trimmed)
  if (!plain && !grouped) {
    if (/[,\s]/.test(trimmed)) {
      return { message: `${cap(what)} must be a number: use a dot for decimals, e.g. 7.5, and commas only for thousands in groups of 3 digits, e.g. 1,000.50. Spaces inside a number are not allowed.` }
    }
    return { message: `${cap(what)} must be a number (digits only), not "${trimmed}".` }
  }
  const value = Number(trimmed.replace(/,/g, ''))
  if (!Number.isFinite(value)) return { message: `${cap(what)} is too large.` }
  return { value }
}

/** A money amount in RMB: a number with at most 2 decimals (checked on the typed text) and at most 1,000,000,000,000. */
export function readMoney(text: string, what: string): { value: number } | { message: string } {
  const n = readNumber(text, what)
  if ('message' in n) return n
  const decimals = text.trim().split('.')[1] ?? ''
  if (decimals.length > 2) return { message: `${cap(what)} must be in whole cents (at most 2 decimals), e.g. 100.25.` }
  if (Math.abs(n.value) > MAX_AMOUNT) return { message: `${cap(what)} is too large: use at most 1,000,000,000,000 RMB.` }
  return n
}

export const MAX_PARTS = 100

/** What the two dip charts and the signals table draw. The same for both plans: Simple is the same signal loop with one part per level. */
export interface DipDetails {
  plan: DipPlan
  /** Every signal, in order. */
  signals: DipSignal[]
  /** Fall below the high on each day from the start day (0 on new-high days), from the engine's own helper. */
  falls: { date: IsoDate; high: number; fall: number }[]
  /** One dashed line per tier: the fall (a fraction) and what the line is called. */
  tiers: { fall: number; label: string; share: string }[]
  high: HighKind
}

export interface SimOutput {
  days: Day[]
  sim: Simulation
  amount: number
  startDay: IsoDate
  /** The start date as typed (it may be a weekend): the plans table uses it so monthly buying runs on the same days as the headline. */
  enteredStart: string
  endDay: IsoDate
  windowMonths: number | null
  /** Simple plan only (null for the Tiers plan). */
  dipPercent: number | null
  parts: number | null
  dipPlan: DipPlan
  /** The Tiers plan's settings as read (empty for the Simple plan). */
  tiers: Tier[]
  startPercent: number
  afterNewHigh: AfterNewHigh
  dips: DipDetails
  /** The dip plan as the engine takes it, so the other tables can run the same plan again. */
  dipSpec: DipPlanSpec
  mode: IndexMode
  /** Purchases that actually spent money (more than 0 RMB), per strategy: what the sentences, chart and tables use. */
  purchases: Record<StrategyKey, Purchase[]>
}

/** A fall as a short text: 0.05 is "5%", 0.075 is "7.5%". */
export const pctText = (fraction: number) => `${percentText(fraction)}%`

/** What the person typed for the Tiers plan, read into the engine's own form. A message says which box is wrong. */
function readTiers(rows: TierRow[]): { tiers: Tier[] } | { message: string } {
  const tiers: Tier[] = []
  for (let i = 0; i < rows.length; i++) {
    const fall = readNumber(rows[i].fall, `the fall of tier ${i + 1}`)
    if ('message' in fall) return fall
    const share = readNumber(rows[i].share, `the share of tier ${i + 1}`)
    if ('message' in share) return share
    tiers.push({ fall: fall.value / 100, share: share.value })
  }
  return { tiers }
}

/** The shares as typed, added up, for the running total in the editor. Null while a box is empty or is not a number. */
export function shareTotal(rows: TierRow[]): number | null {
  let total = 0
  for (const r of rows) {
    const n = readNumber(r.share, 'a share')
    if ('message' in n) return null
    total += n.value
  }
  return total
}

/** A new row for the editor: 5 points deeper than the last fall (when that can be read). */
export function newTierRow(rows: TierRow[]): TierRow {
  const last = rows.length > 0 ? readNumber(rows[rows.length - 1].fall, 'the fall') : null
  const next = last && 'value' in last ? Math.min(Number((last.value + 5).toFixed(6)), 99) : 5
  return { fall: String(next), share: '10' }
}

export const canAddTier = (rows: TierRow[]) => rows.length < MAX_TIERS

/**
 * The one visible line under the dip settings: what the chosen plan is, in plain words. Null while the settings cannot be
 * read (the message above the results says why).
 */
export function planLine(input: SimInputs): string | null {
  if ((input.dipPlan ?? 'simple') === 'simple') {
    const dip = readNumber(input.dipPercent, 'the dip size')
    const parts = readNumber(input.parts, 'the number of parts')
    if ('message' in dip || 'message' in parts) return null
    return `${parts.value} part${parts.value === 1 ? '' : 's'}, one bought at each ${dip.value}% fall from the highest close so far.`
  }
  const read = readTiers(input.tiers ?? [])
  const start = readNumber(input.startPercent ?? '0', 'the share bought on the start day')
  if ('message' in read || 'message' in start || read.tiers.length === 0) return null
  const shares = read.tiers.map((t) => t.share)
  const n = shares.length
  const split = shares.every((x) => x === shares[0]) ? `${shares[0]}% each` : `shares ${shares.join(', ')}%`
  const parts = [`${n} tier${n === 1 ? '' : 's'}, ${split}`]
  if (start.value > 0) parts.push(`${start.value}% bought on the start day`)
  parts.push(input.afterNewHigh === 'once' ? 'each tier buys at most once' : 'a tier can buy again after a new high')
  if (input.high === 'rolling') parts.push('the high is the highest close so far, within the last 252 trading days')
  return `${parts.join('; ')}.`
}

/** Runs the three strategies through the calculation code. Anything wrong with the input comes back as a plain-English message, never a number. */
export function runSimulation(snapshot: Snapshot, input: SimInputs): { ok: true; output: SimOutput } | { ok: false; message: string } {
  const amount = readMoney(input.amount, 'the amount')
  if ('message' in amount) return { ok: false, message: amount.message }
  if (input.start.trim() === '') return { ok: false, message: 'Enter a start date.' }
  const plan: DipPlan = input.dipPlan ?? 'simple'
  const afterNewHigh: AfterNewHigh = input.afterNewHigh ?? 'again'
  let dipPercent: number | null = null
  let parts: number | null = null
  let tiers: Tier[] = []
  let startPercent = 0
  if (plan === 'simple') {
    const dip = readNumber(input.dipPercent, 'the dip size')
    if ('message' in dip) return { ok: false, message: dip.message }
    const p = readNumber(input.parts, 'the number of parts')
    if ('message' in p) return { ok: false, message: p.message }
    if (!Number.isInteger(p.value) || p.value < 1 || p.value > MAX_PARTS) {
      return { ok: false, message: `The number of parts must be a whole number from 1 to ${MAX_PARTS}.` }
    }
    dipPercent = dip.value
    parts = p.value
  } else {
    const read = readTiers(input.tiers ?? [])
    if ('message' in read) return { ok: false, message: read.message }
    tiers = read.tiers
    const start = readNumber(input.startPercent ?? '0', 'the share bought on the start day')
    if ('message' in start) return { ok: false, message: start.message }
    startPercent = start.value
  }
  const windowMonths = input.dcaWindow === 'whole' ? null : Number(input.dcaWindow)
  const high: HighKind = plan === 'simple' ? 'start' : (input.high ?? 'start')
  try {
    const days = buildDays(snapshot, input.mode)
    const startText = input.start.trim()
    let sim: Simulation
    let signals: DipSignal[]
    if (plan === 'simple') {
      // Today's rule, unchanged. The signals come from the same loop and are used only to draw the charts and the table.
      sim = simulate(days, startText, amount.value, { dca: { windowMonths }, dips: { parts: parts!, dip: dipPercent! / 100 } })
      signals = buyDipsWithSignals(days, startText, amount.value, { parts: parts!, dip: dipPercent! / 100 }).signals
    } else {
      const lump = lumpSum(days, startText, amount.value)
      const dca = dollarCostAveraging(days, startText, amount.value, { windowMonths })
      const dips = buyDipTiers(days, startText, amount.value, { tiers, startPercent, afterNewHigh, high })
      sim = { lumpSum: lump, dollarCostAveraging: dca, buyDips: dips }
      signals = dips.signals
    }
    checkPurchasesFit(amount.value, Math.max(sim.dollarCostAveraging.purchases.length, parts ?? 0))
    const falls = fallFromHigh(days, startText, { high })
    const lines =
      plan === 'simple'
        ? simpleDipLevels(dipPercent! / 100, parts!).map((fall) => ({ fall, label: `${pctText(fall)} · 1/${parts}`, share: `1/${parts}` }))
        : tiers.map((t) => ({ fall: t.fall, label: `${pctText(t.fall)} · ${t.share}%`, share: `${t.share}%` }))
    const executed = (r: StrategyResult) => r.purchases.filter((p) => p.rmb > 0)
    return {
      ok: true,
      output: {
        days,
        sim,
        amount: amount.value,
        startDay: sim.lumpSum.startDate,
        enteredStart: startText,
        endDay: sim.lumpSum.endDate,
        windowMonths,
        dipPercent,
        parts,
        dipPlan: plan,
        tiers,
        startPercent,
        afterNewHigh,
        dips: { plan, signals, falls, tiers: lines, high },
        dipSpec: plan === 'simple' ? { kind: 'simple', parts: parts!, dip: dipPercent! / 100 } : { kind: 'tiers', tiers, startPercent, afterNewHigh, high },
        mode: input.mode,
        purchases: { lumpSum: executed(sim.lumpSum), dollarCostAveraging: executed(sim.dollarCostAveraging), buyDips: executed(sim.buyDips) },
      },
    }
  } catch (e) {
    if (e instanceof CalcError) return { ok: false, message: e.message }
    throw e
  }
}

/** The words for what happened to a signal. */
export const OUTCOME_TEXT: Record<DipSignal['outcome'], string> = {
  bought: 'Bought (full share)',
  'bought-part': 'Bought, part of the share',
  'no-money': 'No money left',
  'data-ended': 'Data ended, nothing bought',
}

/** One plain sentence per strategy: what happened in the stated past period. No ranking, no forecast. */
export function sentence(key: StrategyKey, r: StrategyResult, output: SimOutput): string {
  const lead = `In this period (${r.startDate} to ${r.endDate}), `
  const rate = r.yearlyRate === null ? '' : `, a yearly rate of ${formatPctSigned(r.yearlyRate)}`
  const start = formatRmbPlain(r.startAmount)
  const end = formatRmbPlain(r.finalValue)
  switch (key) {
    case 'lumpSum':
      return `${lead}lump sum turned ${start} into ${end}${rate}.`
    case 'dollarCostAveraging': {
      const n = output.purchases[key].length
      const how = output.windowMonths === null ? 'over the whole period' : `over ${output.windowMonths} months`
      return `${lead}dollar-cost averaging (${n} monthly purchase${n === 1 ? '' : 's'} ${how}) turned ${start} into ${end}${rate}.`
    }
    case 'buyDips': {
      const n = output.purchases[key].length
      const cash = r.cashLeft > 0 ? `; ${formatRmbPlain(r.cashLeft)} was still waiting as cash at the end` : ''
      if (output.dipPlan === 'simple') {
        return `${lead}buying dips (${n} of ${output.parts} parts bought, one for each ${output.dipPercent}% fall from the highest close so far) turned ${start} into ${end}${rate}${cash}.`
      }
      const noMoney = output.dips.signals.filter((x) => x.outcome === 'no-money').length
      const ended = output.dips.signals.filter((x) => x.outcome === 'data-ended').length
      const kept = `${n} purchase${n === 1 ? '' : 's'} made, ${noMoney} signal${noMoney === 1 ? '' : 's'} found no money left`
      const last = ended > 0 ? `, ${ended} signal${ended === 1 ? '' : 's'} came on the last day with nothing bought` : ''
      const count = output.tiers.length
      return `${lead}buying dips (the Tiers plan, ${count} tier${count === 1 ? '' : 's'}: ${kept}${last}) turned ${start} into ${end}${rate}${cash}.`
    }
  }
}

/** The length of the windows in "Other start dates", in years. */
export const WINDOW_YEARS = 5

const monthlyName = (months: number | null) => (months === null ? 'the whole period' : `${months} months`)

/** The nine rows of "The same period with other dip plans", in this order, with their names. */
export function planLabel(key: PlanKey, output: SimOutput): string {
  switch (key) {
    case 'lumpSum':
      return 'Lump sum'
    case 'monthly':
      return `Monthly buying (${monthlyName(output.windowMonths)})`
    case 'screenPlan':
      return `Buying dips as set here (${output.dipPlan === 'simple' ? 'Simple plan' : 'Tiers plan'})`
    case 'simple10x4':
      return `Simple: 10% × 4 parts (${output.dips.high === 'rolling' ? 'high so far, last 252 trading days' : 'high so far, since the start'})`
    case 'equalAgain':
      return 'Equal tiers, buy again'
    case 'equalOnce':
      return 'Equal tiers, buy once'
    case 'growingAgain':
      return 'Growing tiers, buy again'
    case 'growingOnce':
      return 'Growing tiers, buy once'
    case 'equalOnceHalf':
      return 'Equal tiers, buy once, 50% on the start day'
  }
}

/** The plans table: each row is its own engine run on the screen's period, amount and index. */
export function otherPlans(output: SimOutput): { key: PlanKey; label: string; row: PlanRow }[] {
  const rows = comparePlans(output.days, output.enteredStart, output.amount, { windowMonths: output.windowMonths, dip: output.dipSpec, high: output.dips.high })
  return rows.map((row) => ({ key: row.key, label: planLabel(row.key, output), row }))
}

export interface WindowsView {
  years: number
  rows: WindowSimulation[]
  summary: WindowsSummary
  /** How many five-year periods fit one after the other without overlapping. */
  separate: number
  first: IsoDate
  last: IsoDate
}

/** "Other start dates": the screen's settings run over every five-year window. A message instead when no window fits or a run cannot be made. */
export function windowsView(output: SimOutput): { ok: true; view: WindowsView } | { ok: false; message: string } {
  const years = WINDOW_YEARS
  const first = output.days[0].date
  const last = output.days[output.days.length - 1].date
  try {
    const rows = simulateWindows(output.days, years, output.amount, { dca: { windowMonths: output.windowMonths }, dip: output.dipSpec })
    if (rows.length === 0) {
      return { ok: false, message: `The data on this page (${first} to ${last}) is shorter than ${years} years of whole months, so no ${years}-year window fits.` }
    }
    return { ok: true, view: { years, rows, summary: summariseWindows(rows), separate: separateWindows(output.days, years), first, last } }
  } catch (e) {
    if (e instanceof CalcError) return { ok: false, message: e.message }
    throw e
  }
}

/** The one sentence that counts the windows. A plain past-tense fact: no ranking, no forecast. */
export function windowCountSentence(view: WindowsView): string {
  const n = view.summary.count
  const k = view.summary.buyDipsAboveLumpSum
  if (n === 1) return `In this 1 five-year window, buying dips ended ${k === 1 ? 'above' : 'not above'} lump sum.`
  return `Of these ${n} overlapping five-year windows, buying dips ended above lump sum in ${k}.`
}

/** The caption: how little the many windows add. */
export function windowCaption(view: WindowsView): string {
  const m = view.separate
  if (view.summary.count === 1) return `Only 1 five-year window fits the data on this page (${view.first} to ${view.last}), so this is one start date.`
  return `These ${view.summary.count} windows overlap heavily. The data on this page (${view.first} to ${view.last}) contains only ${m} separate five-year period${m === 1 ? '' : 's'}.`
}
