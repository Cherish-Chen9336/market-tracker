import { useMemo } from 'react'
import { EChart } from '../charts/EChart.tsx'
import { MAX_MARKERS, simulatorOption } from './chartOption.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

/** The chart's description for screen readers. Markers exist only for a strategy with MAX_MARKERS or fewer purchase dates, so the text says which lines have them. */
export function simChartLabel(output: SimOutput): string {
  const marked = STRATEGIES.filter((s) => new Set(output.purchases[s.key].map((p) => p.date)).size <= MAX_MARKERS).map((s) => s.name)
  const markers =
    marked.length === 0
      ? `No line has purchase markers (markers appear only for a strategy with ${MAX_MARKERS} or fewer purchase dates).`
      : `Purchase markers appear only for a strategy with ${MAX_MARKERS} or fewer purchase dates; here: ${marked.join(', ')}.`
  return `Line chart of the RMB value of the lump sum, dollar-cost averaging and buying-dips accounts over time. ${markers} Every purchase is listed under "Purchases". The tables below give the end results and every purchase, not each day's value.`
}

export function SimulatorChart({ output, height }: { output: SimOutput; height: number }) {
  const option = useMemo(() => simulatorOption(output), [output])
  return <EChart option={option} height={height} testId="sim-chart" label={simChartLabel(output)} />
}
