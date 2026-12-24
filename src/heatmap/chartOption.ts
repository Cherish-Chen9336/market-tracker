import type { TreeSector } from './model.ts'

/** The ECharts option for the treemap. Leaf values are the snapshot's shares; colours are already in the data. */
export function treemapOption(tree: TreeSector[]) {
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
        itemStyle: { borderColor: '#111418', borderWidth: 1, gapWidth: 1 },
        // The sector names and the box labels are drawn by the page itself (see HeatmapChart), which knows the box sizes;
        // the header band only reserves space.
        upperLabel: { show: true, height: 18, color: 'transparent' },
        label: { show: false },
        levels: [
          { itemStyle: { borderColor: '#111418', borderWidth: 2, gapWidth: 2 }, upperLabel: { show: true } },
          { itemStyle: { borderColor: '#111418', borderWidth: 0, gapWidth: 1 }, upperLabel: { show: false } },
        ],
      },
    ],
  }
}
