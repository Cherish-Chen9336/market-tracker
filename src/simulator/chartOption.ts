import { formatAxis, formatRmb } from '../format.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

export const LINE_COLOURS = ['#1b5fbf', '#d9730d', '#7b3fb5'] as const
const SYMBOLS = ['circle', 'diamond', 'triangle'] as const

/** One line chart: each strategy's account value in RMB over time, with a marker where it bought. All lines start at the start amount. */
export function simulatorOption(output: SimOutput) {
  const series = STRATEGIES.flatMap((s, i) => {
    const r = output.sim[s.key]
    const valueOn = new Map(r.ledger.map((row) => [row.date, row.valueRmb]))
    return [
      {
        name: s.name,
        type: 'line' as const,
        showSymbol: false,
        lineStyle: { width: 2, color: LINE_COLOURS[i], type: i === 0 ? ('solid' as const) : i === 1 ? ('dashed' as const) : ('dotted' as const) },
        itemStyle: { color: LINE_COLOURS[i] },
        data: r.ledger.map((row) => [row.date, row.valueRmb]),
      },
      {
        name: `${s.name} purchases`,
        type: 'scatter' as const,
        symbol: SYMBOLS[i],
        symbolSize: 9,
        itemStyle: { color: LINE_COLOURS[i], borderColor: '#fff', borderWidth: 1 },
        data: r.purchases.map((p) => [p.date, valueOn.get(p.date) ?? null]),
      },
    ]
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
