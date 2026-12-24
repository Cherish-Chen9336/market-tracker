import { formatAxis, formatRmb } from '../format.ts'
import { LINE_COLOURS, LINE_PATTERN_NAMES } from './chartOption.ts'
import { STRATEGIES, type WindowsView } from './model.ts'

const GRID_LINE = '#e6e8ec'
const TEXT = '#4a5260'

/** "Other start dates": each strategy's final value against the window's start date. Same colours and line patterns as the main chart. */
export function windowsOption(view: WindowsView) {
  return {
    animation: false,
    color: [...LINE_COLOURS],
    textStyle: { fontSize: 12, color: TEXT },
    // The legend wraps to two rows on a phone: the room under it keeps it clear of the RMB axis label.
    grid: { left: 64, right: 16, top: 88, bottom: 28 },
    legend: { top: 0, left: 0, itemWidth: 28, textStyle: { fontSize: 12, color: TEXT }, data: STRATEGIES.map((s) => s.name) },
    tooltip: {
      trigger: 'axis' as const,
      valueFormatter: (v: unknown) => (typeof v === 'number' ? formatRmb(v) : String(v)),
    },
    xAxis: { type: 'time' as const, axisLine: { lineStyle: { color: '#b9bec7' } }, splitLine: { show: false } },
    yAxis: {
      type: 'value' as const,
      scale: true,
      name: 'RMB',
      nameTextStyle: { align: 'left' as const },
      axisLabel: { formatter: (v: number) => formatAxis(v) },
      splitLine: { lineStyle: { color: GRID_LINE, width: 1 } },
    },
    series: STRATEGIES.map((s, i) => ({
      name: s.name,
      type: 'line' as const,
      showSymbol: view.rows.length === 1,
      symbolSize: 9,
      lineStyle: { width: 2, color: LINE_COLOURS[i], type: LINE_PATTERN_NAMES[i] },
      itemStyle: { color: LINE_COLOURS[i] },
      data: view.rows.map((r) => [r.span.startDate, r[s.key].finalValue]),
    })),
  }
}

/** The chart in words, for screen readers. Every window's figures are in the table under it. */
export function windowsLabel(view: WindowsView): string {
  const { summary: s, rows } = view
  return (
    `Line chart of the final value in RMB of the lump sum, dollar-cost averaging and buying-dips accounts for ${s.count === 1 ? 'the 1 five-year window' : `each of ${s.count} five-year windows`}, ` +
    `against the window's start date, ${s.count === 1 ? `${rows[0].span.startDate}` : `from ${rows[0].span.startDate} to ${rows[rows.length - 1].span.startDate}`}. ` +
    `Lump sum ended between ${formatRmb(s.lumpSum.lowest)} and ${formatRmb(s.lumpSum.highest)}; buying dips between ${formatRmb(s.buyDips.lowest)} and ${formatRmb(s.buyDips.highest)}. ` +
    `Every window's start, end and final values are in the table under the chart. The lines use the same patterns as the main chart: solid, dashed, dotted.`
  )
}
