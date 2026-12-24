import type { PeriodKey } from '../../scripts/periods.ts'

/** The change (as a fraction) that gets the full colour, per period. Bigger moves are shown at full colour too. */
export const COLOUR_SCALE: Record<PeriodKey, number> = {
  '1D': 0.03,
  '1W': 0.05,
  '1M': 0.1,
  '3M': 0.15,
  '6M': 0.2,
  '1Y': 0.4,
  '5Y': 1.5,
  '10Y': 4,
}

export const NO_DATA_COLOUR = '#8b9099'
export const ZERO_COLOUR = '#3b4252'
const GAIN_FULL = '#2fd26a'
const LOSS_FULL = '#f23645'

export interface BoxColour {
  colour: string
  /** True when the move is bigger than the scale: the box shows the full colour. */
  beyondScale: boolean
}

const hex = (s: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number]
const mix = (from: string, to: string, t: number): string => {
  const a = hex(from)
  const b = hex(to)
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

/** Green for a gain, red for a loss, dark grey for exactly zero; the bigger the move the brighter. Null = grey "no data". */
export function colourFor(change: number | null, scale: number): BoxColour {
  if (change === null || !Number.isFinite(change)) return { colour: NO_DATA_COLOUR, beyondScale: false }
  if (change === 0) return { colour: ZERO_COLOUR, beyondScale: false }
  const t = Math.min(Math.abs(change) / scale, 1)
  return { colour: mix(ZERO_COLOUR, change > 0 ? GAIN_FULL : LOSS_FULL, t), beyondScale: Math.abs(change) > scale }
}

export const legendStops = (): { gain: [string, string]; loss: [string, string] } => ({
  gain: [ZERO_COLOUR, GAIN_FULL],
  loss: [ZERO_COLOUR, LOSS_FULL],
})

const PERIOD_NAMES: Record<PeriodKey, string> = {
  '1D': '1-Day',
  '1W': '1-Week',
  '1M': '1-Month',
  '3M': '3-Month',
  '6M': '6-Month',
  '1Y': '1-Year',
  '5Y': '5-Year',
  '10Y': '10-Year',
}

export const mapTitle = (period: PeriodKey): string => `S&P 500 - ${PERIOD_NAMES[period]} Performance`

const TINY = '<0.01%'

/** "+1.23%", "-0.50%", "0.00%" (only for exactly zero), "+<0.01%" / "-<0.01%" for a move too small to show; a fraction in, text out. Very large moves drop the decimals. */
export function signedPercent(change: number | null): string {
  if (change === null || !Number.isFinite(change)) return 'no data'
  if (change === 0) return '0.00%'
  const pct = change * 100
  const text = Math.abs(pct) >= 1000 ? Math.round(Math.abs(pct)).toLocaleString('en-US') : Math.abs(pct).toFixed(2)
  if (Number(text.replace(/,/g, '')) === 0) return `${pct > 0 ? '+' : '-'}${TINY}`
  return `${pct > 0 ? '+' : '-'}${text}%`
}

/** Shorter text for small boxes. */
export function shortPercent(change: number | null): string {
  if (change === null) return 'no data'
  if (change === 0) return '0.00%'
  const pct = change * 100
  const abs = Math.abs(pct)
  const text = abs >= 100 ? Math.round(abs).toLocaleString('en-US') : abs.toFixed(abs >= 10 ? 1 : 2)
  if (Number(text.replace(/,/g, '')) === 0) return `${pct > 0 ? '+' : '-'}${TINY}`
  return `${pct > 0 ? '+' : '-'}${text}%`
}
