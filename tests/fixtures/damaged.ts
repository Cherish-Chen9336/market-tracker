/**
 * Helpers for the damaged-answer tests: the tiny world, an invented internet that records
 * what it was asked, and ways to damage one chart. All data is invented.
 */
import { defaultSpec, makeWorld, type Spec } from './world.ts'
import { COMPANIES_URL } from '../../scripts/sources/companies.ts'
import { WEIGHTS_URL } from '../../scripts/sources/weights.ts'

export interface Chart {
  chart: { result: { timestamp: unknown[]; indicators: { quote: { close: (number | null)[] }[] } }[] }
}

export const SMALLEST = ['TBY', 'TBZ', 'TCA', 'TCB', 'TCC']

/** The default world, with the five smallest companies at 0.05% each and the rest of their weight on TAA. */
export function tinySpec(): Spec {
  const spec = defaultSpec()
  const largest = spec.companies[0]
  for (const c of spec.companies) {
    if (!SMALLEST.includes(c.ticker)) continue
    largest.weight += c.weight - 0.05
    c.weight = 0.05
  }
  return spec
}

export type Answer = (good: Chart) => Response

export const json = (value: unknown) => new Response(JSON.stringify(value))

/** The good chart after `change`. */
export const changed = (change: (result: Chart['chart']['result'][0]) => void): Answer => (good) => {
  change(good.chart.result[0])
  return json(good)
}

export const stamps = (change: (timestamps: unknown[], last: number) => void): Answer =>
  changed((r) => change(r.timestamp, r.timestamp[r.timestamp.length - 1] as number))

export const unreadable = stamps((t) => void (t[t.length - 5] = 'not-a-number'))

/** Three bars, the 1st and 3rd on the same date. */
export const apart = changed((r) => {
  const [first, second] = r.timestamp.slice(-2) as number[]
  r.timestamp = [first, second, first + 100]
  r.indicators.quote[0].close = [10, 11, 12]
})

export const notData: Answer = () => new Response('<html>oops</html>')
export const oneDayShort = changed((r) => void r.timestamp.pop())
export const noDayList = changed((r) => void delete (r as { timestamp?: unknown }).timestamp)
export const notFound: Answer = () => new Response('Not Found', { status: 404 })
export const serverError: Answer = () => new Response('oops', { status: 500 })

/** The invented internet. Chart requests are answered by `answers[symbol]` when there is one, and listed in `asked`. */
export function serve(spec: Spec, answers: Record<string, Answer> = {}, asked: string[] = []): typeof fetch {
  const world = makeWorld(spec)
  return (async (input: string | URL | Request) => {
    const url = String(input)
    const chart = /\/chart\/([^?]+)\?/.exec(url)
    const symbol = chart ? decodeURIComponent(chart[1]) : url
    asked.push(symbol)
    if (url === COMPANIES_URL) return new Response(world.listCsv)
    if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
    if (url.startsWith('https://api.frankfurter.dev/v1/')) return json(world.fxJson)
    const good = world.charts.get(symbol)
    if (answers[symbol]) return answers[symbol](structuredClone(good) as Chart)
    return good ? json(good) : notFound(good as never)
  }) as typeof fetch
}
