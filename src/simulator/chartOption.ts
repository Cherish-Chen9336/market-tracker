import { formatAxis, formatRmb } from '../format.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

export const LINE_COLOURS = ['#1b5fbf', '#d9730d', '#7b3fb5'] as const
const SYMBOLS = ['circle', 'diamond', 'triangle'] as const

/** One line chart: each strategy's account value in RMB over time. Purchase markers belong to their line (hide the line, the markers go too). All lines start at the start amount. */
export function simulatorOption(output: SimOutput) {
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
      lineStyle: { width: 2, color: LINE_COLOURS[i], type: i === 0 ? ('solid' as const) : i === 1 ? ('dashed' as const) : ('dotted' as const) },
      itemStyle: { color: LINE_COLOURS[i] },
      data: r.ledger.map((row) => [row.date, row.valueRmb]),
      markPoint: {
        symbol: SYMBOLS[i],
        symbolSize: 10,
        itemStyle: { color: LINE_COLOURS[i], borderColor: '#fff', borderWidth: 1 },
        label: { show: false },
        tooltip: { trigger: 'item' as const, formatter: (p: { data?: { tooltip?: string } }) => p.data?.tooltip ?? '' },
        data: markers.filter((m) => m.coord[1] !== null),
      },
    }
  })
  return {
    animation: false,
    color: [...LINE_COLOURS],
    grid: { left: 64, right: 16, top: 48, bottom: 32 },
    legend: { top: 0, data: STRATEGIES.map((s) => s.name) },
    tooltip: {
      trigger: 'axis' as const,
      valueFormatter: (v: unknown) => (typeof v === 'number' ? formatRmb(v) : String(v)),
    },
    xAxis: { type: 'time' as const },
    yAxis: { type: 'value' as const, scale: true, name: 'RMB', axisLabel: { formatter: (v: number) => formatAxis(v) } },
    series,
  }
}
