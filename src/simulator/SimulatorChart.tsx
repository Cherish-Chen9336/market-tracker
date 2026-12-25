import { useMemo } from 'react'
import { EChart, type LegendSelection } from '../charts/EChart.tsx'
import { MAX_MARKERS, simulatorOption } from './chartOption.ts'
import { useScheme } from '../ui/theme.ts'
import { STRATEGIES, type SimOutput } from './model.ts'

/** The chart's description for screen readers. Markers exist only for a strategy with at least one purchase and MAX_MARKERS or fewer purchase dates, so the text says which lines have them. */
export function simChartLabel(output: SimOutput): string {
  // Named from what the chart really draws: a line with no markers (none bought, or too many dates) is not named.
  const drawn = simulatorOption(output).series
  const marked = STRATEGIES.filter((_, i) => drawn[i].markPoint.data.length > 0).map((s) => s.name)
  const markers =
    marked.length === 0
      ? `No line has purchase markers (markers appear only for a strategy with ${MAX_MARKERS} or fewer purchase dates).`
      : `Purchase markers appear only for a strategy with ${MAX_MARKERS} or fewer purchase dates; here: ${marked.join(', ')}.`
  return `Line chart of the RMB value of the lump sum, dollar-cost averaging and buying-dips accounts over time. ${markers} Every purchase is listed under "Purchases". The tables below give the end results and every purchase, not each day's value.`
}

export function SimulatorChart({ output, height, narrow = false, selected, onLegendChange }: { output: SimOutput; height: number; narrow?: boolean; selected?: LegendSelection; onLegendChange?: (s: LegendSelection) => void }) {
  const scheme = useScheme()
  const option = useMemo(() => simulatorOption(output, narrow, scheme, selected), [output, narrow, scheme, selected])
  return <EChart option={option} height={height} testId="sim-chart" label={simChartLabel(output)} onLegendChange={onLegendChange} />
}
