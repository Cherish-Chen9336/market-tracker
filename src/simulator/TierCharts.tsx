import { useMemo } from 'react'
import { EChart } from '../charts/EChart.tsx'
import type { SimOutput } from './model.ts'
import { cashLabel, cashOption, fallsLabel, fallsOption } from './tierChartOption.ts'

/** "Falls from the high, and the tiers". */
export function FallsChart({ output, height, narrow }: { output: SimOutput; height: number; narrow: boolean }) {
  const option = useMemo(() => fallsOption(output, narrow, height), [output, narrow, height])
  return <EChart option={option} height={height} testId="falls-chart" label={fallsLabel(output)} />
}

/** "Cash waiting". */
export function CashChart({ output, height, narrow }: { output: SimOutput; height: number; narrow: boolean }) {
  const option = useMemo(() => cashOption(output, narrow), [output, narrow])
  return <EChart option={option} height={height} testId="cash-chart" label={cashLabel(output)} />
}
