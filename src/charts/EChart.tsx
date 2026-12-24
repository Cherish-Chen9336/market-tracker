import { BarChart, LineChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, MarkPointComponent, TooltipComponent } from 'echarts/components'
import { init, use, type ECharts, type EChartsCoreOption } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'

use([LineChart, BarChart, ScatterChart, GridComponent, LegendComponent, MarkPointComponent, TooltipComponent, SVGRenderer])

/** A chart drawn by ECharts from a ready-made option. The screens build the option; this only draws it. */
export function EChart({ option, height, label, testId }: { option: EChartsCoreOption; height: number; label: string; testId?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const optionRef = useRef(option)
  optionRef.current = option

  useEffect(() => {
    const el = host.current
    if (!el) return
    const chart = init(el, null, { renderer: 'svg', width: el.clientWidth || 800, height })
    chartRef.current = chart
    chart.setOption(optionRef.current, true)
    const resize = () => chart.resize({ width: el.clientWidth || 800, height })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [height])

  useEffect(() => {
    chartRef.current?.setOption(option, true)
  }, [option])

  return <div ref={host} className="chart" role="img" aria-label={label} style={{ height }} data-testid={testId} />
}
