import { useMemo } from 'react'
import { EChart } from '../charts/EChart.tsx'
import { simulatorOption } from './chartOption.ts'
import type { SimOutput } from './model.ts'

export const SIM_CHART_LABEL =
  "Line chart of the RMB value of the lump sum, dollar-cost averaging and buying-dips accounts over time, with a marker on the line where purchases were made (several purchases on one day share a marker). The tables below give the end results and every purchase, not each day's value."

export function SimulatorChart({ output, height }: { output: SimOutput; height: number }) {
  const option = useMemo(() => simulatorOption(output), [output])
  return <EChart option={option} height={height} testId="sim-chart" label={SIM_CHART_LABEL} />
}
