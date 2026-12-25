import { TreemapChart } from 'echarts/charts'
import { init, use, type ECharts } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { useEffect, useRef, useState } from 'react'
import { useScheme } from '../ui/theme.ts'
import { SECTOR_HEADER, treemapOption } from './chartOption.ts'
import { measureLayout, type Header, type Label, type LayoutNode } from './measure.ts'
import type { LeafInfo, TreeSector } from './model.ts'

use([TreemapChart, SVGRenderer])

/** Width of a sector name's text per character (as in measure.ts) and the room the "›" needs after it. */
const CAPTION_CHAR = 6.8
const CHEVRON_ROOM = 16

interface Props {
  tree: TreeSector[]
  height: number
  /** Changes when the set of boxes changes (zoom in or out): the chart is then built afresh, since old boxes would be reused wrongly. */
  resetKey: string
  onHover: (info: LeafInfo | null) => void
  onSelect: (info: LeafInfo) => void
  onSector: (sector: string) => void
}

/** Reads the chart's finished layout. */
function measure(chart: ECharts, tree: TreeSector[]): { labels: Label[]; headers: Header[] } {
  const model = (chart as unknown as { getModel: () => { getSeriesByIndex: (i: number) => unknown } }).getModel()
  const series = model.getSeriesByIndex(0) as { getData: () => { tree: { root: LayoutNode } } }
  return measureLayout(series.getData().tree.root, tree)
}

export function HeatmapChart({ tree, height, resetKey, onHover, onSelect, onSector }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | null>(null)
  const handlers = useRef({ onHover, onSelect, onSector })
  handlers.current = { onHover, onSelect, onSector }
  const treeRef = useRef(tree)
  treeRef.current = tree
  const scheme = useScheme()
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
    chartRef.current?.setOption(treemapOption(tree, scheme), true)
  }, [tree, height, resetKey, scheme])

  return (
    <div className="treemap-wrap" style={{ height }}>
      <div ref={host} className="treemap" style={{ height }} data-testid="treemap" />
      <svg className="treemap-labels" width="100%" height={height} aria-hidden="true">
        <defs>
          {overlay.headers.map((h, i) => (
            <clipPath key={h.name} id={`sector-clip-${i}`}>
              <rect x={h.x} y={h.y} width={Math.max(h.width, 0)} height={SECTOR_HEADER} />
            </clipPath>
          ))}
        </defs>
        {overlay.headers.map((h, i) => (
          <text key={h.name} x={h.x + 5} y={h.y + 13} className="sector-name" clipPath={`url(#sector-clip-${i})`}>
            {h.text}
            {/* the small "›" says the name opens (zooms to) the sector; left out when there is no room for it */}
            {h.text !== '' && !h.text.endsWith('...') && !h.text.endsWith('\u2026') && h.width >= h.text.length * CAPTION_CHAR + CHEVRON_ROOM && (
              <tspan className="sector-chevron"> {'\u203A'}</tspan>
            )}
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
