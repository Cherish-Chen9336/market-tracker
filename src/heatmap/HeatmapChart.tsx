import { TreemapChart } from 'echarts/charts'
import { init, use, type ECharts } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef, useState } from 'react'
import { shortPercent } from './colors.ts'
import { treemapOption } from './chartOption.ts'
import { labelFontSize, type LeafInfo, type TreeSector } from './model.ts'

use([TreemapChart, SVGRenderer])

interface Props {
  tree: TreeSector[]
  height: number
  /** Changes when the set of boxes changes (zoom in or out): the chart is then built afresh, since old boxes would be reused wrongly. */
  resetKey: string
  onHover: (info: LeafInfo | null) => void
  onSelect: (info: LeafInfo) => void
  onSector: (sector: string) => void
}

interface Layout {
  x: number
  y: number
  width: number
  height: number
  borderWidth: number
  upperHeight: number
}
interface Node {
  getLayout: () => Layout | null
  children: Node[]
}

interface Label {
  key: string
  x: number
  y: number
  fontSize: number
  lines: [string, string]
}
interface Header {
  name: string
  x: number
  y: number
  width: number
}

/** Reads each box's drawn size from the chart; the page then writes labels only where they fit. */
function measure(chart: ECharts, tree: TreeSector[]): { labels: Label[]; headers: Header[] } {
  const model = (chart as unknown as { getModel: () => { getSeriesByIndex: (i: number) => unknown } }).getModel()
  const series = model.getSeriesByIndex(0) as { getData: () => { tree: { root: Node } } }
  const nodes = series.getData().tree.root.children
  const labels: Label[] = []
  const headers: Header[] = []
  tree.forEach((sector, i) => {
    const sl = nodes[i]?.getLayout()
    if (!sl) return
    headers.push({ name: sector.name, x: sl.x, y: sl.y, width: sl.width })
    sector.children.forEach((leaf, j) => {
      const l = nodes[i].children[j]?.getLayout()
      if (!l) return
      const fontSize = labelFontSize(l.width, l.height, leaf.info.ticker, leaf.info.change)
      if (fontSize === 0) return
      // A child's position is measured from inside its sector (below the header band).
      labels.push({
        key: leaf.info.ticker,
        x: sl.x + sl.borderWidth + l.x + l.width / 2,
        y: sl.y + sl.upperHeight + l.y + l.height / 2,
        fontSize,
        lines: [leaf.info.ticker, shortPercent(leaf.info.change)],
      })
    })
  })
  return { labels, headers }
}

export function HeatmapChart({ tree, height, resetKey, onHover, onSelect, onSector }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const handlers = useRef({ onHover, onSelect, onSector })
  handlers.current = { onHover, onSelect, onSector }
  const treeRef = useRef(tree)
  treeRef.current = tree
  const [overlay, setOverlay] = useState<{ labels: Label[]; headers: Header[] }>({ labels: [], headers: [] })

  useEffect(() => {
    const el = host.current
    if (!el) return
    const chart = init(el, null, { renderer: 'svg', width: el.clientWidth || 800, height })
    chartRef.current = chart
    chart.on('mouseover', (p: unknown) => {
      const data = (p as { data?: { info?: LeafInfo } }).data
      handlers.current.onHover(data?.info ?? null)
    })
    chart.on('globalout', () => handlers.current.onHover(null))
    chart.on('click', (p: unknown) => {
      const data = (p as { data?: { info?: LeafInfo; isSector?: boolean; name: string } }).data
      if (data?.info) handlers.current.onSelect(data.info)
      else if (data?.isSector) handlers.current.onSector(data.name)
    })
    // After every draw (also after a resize) read the box sizes again.
    chart.on('finished', () => setOverlay(measure(chart, treeRef.current)))
    const resize = () => chart.resize({ width: el.clientWidth || 800, height })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [height, resetKey])

  useEffect(() => {
    chartRef.current?.setOption(treemapOption(tree), true)
  }, [tree, height, resetKey])

  return (
    <div className="treemap-wrap" style={{ height }}>
      <div ref={host} className="treemap" style={{ height }} data-testid="treemap" />
      <svg className="treemap-labels" width="100%" height={height} aria-hidden="true">
        {overlay.headers.map((h) => (
          <text key={h.name} x={h.x + 5} y={h.y + 13} className="sector-name">
            {h.name}
          </text>
        ))}
        {overlay.labels.map((l) => (
          <text key={l.key} x={l.x} y={l.y} textAnchor="middle" fontSize={l.fontSize} className="box-label">
            <tspan x={l.x} dy={`-${0.15}em`}>
              {l.lines[0]}
            </tspan>
            <tspan x={l.x} dy="1.15em">
              {l.lines[1]}
            </tspan>
          </text>
        ))}
      </svg>
    </div>
  )
}
