import { formatAxis, formatRmb } from '../format.ts'
import { PALETTES, axisLook, tooltipLook, type Scheme } from '../ui/theme.ts'
import { LINE_PATTERN_NAMES } from './chartOption.ts'
import { STRATEGIES, type WindowsView } from './model.ts'

/** "Other start dates": each strategy's final value against the window's start date. Same colours and line patterns as the main chart. */
export function windowsOption(view: WindowsView, scheme: Scheme = 'light', selected?: Record<string, boolean>) {
  const p = PALETTES[scheme]
  const colours = p.lines
  return {
    animation: false,
    color: [...colours],
    textStyle: { fontSize: 12, color: p.text },
    // The legend wraps to two rows on a phone: the room under it keeps it clear of the RMB axis label.
    grid: { left: 64, right: 16, top: 88, bottom: 28 },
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
    series: STRATEGIES.map((s, i) => ({
      name: s.name,
      type: 'line' as const,
      showSymbol: view.rows.length === 1,
      symbolSize: 9,
      lineStyle: { width: 2, color: colours[i], type: LINE_PATTERN_NAMES[i] },
      itemStyle: { color: colours[i] },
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
