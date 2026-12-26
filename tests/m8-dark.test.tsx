import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../scripts/types.ts'
import { App } from '../src/App.tsx'
import { compoundOption, runCompound, COMPOUND_DEFAULTS } from '../src/compound/model.ts'
import { COLOUR_SCALE, NO_DATA_COLOUR, ZERO_COLOUR } from '../src/heatmap/colors.ts'
import { MAP_GROUND, treemapOption } from '../src/heatmap/chartOption.ts'
import { buildTree } from '../src/heatmap/model.ts'
import { windowsOption } from '../src/simulator/windowsChartOption.ts'
import { PALETTES, currentScheme } from '../src/ui/theme.ts'
import { wobble } from './fixtures/sim-snapshot.ts'

// The charts need a real browser; they are replaced by a stand-in that shows the option it was given.
vi.mock('../src/charts/EChart.tsx', () => ({
  EChart: ({ option, testId }: { option: unknown; testId: string }) => <script type="application/json" data-testid={testId}>{JSON.stringify(option)}</script>,
}))
vi.mock('../src/heatmap/HeatmapChart.tsx', () => ({ HeatmapChart: () => <div /> }))

/** A device whose colour setting can be changed while the page is open, as the real one can. */
function fakeDevice(initial: 'light' | 'dark') {
  let dark = initial === 'dark'
  const listeners = new Set<() => void>()
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('prefers-color-scheme: dark') ? dark : false
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia
  return {
    set(next: 'light' | 'dark') {
      dark = next === 'dark'
      act(() => listeners.forEach((fn) => fn()))
    },
  }
}

const original = window.matchMedia
beforeEach(() => {
  window.matchMedia = original
})
afterEach(() => {
  cleanup()
  window.matchMedia = original
})

