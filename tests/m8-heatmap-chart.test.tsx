import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { HeatmapChart } from '../src/heatmap/HeatmapChart.tsx'
import { buildTree } from '../src/heatmap/model.ts'
import { PALETTES } from '../src/ui/theme.ts'

// A stand-in for the chart library's chart, which records what it is told.
const calls = vi.hoisted(() => ({ init: 0, dispose: 0, options: [] as string[] }))
vi.mock('echarts/core', () => ({
  use: () => {},
  init: () => {
    calls.init++
    return {
      on: () => {},
      resize: () => {},
      dispose: () => {
        calls.dispose++
      },
      setOption: (o: unknown) => {
        calls.options.push(JSON.stringify(o))
      },
    }
  },
}))

afterEach(cleanup)

describe('the map when the device changes its colour setting', () => {
  it('draws the same chart again with the other ground, without building a new chart', () => {
    let dark = false
    const listeners = new Set<() => void>()
    window.matchMedia = ((q: string) => ({
      get matches() {
        return q.includes('dark') ? dark : false
      },
      addEventListener: (_: string, f: () => void) => listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    })) as unknown as typeof window.matchMedia
    const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
    const tree = buildTree(snapshot, '1D')
    render(<HeatmapChart tree={tree} height={400} resetKey="all" onHover={() => {}} onSelect={() => {}} onSector={() => {}} />)
    expect(calls.init).toBe(1)
    const first = calls.options.at(-1)!
    expect(first).toContain(PALETTES.light.ground)
    dark = true
    act(() => listeners.forEach((f) => f()))
    const second = calls.options.at(-1)!
    expect(second).toContain(PALETTES.dark.ground)
    expect(second).not.toContain(`"${PALETTES.light.ground}"`)
    expect(calls.init).toBe(1)
    expect(calls.dispose).toBe(0)
    // only the ground changed: the boxes and their colours are the same
    expect(second.split(PALETTES.dark.ground).join('G')).toBe(first.split(PALETTES.light.ground).join('G'))
  })
})
