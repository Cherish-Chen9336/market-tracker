import { formatAxis, formatRmb } from '../format.ts'
import { PALETTES, axisLook, tooltipLook, type Scheme } from '../ui/theme.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

/** The line colours in the light look; `PALETTES[scheme].lines` has the ones for the look in use. */
export const LINE_COLOURS = PALETTES.light.lines
/** Line patterns told apart without colour: solid, dashed, dotted (as the screen's cards show them). */
export const LINE_PATTERN_NAMES = ['solid', 'dashed', 'dotted'] as const
export const LINE_DASHES = ['', '7 4', '1.5 4'] as const
/** Small markers, so the line pattern stays visible under them; dollar-cost averaging buys about once a month, so its markers are the smallest. */
const SYMBOL_SIZES = [7, 4, 7] as const
/** A line with more purchase dates than this has no markers (they would hide its dash pattern); "Purchases" lists every one. */
export const MAX_MARKERS = 24
const SYMBOLS = ['circle', 'diamond', 'triangle'] as const

/** One line chart: each strategy's account value in RMB over time. Purchase markers belong to their line (hide the line, the markers go too). All lines start at the start amount. */
export function simulatorOption(output: SimOutput, narrow = false, scheme: Scheme = 'light', selected?: Record<string, boolean>) {
  const p = PALETTES[scheme]
  const colours = p.lines
  const series = STRATEGIES.map((s, i) => {
    const r = output.sim[s.key]
    const valueOn = new Map(r.ledger.map((row) => [row.date, row.valueRmb]))
    // Purchases on the same date become one marker; its tooltip gives the count and each amount.
    const byDate = new Map<string, number[]>()
    for (const p of output.purchases[s.key]) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p.rmb])
    const markers = [...byDate.entries()].map(([date, amounts]) => ({
      name: date,
      coord: [date, valueOn.get(date) ?? null],
      value: amounts.length,
      purchases: amounts,
      tooltip: `${s.name}, ${date}: ${amounts.length} purchase${amounts.length === 1 ? '' : 's'}: ${amounts.map(formatRmb).join(', ')}`,
    }))
    return {
      name: s.name,
      type: 'line' as const,
      showSymbol: false,
      lineStyle: { width: 2, color: colours[i], type: LINE_PATTERN_NAMES[i] },
      itemStyle: { color: colours[i] },
      data: r.ledger.map((row) => [row.date, row.valueRmb]),
      markPoint: {
        symbol: SYMBOLS[i],
        symbolSize: SYMBOL_SIZES[i],
        itemStyle: { color: colours[i], borderColor: p.marker, borderWidth: 1 },
        label: { show: false },
        tooltip: { ...tooltipLook(p), trigger: 'item' as const, formatter: (p: { data?: { tooltip?: string } }) => p.data?.tooltip ?? '' },
        data: markers.length > MAX_MARKERS ? [] : markers.filter((m) => m.coord[1] !== null),
      },
    }
  })
  return {
    animation: false,
    color: [...colours],
    textStyle: { fontSize: 12, color: p.text },
    // On a phone the key wraps to a second row: the plot starts lower so the key never touches the "RMB" axis title.
    grid: { left: 64, right: 16, top: narrow ? 92 : 64, bottom: 28 },
    legend: { top: 0, left: 0, itemWidth: 28, textStyle: { fontSize: 12, color: p.text }, data: STRATEGIES.map((s) => s.name), ...(selected && Object.keys(selected).length > 0 ? { selected } : {}) },
    tooltip: {
      ...tooltipLook(p),
      trigger: 'axis' as const,
      valueFormatter: (v: unknown) => (typeof v === 'number' ? formatRmb(v) : String(v)),
    },
    xAxis: { type: 'time' as const, ...axisLook(p), splitLine: { show: false } },
    yAxis: {
      type: 'value' as const,
      scale: true,
      name: 'RMB',
      ...axisLook(p),
      nameTextStyle: { align: 'left' as const, color: p.text },
      axisLabel: { formatter: (v: number) => formatAxis(v), color: p.text },
      splitLine: { lineStyle: { color: p.gridLine, width: 1 } },
    },
    series,
  }
}
