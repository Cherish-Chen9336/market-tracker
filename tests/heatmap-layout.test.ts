import { readFileSync } from 'node:fs'
import { TreemapChart } from 'echarts/charts'
import { init, use } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { describe, expect, it } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { SECTOR_HEADER, treemapOption } from '../src/heatmap/chartOption.ts'
import { fitCaption, measureLayout, type LayoutNode } from '../src/heatmap/measure.ts'
import { buildTree } from '../src/heatmap/model.ts'

use([TreemapChart, SVGRenderer])
const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot

/** Runs ECharts' own layout (no screen needed) at a given width. */
function layoutAt(width: number) {
  const tree = buildTree(snapshot, '1D')
  const chart = init(null, null, { renderer: 'svg', ssr: true, width, height: 520 })
  chart.setOption(treemapOption(tree))
  const model = (chart as unknown as { getModel: () => { getSeriesByIndex: (i: number) => unknown } }).getModel()
  const root = (model.getSeriesByIndex(0) as { getData: () => { tree: { root: LayoutNode } } }).getData().tree.root
  return { tree, root, chart }
}

describe('sector header band', () => {
  for (const width of [360, 390, 1440]) {
    it(`is reserved on each sector at ${width}px wide, and no company starts inside it`, () => {
      const { tree, root } = layoutAt(width)
      expect(root.children.length).toBe(tree.length)
      root.children.forEach((sector) => {
        const sl = sector.getLayout() as unknown as { upperHeight: number }
        expect(sl.upperHeight).toBe(SECTOR_HEADER)
        for (const child of sector.children) expect(child.getLayout()!.y).toBeGreaterThanOrEqual(SECTOR_HEADER)
      })
    })
  }
  it('puts the labels at the sector corner plus the layout position, with no second offset', () => {
    const { tree, root } = layoutAt(360)
    const { labels, headers } = measureLayout(root, tree)
    expect(headers).toHaveLength(tree.length)
    const sl = root.children[0].getLayout()!
    const leaf = root.children[0].children[0].getLayout()!
    const first = labels.find((l) => l.key === tree[0].children[0].info.ticker)!
    expect(first.x).toBeCloseTo(sl.x + leaf.x + leaf.width / 2, 9)
    expect(first.y).toBeCloseTo(sl.y + leaf.y + leaf.height / 2, 9)
    // The label centre is inside its box, below the header.
    expect(first.y).toBeGreaterThan(sl.y + SECTOR_HEADER)
  })
})

describe('sector captions', () => {
  it('keep their full name when it fits and otherwise are cut inside the sector width', () => {
    expect(fitCaption('Energy', 120)).toBe('Energy')
    const cut = fitCaption('Communication Services', 100)
    expect(cut.endsWith('\u2026')).toBe(true)
    expect(cut.length * 6.8 + 10).toBeLessThanOrEqual(100)
    expect(fitCaption('Information Technology', 20)).toBe('')
  })
  it('every header at phone width fits inside its sector', () => {
    const { tree, root } = layoutAt(360)
    for (const h of measureLayout(root, tree).headers) if (h.text !== '') expect(h.text.length * 6.8 + 10).toBeLessThanOrEqual(h.width)
  })
})
