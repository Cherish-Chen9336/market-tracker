import { shortPercent } from './colors.ts'
import { labelFontSize, type TreeSector } from './model.ts'

/** The drawn box of a chart node: a child's x and y are measured from inside its parent and already include the parent's border and header band. */
export interface Layout {
  x: number
  y: number
  width: number
  height: number
}
export interface LayoutNode {
  getLayout: () => Layout | null
  children: LayoutNode[]
}

export interface Label {
  key: string
  x: number
  y: number
  fontSize: number
  lines: [string, string]
}
export interface Header {
  name: string
  /** The name cut to fit the sector's width ('' when even a few letters do not fit). */
  text: string
  x: number
  y: number
  width: number
}

const CAPTION_CHAR = 6.8 // bold 11px text, a little generous
const CAPTION_PAD = 10

/** The sector name cut with an ellipsis so it stays inside the sector's width; '' when almost nothing fits. */
export function fitCaption(name: string, width: number): string {
  const room = Math.floor((width - CAPTION_PAD) / CAPTION_CHAR)
  if (name.length <= room) return name
  if (room < 3) return ''
  return name.slice(0, room - 1).trimEnd() + '\u2026'
}

/** Reads each box's drawn size from the chart's layout; the page then writes labels only where they fit. */
export function measureLayout(root: LayoutNode, tree: TreeSector[]): { labels: Label[]; headers: Header[] } {
  const nodes = root.children
  const labels: Label[] = []
  const headers: Header[] = []
  tree.forEach((sector, i) => {
    const sl = nodes[i]?.getLayout()
    if (!sl) return
    headers.push({ name: sector.name, text: fitCaption(sector.name, sl.width), x: sl.x, y: sl.y, width: sl.width })
    sector.children.forEach((leaf, j) => {
      const l = nodes[i].children[j]?.getLayout()
      if (!l) return
      const fontSize = labelFontSize(l.width, l.height, leaf.info.ticker, leaf.info.change)
      if (fontSize === 0) return
      // The child's layout already includes the sector's border and header band: add it to the sector's corner as it is.
      labels.push({
        key: leaf.info.ticker,
        x: sl.x + l.x + l.width / 2,
        y: sl.y + l.y + l.height / 2,
        fontSize,
        lines: [leaf.info.ticker, shortPercent(leaf.info.change)],
      })
    })
  })
  return { labels, headers }
}
