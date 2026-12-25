/** Number text for the screens. Every money amount is shown in RMB unless it says US dollars. */

const twoDecimals = (n: number): string => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "100,000.00 RMB" */
export const formatRmb = (n: number): string => `${twoDecimals(n)} RMB`

/** "+1,234.50 RMB" / "-1,234.50 RMB" (a gain or loss). Exact zero has no sign; a nonzero value under 0.005 shows as "+<0.01 RMB" / "-<0.01 RMB". */
export const formatRmbSigned = (n: number): string => {
  if (n === 0) return formatRmb(0)
  const sign = n > 0 ? '+' : '-'
  const text = twoDecimals(Math.abs(n))
  return text === '0.00' ? `${sign}<0.01 RMB` : `${sign}${text} RMB`
}

/** "100,000 RMB" for whole amounts, otherwise two decimals: for sentences. */
export const formatRmbPlain = (n: number): string => (Number.isInteger(n) ? `${n.toLocaleString('en-US')} RMB` : formatRmb(n))

export const formatUsd = (n: number): string => `${twoDecimals(n)} USD`

/** A fraction as a percent with two decimals: 0.1234 -> "12.34%". */
export const formatPct = (fraction: number): string => `${twoDecimals(fraction * 100)}%`

/** "+12.34%" / "-5.00%" / "0.00%" (exact zero). A nonzero value under 0.005% shows as "+<0.01%" / "-<0.01%". */
export const formatPctSigned = (fraction: number): string => {
  if (fraction === 0) return '0.00%'
  const sign = fraction > 0 ? '+' : '-'
  const text = formatPct(Math.abs(fraction))
  return text === '0.00%' ? `${sign}<0.01%` : `${sign}${text}`
}

/** A number with the fewest decimals (up to 6) that show it exactly: 1.5 -> "1.5", 100.02 -> "100.02". */
const shortest = (x: number): string => {
  for (let d = 0; d <= 6; d++) if (Math.abs(+x.toFixed(d) - x) <= 1e-9 * Math.max(1, Math.abs(x))) return x.toFixed(d)
  return x.toFixed(6)
}

/** A short money number for chart axes: 150000 -> "150k". Decimals are added as the number needs them, so different ticks never share a label. */
export const formatAxis = (n: number): string => {
  const abs = Math.abs(n)
  if (abs >= 1e9) return `${shortest(n / 1e9)}bn`
  if (abs >= 1e6) return `${shortest(n / 1e6)}m`
  if (abs >= 1e3) return `${shortest(n / 1e3)}k`
  return shortest(n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A day for display only: "2026-12-23" -> "23 Dec 2026". Anything that is not a plain YYYY-MM-DD day is returned as it came. */
export const formatDay = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m || +m[2] < 1 || +m[2] > 12) return iso
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`
}

/** A refresh time for display only, in UTC: "2026-12-24T10:25:41.000Z" -> "24 Dec 2026 10:25 UTC". Text that is not a date-time is returned as it came. */
export const formatRefreshed = (iso: string): string => {
  const t = new Date(iso)
  if (!/^\d{4}-\d{2}-\d{2}T/.test(iso) || Number.isNaN(t.getTime())) return iso
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())} UTC`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A day for display only, with its weekday: "2026-12-24" -> "Thu 24 Dec 2026". Anything that is not a real YYYY-MM-DD calendar day is returned as it came. */
export const formatDayWithWeekday = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return iso
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  // A day that does not exist (31 Feb) rolls over in Date; show it as it came instead of a wrong weekday.
  if (t.getUTCFullYear() !== +m[1] || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3]) return iso
  return `${WEEKDAYS[t.getUTCDay()]} ${formatDay(iso)}`
}

/** Today's calendar date in New York ("2026-12-28") worked out from a clock reading; the device's own time zone does not matter. */
export const newYorkDay = (now: Date): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

/** How many New York calendar days after the market day the clock is now (negative if the clock is before it); null if the market day is not a real calendar day or the clock reading is not a time. */
export const daysSinceMarketDay = (marketDay: string, now: Date): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(marketDay)
  if (!m || Number.isNaN(now.getTime())) return null
  // A day that does not exist (31 Feb) rolls over in Date: it is not a market day.
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  if (t.getUTCFullYear() !== +m[1] || t.getUTCMonth() !== +m[2] - 1 || t.getUTCDate() !== +m[3]) return null
  const today = newYorkDay(now).split('-').map(Number)
  return Math.round((Date.UTC(today[0], today[1] - 1, today[2]) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86_400_000)
}

/** Three days is a normal weekend; four or more calendar days (New York) after the market day, the page says its file may be out of date. */
export const OUT_OF_DATE_DAYS = 4
export const OUT_OF_DATE_TEXT = 'This file may be out of date.'
export const maybeOutOfDate = (marketDay: string, now: Date = new Date()): boolean => {
  const d = daysSinceMarketDay(marketDay, now)
  return d !== null && d >= OUT_OF_DATE_DAYS
}
