import { useSyncExternalStore } from 'react'

/** The two looks. The page follows the device's own setting; it keeps no choice of its own. */
export type Scheme = 'light' | 'dark'

/** The colours the charts need. The page's own colours live in `style.css` (the same two sets, by name). The map's tile colours are in `heatmap/colors.ts` and are the same in both. */
export interface Palette {
  /** The page colour: the map's ground and the gap between boxes, and the fill under hollow markers. */
  ground: string
  /** The fill under a marker and the ring round a filled one: the page colour again (in the light look written the short way, as before). */
  marker: string
  /** Axis labels, legend text, tier labels. */
  text: string
  /** The one colour of the tooltip's text. */
  ink: string
  gridLine: string
  axisLine: string
  /** The three strategy lines: lump sum, dollar-cost averaging, buying dips. */
  lines: readonly [string, string, string]
  /** The fall line and the dashed tier lines of the falls chart. */
  fall: string
  tier: string
  tooltipBg: string
  tooltipBorder: string
}

export const PALETTES: Record<Scheme, Palette> = {
  light: {
    ground: '#ffffff',
    marker: '#fff',
    text: '#5b6472',
    ink: '#14181f',
    gridLine: '#eceef2',
    axisLine: '#d3d7de',
    lines: ['#4f46e5', '#b45309', '#0f766e'],
    fall: '#5b6472',
    tier: '#8a93a0',
    tooltipBg: '#ffffff',
    tooltipBorder: '#e4e7ec',
  },
  dark: {
    ground: '#0f131a',
    marker: '#0f131a',
    text: '#9ba4b3',
    ink: '#e8ebf0',
    gridLine: '#222934',
    axisLine: '#3a4350',
    lines: ['#9aa1ff', '#f2a93b', '#35d0c0'],
    fall: '#aab3c1',
    tier: '#7f8a9a',
    tooltipBg: '#1a202a',
    tooltipBorder: '#3a4350',
  },
}

const QUERY = '(prefers-color-scheme: dark)'

/** What the device asks for right now. Without `matchMedia` (a test, an old browser) the light look. */
export function currentScheme(): Scheme {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches ? 'dark' : 'light'
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const list = window.matchMedia(QUERY)
  list.addEventListener?.('change', onChange)
  return () => list.removeEventListener?.('change', onChange)
}

/** The device's current look; the component draws again when the device changes it, with no reload. The first draw already uses the right look. */
export function useScheme(): Scheme {
  return useSyncExternalStore(subscribe, currentScheme, () => 'light')
}

/** The look every chart has in common: tooltip colours, the pointer line, and the axis text. Spread into an option's `tooltip`. */
export function tooltipLook(p: Palette) {
  return {
    backgroundColor: p.tooltipBg,
    borderColor: p.tooltipBorder,
    textStyle: { color: p.ink },
    axisPointer: { lineStyle: { color: p.text } },
  }
}

/** Time or value axis look: line, ticks and labels in the theme's colours. */
export function axisLook(p: Palette) {
  return {
    axisLine: { lineStyle: { color: p.axisLine } },
    axisTick: { lineStyle: { color: p.axisLine } },
    axisLabel: { color: p.text },
    nameTextStyle: { color: p.text },
  }
}
