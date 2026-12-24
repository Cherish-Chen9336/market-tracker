import { useMemo } from 'react'
import { EChart } from '../charts/EChart.tsx'
import { simulatorOption } from './chartOption.ts'
import type { SimOutput } from './model.ts'

export function SimulatorChart({ output, height }: { output: SimOutput; height: number }) {
  const option = useMemo(() => simulatorOption(output), [output])
  return (
    <EChart
      option={option}
      height={height}
      testId="sim-chart"
      label="Line chart of the RMB value of the lump sum, dollar-cost averaging and buying-dips accounts over time, with a marker at each purchase. The same numbers are in the tables below."
    />
  )
}
