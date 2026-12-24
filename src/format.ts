/** Number text for the screens. Every money amount is shown in RMB unless it says US dollars. */

const twoDecimals = (n: number): string => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "100,000.00 RMB" */
export const formatRmb = (n: number): string => `${twoDecimals(n)} RMB`

/** "+1,234.50 RMB" / "-1,234.50 RMB" (a gain or loss; zero has no sign). */
export const formatRmbSigned = (n: number): string => (n > 0 ? '+' : n < 0 ? '-' : '') + formatRmb(Math.abs(n))

/** "100,000 RMB" for whole amounts, otherwise two decimals: for sentences. */
export const formatRmbPlain = (n: number): string => (Number.isInteger(n) ? `${n.toLocaleString('en-US')} RMB` : formatRmb(n))

export const formatUsd = (n: number): string => `${twoDecimals(n)} USD`

/** A fraction as a percent with two decimals: 0.1234 -> "12.34%". */
export const formatPct = (fraction: number): string => `${twoDecimals(fraction * 100)}%`

/** "+12.34%" / "-5.00%" / "0.00%". */
export const formatPctSigned = (fraction: number): string => {
  const text = formatPct(Math.abs(fraction))
  return fraction > 0 && text !== '0.00%' ? `+${text}` : fraction < 0 && text !== '0.00%' ? `-${text}` : text
}

/** A short money number for chart axes: 150000 -> "150k". */
export const formatAxis = (n: number): string => {
  const abs = Math.abs(n)
  if (abs >= 1e9) return `${+(n / 1e9).toFixed(2)}bn`
  if (abs >= 1e6) return `${+(n / 1e6).toFixed(2)}m`
  if (abs >= 1e3) return `${+(n / 1e3).toFixed(1)}k`
  return String(Math.round(n))
}
