import { BarChart, LineChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, MarkPointComponent, TooltipComponent } from 'echarts/components'
import { init, use, type ECharts, type EChartsCoreOption } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'

use([LineChart, BarChart, ScatterChart, GridComponent, LegendComponent, MarkPointComponent, TooltipComponent, SVGRenderer])

/** Room between the bottom of the key and the top of the plot: the "RMB" axis title sits in it. */
const KEY_GAP = 32

/** Moves the plot down when the key (read from the drawn text) reaches into the room above it. Never moves it up past what the option asked for. */
function fitPlotUnderKey(chart: ECharts, el: HTMLElement, latest: () => EChartsCoreOption, applied: { value: number | null }): void {
  const option = latest()
  const o = option as { grid?: { top?: number }; series?: { name?: string }[] }
  const base = o.grid?.top
  if (typeof base !== 'number' || !Array.isArray(o.series)) return
  const names = new Set(o.series.map((x) => x.name).filter((n): n is string => typeof n === 'string'))
  const host = el.getBoundingClientRect()
  let bottom = 0
  for (const t of Array.from(el.querySelectorAll('svg text'))) {
    if (!names.has(t.textContent ?? '')) continue
    const r = t.getBoundingClientRect()
    if (r.height > 0) bottom = Math.max(bottom, r.bottom - host.top)
  }
  if (bottom === 0) return
  const top = Math.max(base, Math.ceil(bottom + KEY_GAP))
  if (top === (applied.value ?? base)) return
  applied.value = top
  // Not inside the draw that fired the event: the chart ignores a new option set from there.
  setTimeout(() => {
    // Only if no newer option came in meanwhile (it starts again from its own top and is measured again).
    if (!chart.isDisposed() && latest() === option) chart.setOption(withTop(option, top), true)
  }, 0)
}

/** The option with the plot's top edge set (the rest untouched). */
function withTop(option: EChartsCoreOption, top: number | null): EChartsCoreOption {
  if (top === null) return option
  const o = option as { grid?: object }
  return { ...o, grid: { ...o.grid, top } } as EChartsCoreOption
}

/** Which lines of a chart's key are switched on, by name (a line the reader hid is `false`). */
export type LegendSelection = Record<string, boolean>

/** A chart drawn by ECharts from a ready-made option. The screens build the option; this only draws it. */
export function EChart({ option, height, label, testId, onLegendChange }: { option: EChartsCoreOption; height: number; label: string; testId?: string; onLegendChange?: (selected: LegendSelection) => void }) {
  const legendHandler = useRef(onLegendChange)
  legendHandler.current = onLegendChange
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const appliedTopRef = useRef<{ value: number | null } | null>(null)
  const optionRef = useRef(option)
  optionRef.current = option

  useEffect(() => {
    const el = host.current
    if (!el) return
    const chart = init(el, null, { renderer: 'svg', width: el.clientWidth || 800, height })
    chartRef.current = chart
    const appliedTop = { value: null as number | null }
    appliedTopRef.current = appliedTop
    chart.setOption(withTop(optionRef.current, appliedTop.value), true)
    // The key (legend) wraps onto a second row when the chart is narrow, and how many rows depends on the device's font. After each draw the
    // key's real height is measured; if the plot would start too close under it (the "RMB" title touches the key), the plot starts lower.
    const fit = () => fitPlotUnderKey(chart, el, () => optionRef.current, appliedTop)
    chart.on('finished', fit)
    // The reader hides or shows a line in the key: the screen that owns the chart keeps the choice, so a redraw or a new chart keeps it.
    chart.on('legendselectchanged', (p: unknown) => legendHandler.current?.((p as { selected: LegendSelection }).selected))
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
    // A new option starts again from the top it asks for; the key is measured again after it is drawn.
    if (appliedTopRef.current) appliedTopRef.current.value = null
    chartRef.current?.setOption(option, true)
  }, [option])

  return <div ref={host} className="chart" role="img" aria-label={label} style={{ height }} data-testid={testId} />
}
