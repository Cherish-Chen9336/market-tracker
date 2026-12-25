import { PALETTES, type Scheme } from '../ui/theme.ts'
import type { TreeSector } from './model.ts'

/** The map's ground and the lines between boxes in the light look: the page's own colour (white), so the sector names read as text on the page. The dark look uses the dark page colour; the tiles' colours are the same in both. */
export const MAP_GROUND = PALETTES.light.ground

/** Height in pixels of the band at the top of each sector that holds its name. */
export const SECTOR_HEADER = 18

/** The ECharts option for the treemap. Leaf values are the snapshot's shares; colours are already in the data. */
export function treemapOption(tree: TreeSector[], scheme: Scheme = 'light') {
  const ground = PALETTES[scheme].ground
  return {
    animation: false,
    tooltip: { show: false },
    series: [
      {
        type: 'treemap' as const,
        data: tree,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        roam: false,
        nodeClick: false as const,
        breadcrumb: { show: false },
        squareRatio: 1,
        visibleMin: 1,
        childrenVisibleMin: 0,
        itemStyle: { borderColor: ground, borderWidth: 1, gapWidth: 1 },
        // The sector names and the box labels are drawn by the page itself (see HeatmapChart), which knows the box sizes;
        // the header band only reserves space.
        upperLabel: { show: false, height: SECTOR_HEADER, color: 'transparent' },
        label: { show: false },
        // levels[0] is the invisible root that holds the sectors, levels[1] the sectors, levels[2] the companies.
        // The header band belongs to the sectors: reserving it on the root instead leaves the sectors without one.
        levels: [
          { itemStyle: { borderColor: ground, borderWidth: 2, gapWidth: 2 }, upperLabel: { show: false } },
          { itemStyle: { borderColor: ground, borderWidth: 0, gapWidth: 1 }, upperLabel: { show: true, height: SECTOR_HEADER } },
          { itemStyle: { borderColor: ground, borderWidth: 0, gapWidth: 1 }, upperLabel: { show: false } },
        ],
      },
    ],
  }
}