const optionOf = (id: string) => screen.getByTestId(id).textContent!
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the page follows the device setting without a reload', () => {
  it('reads the setting at the first draw, so the first option already has the right colours', () => {
    expect(currentScheme()).toBe('light')
    fakeDevice('dark')
    expect(currentScheme()).toBe('dark')
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    expect(optionOf('sim-chart')).toContain(PALETTES.dark.lines[0])
    expect(optionOf('sim-chart')).not.toContain(PALETTES.light.lines[0])
  })

  it('switches every chart on the simulator and compound screens, keeping the inputs and the chosen chart', () => {
    const device = fakeDevice('light')
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Simulator' }))
    type('Start date', '2021-01-04')
    type('Amount (RMB)', '123456')
    expect(optionOf('sim-chart')).toContain(PALETTES.light.lines[0])
    const sim = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    sim('Falls and tiers')
    const fallsLight = optionOf('falls-chart')
    expect(fallsLight).toContain(PALETTES.light.tier)
    device.set('dark')
    // the chosen chart and the inputs stay
    expect((screen.getByLabelText('Amount (RMB)') as HTMLInputElement).value).toBe('123456')
    expect((screen.getByLabelText('Start date') as HTMLInputElement).value).toBe('2021-01-04')
    expect(screen.getByRole('button', { name: 'Falls and tiers' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByTestId('sim-chart')).toBeNull()
    const fallsDark = optionOf('falls-chart')
    expect(fallsDark).not.toBe(fallsLight)
    expect(fallsDark).toContain(PALETTES.dark.tier)
    expect(fallsDark).toContain(PALETTES.dark.fall)
    expect(fallsDark).not.toContain(PALETTES.light.tier)
    sim('Cash waiting')
    expect(optionOf('cash-chart')).toContain(PALETTES.dark.lines[2])
    expect(optionOf('cash-chart')).not.toContain(PALETTES.light.lines[2])
    sim('Account value')
    expect(optionOf('sim-chart')).toContain(PALETTES.dark.lines[1])
    // and back again
    device.set('light')
    expect(optionOf('sim-chart')).toContain(PALETTES.light.lines[1])
    expect((screen.getByLabelText('Amount (RMB)') as HTMLInputElement).value).toBe('123456')
    // the line samples in the cards follow too
    const strokes = [...document.querySelectorAll('svg.swatch line')].map((l) => l.getAttribute('stroke'))
    expect(strokes.length).toBeGreaterThan(0)
    for (const s of strokes) expect(PALETTES.light.lines as readonly (string | null)[]).toContain(s)
    device.set('dark')
    for (const l of document.querySelectorAll('svg.swatch line')) expect(PALETTES.dark.lines as readonly (string | null)[]).toContain(l.getAttribute('stroke'))
  })

  it('switches the compound chart and keeps what was typed', () => {
    const device = fakeDevice('light')
    render(<App snapshot={wobble()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Compound interest' }))
    type('Years', '7')
    expect(optionOf('compound-chart')).toContain(PALETTES.light.lines[0])
    device.set('dark')
    expect((screen.getByLabelText('Years') as HTMLInputElement).value).toBe('7')
    expect(optionOf('compound-chart')).toContain(PALETTES.dark.lines[0])
    expect(optionOf('compound-chart')).not.toContain(PALETTES.light.lines[0])
  })

  it('keeps the picked company and the period on the heatmap screen', () => {
    const device = fakeDevice('light')
    const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
    render(<App snapshot={snapshot} />)
    fireEvent.click(screen.getByRole('button', { name: '1W' }))
    const pressed = () => [...document.querySelectorAll('.periods button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
    const before = pressed()
    expect(before).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Search or browse' }))
    const first = screen.getByTestId('browse-list').querySelector('button')!
    fireEvent.click(first)
    const details = document.querySelector('.details')!.textContent
    device.set('dark')
    expect(pressed()).toEqual(before)
    expect(document.querySelector('.details')!.textContent).toBe(details)
  })
})

describe('chart colours by theme', () => {
  it('the compound chart has no light colour left in the dark look', () => {
    const run = runCompound(COMPOUND_DEFAULTS)
    if (!run.ok) throw new Error('default inputs must run')
    const light = JSON.stringify(compoundOption(run.output, 'light'))
    const dark = JSON.stringify(compoundOption(run.output, 'dark'))
    expect(light).not.toBe(dark)
    for (const c of ['#4f46e5', '#b45309', '#0f766e', '#d3d7de', '#eceef2', '#5b6472', '#fff']) expect(dark.toLowerCase()).not.toContain(`"${c}"`)
  })
  it('the other-starts chart has no light colour left in the dark look', () => {
    const rows = [1, 2].map((i) => ({ span: { startDate: `2020-0${i}-01` }, lumpSum: { finalValue: 1 }, dollarCostAveraging: { finalValue: 2 }, buyDips: { finalValue: 3 } }))
    const windows = (scheme: 'light' | 'dark') => JSON.stringify(windowsOption({ rows } as unknown as Parameters<typeof windowsOption>[0], scheme))
    expect(windows('light')).not.toBe(windows('dark'))
    for (const c of ['#4f46e5', '#b45309', '#0f766e', '#d3d7de', '#eceef2', '#5b6472', '#fff']) expect(windows('dark').toLowerCase()).not.toContain(`"${c}"`)
  })

  it('the map ground follows the look; the tile colours do not', () => {
    const snapshot = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
    const tree = buildTree(snapshot, '1D')
    const light = treemapOption(tree, 'light')
    const dark = treemapOption(tree, 'dark')
    expect(JSON.stringify(light)).toContain(MAP_GROUND)
    expect(JSON.stringify(dark)).toContain(PALETTES.dark.ground)
    expect(JSON.stringify(dark)).not.toContain(`"${MAP_GROUND}"`)
    // the tiles' colours are in the data, and the data is the same
    expect(JSON.stringify(dark.series[0].data)).toBe(JSON.stringify(light.series[0].data))
    // and the colour scale, "no data" and zero colours are not theme values
    const colours = readFileSync('src/heatmap/colors.ts', 'utf8')
    expect(colours).not.toMatch(/theme|PALETTES|prefers-color-scheme/)
    expect(COLOUR_SCALE).toBeDefined()
    expect(NO_DATA_COLOUR).toMatch(/^#/)
    expect(ZERO_COLOUR).toMatch(/^#/)
  })
})

// ---- contrast, computed from the real values --------------------------------------------------------------------
const css = readFileSync('src/style.css', 'utf8')

function block(text: string, open: number): string {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i)
  }
  throw new Error('unclosed block')
}
function vars(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}
const lightVars = vars(block(css, css.indexOf(':root {')))
const darkAt = css.indexOf('@media (prefers-color-scheme: dark)')
const darkInner = block(css, css.indexOf('{', darkAt))
const darkVars = { ...lightVars, ...vars(block(darkInner, darkInner.indexOf('{'))) }

function themeVars(v: Record<string, string>): Record<string, string> {
  const resolved: Record<string, string> = {}
  for (const [k, val] of Object.entries(v)) {
    const m = val.match(/^var\((--[a-z0-9-]+)\)$/)
    resolved[k] = m ? v[m[1]] : val
  }
  return resolved
}
const lum = (hex: string) => {
  const h = hex.length === 4 ? '#' + hex.slice(1).split('').map((c) => c + c).join('') : hex
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const x = lum(a)
  const y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

describe.each([
  ['light', themeVars(lightVars), PALETTES.light],
  ['dark', themeVars(darkVars), PALETTES.dark],
] as const)('contrast in the %s look, from the real values', (name, v, p) => {
  const grounds = ['--bg', '--surface', '--soft']
  it('text colours reach 4.5 to 1 on the page, the cards and the soft panels', () => {
    for (const g of grounds) {
      for (const t of ['--ink', '--muted', '--accent', '--gain', '--loss']) expect(ratio(v[t], v[g]), `${name} ${t} on ${g}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('controls and the focus ring reach 3 to 1', () => {
    for (const g of grounds) {
      expect(ratio(v['--line-strong'], v[g]), `${name} outline on ${g}`).toBeGreaterThanOrEqual(3)
      expect(ratio(v['--accent'], v[g]), `${name} focus ring on ${g}`).toBeGreaterThanOrEqual(3)
    }
  })
  it('text on filled shapes reaches 4.5 to 1: the current tab, the pressed sort button, the sample banner, the problem box', () => {
    expect(ratio(v['--accent-ink'], v['--accent'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--on-ink'], v['--ink'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio('#ffffff', v['--danger'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--problem-ink'], v['--problem-bg'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--problem-line'], v['--bg'])).toBeGreaterThanOrEqual(3)
  })
  it('the soft hint pill and the disabled (muted) text are readable', () => {
    expect(ratio(v['--ink'], v['--soft'])).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--muted'], v['--surface'])).toBeGreaterThanOrEqual(4.5)
  })
  it('table pieces: header and unit text, losses, the hover row, the line under the header and the first column all read on each ground (T15)', () => {
    for (const g of ['--surface', '--soft']) {
      for (const t of ['--ink', '--muted', '--loss']) expect(ratio(v[t], v[g]), `${name} ${t} on ${g} (header, unit, loss, row text)`).toBeGreaterThanOrEqual(4.5)
    }
    expect(ratio(v['--line-strong'], v['--surface']), `${name} line under the table header`).toBeGreaterThanOrEqual(3)
  })
  it('the one focus ring reaches 3 to 1 on every ground and differs from the unfocused field border; the typed part of a date is readable on its tint (T15)', () => {
    for (const g of ['--bg', '--surface', '--soft']) expect(ratio(v['--accent'], v[g]), `${name} ring on ${g}`).toBeGreaterThanOrEqual(3)
    expect(ratio(v['--accent'], v['--line-strong']), `${name} ring against the unfocused border`).toBeGreaterThanOrEqual(1.5)
    const blend = (rgba: string, ground: string) => {
      const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(rgba)!
      const g = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16))
      return '#' + [0, 1, 2].map((k) => Math.round(+m[4] * +m[k + 1] + (1 - +m[4]) * g[k]).toString(16).padStart(2, '0')).join('')
    }
    for (const g of ['--surface', '--soft']) expect(ratio(v['--ink'], blend(v['--accent-soft'], v[g])), `${name} date part on ${g}`).toBeGreaterThanOrEqual(4.5)
    // Our drop-down (T15 2b): text on the chosen row, on the row the keys are on, and the 3px bar against that row.
    const strong = blend(v['--accent-soft-strong'], v['--surface'])
    expect(ratio(v['--ink'], blend(v['--accent-soft'], v['--surface'])), `${name} text on the chosen row`).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--ink'], strong), `${name} text on the chosen row the keys are on`).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v['--accent'], strong), `${name} bar against the active row`).toBeGreaterThanOrEqual(3)
    expect(ratio(v['--accent-ink'], v['--accent']), `${name} chosen day in the calendar`).toBeGreaterThanOrEqual(4.5)
  })
  it('chart lines reach 3 to 1 and chart text 4.5 to 1 on the page colour', () => {
    expect(lum(p.ground)).toBeCloseTo(lum(v['--bg']), 6)
    expect(lum(p.marker)).toBeCloseTo(lum(v['--bg']), 6)
    for (const c of [...p.lines, p.fall, p.tier]) expect(ratio(c, p.ground), `${name} line ${c}`).toBeGreaterThanOrEqual(3)
    expect(ratio(p.text, p.ground)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(p.ink, p.tooltipBg)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(p.tooltipBorder, p.tooltipBg)).toBeGreaterThan(1)
  })
})

describe('the style sheet', () => {
  it('has a dark set that changes the same names, and the page asks for both looks', () => {
    for (const k of ['--bg', '--surface', '--soft', '--ink', '--muted', '--line', '--line-strong', '--accent', '--accent-ink', '--gain', '--loss', '--danger', '--backdrop']) {
      expect(darkVars[k], k).toBeDefined()
      expect(vars(darkInner)[k], `${k} is set in the dark set`).toBeDefined()
    }
    expect(readFileSync('index.html', 'utf8')).toContain('<meta name="color-scheme" content="light dark" />')
    expect(vars(darkInner)['color-scheme'] ?? darkInner).toContain('color-scheme: dark')
  })
  it('keeps colours only in the two named sets, apart from the white banner text and the box labels (which sit on the same tiles in both looks)', () => {
    const outside = css.replace(block(css, css.indexOf(':root {')), '').replace(block(css, css.indexOf('{', darkAt)), '')
    const found = [...outside.matchAll(/(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\))/g)].map((m) => m[1])
    expect(found.sort()).toEqual(['#fff', '#fff', 'rgba(0, 0, 0, 0.55)'].sort())
  })
})
