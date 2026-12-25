import { formatAxis, formatRmb } from '../format.ts'
import { PALETTES, axisLook, tooltipLook, type Scheme } from '../ui/theme.ts'
import { OUTCOME_TEXT, pctText, type SimOutput } from './model.ts'

/** The dips line's own colour (the light look's; `PALETTES[scheme].lines[2]` for the look in use), used for the signal markers and the cash line. Red and green stay reserved for loss and gain. */
export const DIP_COLOUR = PALETTES.light.lines[2]

/** Space kept at the right of both dip charts: the falls chart writes each tier's label there. */
const RIGHT = { wide: 96, narrow: 84 }

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`

/** What was reached on one signal day, for the marker's details. */
export interface SignalDay {
  date: string
  fall: number
  bought: boolean
  lines: string[]
}

/** Signals grouped by day: several tiers on one day share one marker. Filled when a signal that day led to a purchase (made at the next trading close). */
export function signalDays(output: SimOutput): SignalDay[] {
  const byDate = new Map<string, SignalDay>()
  for (const s of output.dips.signals) {
    const day = byDate.get(s.signalDate) ?? { date: s.signalDate, fall: s.fall, bought: false, lines: [] }
    if (s.outcome === 'bought' || s.outcome === 'bought-part') day.bought = true
    day.lines.push(`Tier ${s.tier} (${pctText(s.tierFall)}): ${OUTCOME_TEXT[s.outcome].toLowerCase()}${s.rmb > 0 ? `, ${formatRmb(s.rmb)} on ${s.purchaseDate}` : ''}`)
    byDate.set(s.signalDate, day)
  }
  return [...byDate.values()]
}

/** The tiers written out in one line, for the text under the falls chart: "Tiers: 5% → 20% of the dip money, 10% → 20%, ...". */
export function tierKey(output: SimOutput): string {
  const items = output.dips.tiers.map((t, i) => `${pctText(t.fall)} → ${t.share}${i === 0 ? ' of the dip money' : ''}`)
  return `Tiers: ${items.join(', ')}`
}

/** Chart height used when the caller does not say, and the space the chart keeps above and below the plot. */
export const FALLS_HEIGHT = 260
const PLOT_TOP = 12
const PLOT_BOTTOM = 28
/** The least vertical room one tier label needs, in pixels (11 px text). */
export const LABEL_ROOM = 15

/** The deepest point the falls axis shows, in percent: the deepest fall or tier, up to the next multiple of 5. Set explicitly so label places can be worked out. */
export function fallsAxisMax(output: SimOutput): number {
  // A loop, not Math.max(...list): ten years of days are thousands of values, too many to pass as arguments safely.
  let deepest = 0
  for (const f of output.dips.falls) if (f.fall > deepest) deepest = f.fall
  for (const t of output.dips.tiers) if (t.fall > deepest) deepest = t.fall
  return Math.max(5, Math.ceil((deepest * 100) / 5) * 5)
}

/**
 * Which tier labels fit on the chart: a label is hidden when it would sit closer than `LABEL_ROOM` pixels to the last one shown
 * (tiers at 5% and 5.01% are almost on the same line). Worked out from the fixed axis range and the chart height.
 */
export function visibleLabels(output: SimOutput, height = FALLS_HEIGHT): boolean[] {
  const plot = Math.max(1, height - PLOT_TOP - PLOT_BOTTOM)
  const max = fallsAxisMax(output)
  let lastY = -Infinity
  return output.dips.tiers.map((t) => {
    const y = ((t.fall * 100) / max) * plot
    if (y - lastY < LABEL_ROOM) return false
    lastY = y
    return true
  })
}

/** "Falls from the high, and the tiers": the fall line, one dashed line per tier, one marker per signal day. 0% is at the top. */
export function fallsOption(output: SimOutput, narrow = false, height = FALLS_HEIGHT, scheme: Scheme = 'light') {
  const p = PALETTES[scheme]
  const dip = p.lines[2]
  const { falls, tiers } = output.dips
  const first = falls[0].date
  const last = falls[falls.length - 1].date
  const days = signalDays(output)
  const shown = visibleLabels(output, height)
  const series: unknown[] = [
    {
      name: 'Fall from the high',
      type: 'line' as const,
      showSymbol: false,
      lineStyle: { width: 1.5, color: p.fall },
      itemStyle: { color: p.fall },
      data: falls.map((f) => [f.date, f.fall * 100]),
    },
    ...tiers.map((t, i) => ({
      name: `Tier ${i + 1}: ${t.label}`,
      type: 'line' as const,
      showSymbol: false,
      silent: true,
      lineStyle: { width: 1, color: p.tier, type: 'dashed' as const },
      itemStyle: { color: p.tier },
      endLabel: { show: shown[i], formatter: t.label, color: p.text, fontSize: 11, distance: 4 },
      // A tier whose label would sit on top of the one above it (5% and 5.01%) gets no label on the chart (see `visibleLabels`).
      // Nothing is lost: every tier is also written out in the keyed line under the chart (`tierKey`).
      labelLayout: { hideOverlap: true },
      data: [
        [first, t.fall * 100],
        [last, t.fall * 100],
      ],
    })),
    {
      name: 'Signal days',
      type: 'scatter' as const,
      symbol: 'circle',
      symbolSize: 9,
      z: 5,
      tooltip: { ...tooltipLook(p), trigger: 'item' as const, formatter: (p: { data?: { tooltip?: string } }) => p.data?.tooltip ?? '' },
      data: days.map((d) => ({
        value: [d.date, d.fall * 100],
        bought: d.bought,
        tooltip: `${d.date}: ${percent(d.fall)} below its high so far. ${d.lines.join('. ')}.`,
        itemStyle: d.bought ? { color: dip, borderColor: p.marker, borderWidth: 1 } : { color: p.marker, borderColor: dip, borderWidth: 2 },
      })),
    },
  ]
  return {
    animation: false,
    textStyle: { fontSize: 12, color: p.text },
    grid: { left: 48, right: narrow ? RIGHT.narrow : RIGHT.wide, top: 12, bottom: 28 },
    tooltip: {
      ...tooltipLook(p),
      trigger: 'axis' as const,
      axisPointer: { type: 'line' as const, lineStyle: { color: p.text } },
      // Only the fall line speaks here; the dashed tier lines are explained by their labels and the signal markers have their own details.
      formatter: (params: { seriesName?: string; value?: [string, number] }[] | { seriesName?: string; value?: [string, number] }) => {
        const p = (Array.isArray(params) ? params : [params]).find((x) => x.seriesName === 'Fall from the high')
        return p?.value ? `${p.value[0]}: ${p.value[1].toFixed(1)}% below its high so far` : ''
      },
    },
    xAxis: { type: 'time' as const, ...axisLook(p), splitLine: { show: false } },
    yAxis: {
      type: 'value' as const,
      inverse: true,
      min: 0,
      max: fallsAxisMax(output),
      // No axis name: on this upside-down axis it would sit on the dates. The title and the note above say what the axis is.
      ...axisLook(p),
      axisLabel: { formatter: (v: number) => `${v}%`, color: p.text },
      splitLine: { lineStyle: { color: p.gridLine, width: 1 } },
    },
    series,
  }
}

/** "Cash waiting": the buying-dips account's cash in RMB over time. It only changes on purchase days, so it is drawn as steps. */
export function cashOption(output: SimOutput, narrow = false, scheme: Scheme = 'light') {
  const p = PALETTES[scheme]
  const ledger = output.sim.buyDips.ledger
  return {
    animation: false,
    textStyle: { fontSize: 12, color: p.text },
    grid: { left: 64, right: narrow ? RIGHT.narrow : RIGHT.wide, top: 12, bottom: 28 },
    tooltip: {
      ...tooltipLook(p),
      trigger: 'axis' as const,
      valueFormatter: (v: unknown) => (typeof v === 'number' ? formatRmb(v) : String(v)),
    },
    xAxis: { type: 'time' as const, ...axisLook(p), splitLine: { show: false } },
    yAxis: {
      type: 'value' as const,
      min: 0,
      name: 'RMB',
      ...axisLook(p),
      nameTextStyle: { align: 'left' as const, color: p.text },
      axisLabel: { formatter: (v: number) => formatAxis(v), color: p.text },
      splitLine: { lineStyle: { color: p.gridLine, width: 1 } },
    },
    series: [
      {
        name: 'Cash waiting',
        type: 'line' as const,
        step: 'end' as const,
        showSymbol: false,
        lineStyle: { width: 2, color: p.lines[2] },
        itemStyle: { color: p.lines[2] },
        data: ledger.map((r) => [r.date, r.cashRmb]),
      },
    ],
  }
}

/** The falls chart in words, for screen readers: what it shows and where every signal and every purchase is listed. */
export function fallsLabel(output: SimOutput): string {
  const { falls, tiers, signals } = output.dips
  const deepest = falls.reduce((a, f) => (f.fall > a.fall ? f : a), falls[0])
  const days = signalDays(output).length
  return (
    `Line chart of how far the price-only S&P 500 closed below its high so far (0% at the top; a day that sets a new high shows 0%), from ${falls[0].date} to ${falls[falls.length - 1].date}. ` +
    `The deepest fall was ${percent(deepest.fall)} on ${deepest.date}. ` +
    `${tiers.length} dashed line${tiers.length === 1 ? '' : 's'} mark the tiers: ${tiers.map((t) => t.label).join('; ')}. ` +
    `${signals.length} signal${signals.length === 1 ? '' : 's'} on ${days} day${days === 1 ? '' : 's'}, shown as markers on the signal day: filled where a signal on this day led to a purchase at the next trading close, hollow where a signal day led to no purchase. ` +
    `${tierKey(output)}. ` +
    `Every signal, with its date, tier and outcome, is listed under "Tier signals".`
  )
}

/** The cash chart in words, with the figures it starts and ends on. */
export function cashLabel(output: SimOutput): string {
  const ledger = output.sim.buyDips.ledger
  const peak = ledger.reduce((a, r) => Math.max(a, r.cashRmb), 0)
  return (
    `Step chart of the cash waiting in the buying-dips account, in RMB, from ${formatRmb(ledger[0].cashRmb)} on ${ledger[0].date} ` +
    `to ${formatRmb(ledger[ledger.length - 1].cashRmb)} on ${ledger[ledger.length - 1].date}; the most it held was ${formatRmb(peak)}. ` +
    `The cash left after each single purchase, also when several are made on one day, is the last column of the tables under "Purchases".`
  )
}
