import { formatAxis, formatRmb } from '../format.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

export const LINE_COLOURS = ['#4f46e5', '#b45309', '#0f766e'] as const
/** Line patterns told apart without colour: solid, dashed, dotted (as the screen's cards show them). */
export const LINE_PATTERN_NAMES = ['solid', 'dashed', 'dotted'] as const
export const LINE_DASHES = ['', '7 4', '1.5 4'] as const
const GRID_LINE = '#eceef2'
const TEXT = '#5b6472'
/** Small markers, so the line pattern stays visible under them; dollar-cost averaging buys about once a month, so its markers are the smallest. */
const SYMBOL_SIZES = [7, 4, 7] as const
/** A line with more purchase dates than this has no markers (they would hide its dash pattern); "Purchases" lists every one. */
export const MAX_MARKERS = 24
const SYMBOLS = ['circle', 'diamond', 'triangle'] as const

/** One line chart: each strategy's account value in RMB over time. Purchase markers belong to their line (hide the line, the markers go too). All lines start at the start amount. */
export function simulatorOption(output: SimOutput, narrow = false) {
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
      lineStyle: { width: 2, color: LINE_COLOURS[i], type: LINE_PATTERN_NAMES[i] },
      itemStyle: { color: LINE_COLOURS[i] },
      data: r.ledger.map((row) => [row.date, row.valueRmb]),
      markPoint: {
        symbol: SYMBOLS[i],
        symbolSize: SYMBOL_SIZES[i],
        itemStyle: { color: LINE_COLOURS[i], borderColor: '#fff', borderWidth: 1 },
        label: { show: false },
        tooltip: { trigger: 'item' as const, formatter: (p: { data?: { tooltip?: string } }) => p.data?.tooltip ?? '' },
        data: markers.length > MAX_MARKERS ? [] : markers.filter((m) => m.coord[1] !== null),
      },
    }
  })
  return {
    animation: false,
    color: [...LINE_COLOURS],
    textStyle: { fontSize: 12, color: TEXT },
    // On a phone the key wraps to a second row: the plot starts lower so the key never touches the "RMB" axis title.
    grid: { left: 64, right: 16, top: narrow ? 92 : 64, bottom: 28 },
    legend: { top: 0, left: 0, itemWidth: 28, textStyle: { fontSize: 12, color: TEXT }, data: STRATEGIES.map((s) => s.name) },
    tooltip: {
      trigger: 'axis' as const,
      valueFormatter: (v: unknown) => (typeof v === 'number' ? formatRmb(v) : String(v)),
    },
    xAxis: { type: 'time' as const, axisLine: { lineStyle: { color: '#d3d7de' } }, splitLine: { show: false } },
    yAxis: {
      type: 'value' as const,
      scale: true,
      name: 'RMB',
      nameTextStyle: { align: 'left' as const },
      axisLabel: { formatter: (v: number) => formatAxis(v) },
      splitLine: { lineStyle: { color: GRID_LINE, width: 1 } },
    },
    series,
  }
}
