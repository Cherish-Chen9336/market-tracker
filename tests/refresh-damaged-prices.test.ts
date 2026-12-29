/**
 * A price answer that arrives damaged must stop the refresh, not pass as "no price".
 * Every trap uses TCC, the smallest company of the invented world: its absence alone
 * would pass the missing-price gates. All data is invented.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { REPORT_FILE, SNAPSHOT_FILE } from '../scripts/snapshot-io.ts'
import { COMPANIES_URL } from '../scripts/sources/companies.ts'
import { WEIGHTS_URL } from '../scripts/sources/weights.ts'
import { defaultSpec, makeWorld } from './fixtures/world.ts'

interface Chart {
  chart: { result: { timestamp: unknown[]; indicators: { quote: { close: (number | null)[] }[] } }[] }
}

/** The invented internet, with TCC's price address answered by `tcc`. */
function serve(tcc?: (good: Chart) => Response): typeof fetch {
  const world = makeWorld(defaultSpec())
  return (async (input: string | URL | Request) => {
    const url = String(input)
    if (url === COMPANIES_URL) return new Response(world.listCsv)
    if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
    if (url.startsWith('https://api.frankfurter.dev/v1/')) return new Response(JSON.stringify(world.fxJson))
    const symbol = decodeURIComponent(/\/chart\/([^?]+)\?/.exec(url)?.[1] ?? '')
    const json = world.charts.get(symbol)
    if (symbol === 'TCC' && tcc) return tcc(structuredClone(json) as Chart)
    return json ? new Response(JSON.stringify(json)) : new Response('Not Found', { status: 404 })
  }) as typeof fetch
}

/** TCC's chart after `change`. */
const changed = (change: (result: Chart['chart']['result'][0]) => void) => (good: Chart) => {
  change(good.chart.result[0])
  return new Response(JSON.stringify(good))
}

const stamp = (change: (timestamps: unknown[]) => void) => changed((r) => change(r.timestamp))

const UNREADABLE = /no readable date/
const APART = /not next to each other/

const damaged: [string, (good: Chart) => Response, RegExp | null][] = [
  ['1.1 a day stamp that is not a number', stamp((t) => (t[t.length - 5] = 'not-a-number')), UNREADABLE],
  ['1.1 a day stamp that is empty', stamp((t) => (t[0] = null)), UNREADABLE],
  ['1.1 a day stamp too large to be a date', stamp((t) => (t[t.length - 1] = 1e20)), UNREADABLE],
  [
    '1.2 one date in two places that are not next to each other',
    changed((r) => {
      const [first, second] = r.timestamp.slice(-2) as number[]
      r.timestamp = [first, second, first + 100]
      r.indicators.quote[0].close = [10, 11, 12]
    }),
    APART,
  ],
  ['1.4 text that is not data', () => new Response('<html>oops</html>'), null],
  ['1.4 days and prices of different lengths', changed((r) => void r.indicators.quote[0].close.pop()), null],
]

describe('price answers that arrive damaged or missing', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mt-damaged-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const run = (fetchImpl: typeof fetch, now = '2026-12-24T14:00:00Z') =>
    runRefresh({ client: new PoliteClient({ fetchImpl, sleep: async () => {}, retryWaitsMs: [1, 1] }), dataDir: dir, now: new Date(now), force: true })
  const read = (name: string) => readFile(path.join(dir, name), 'utf8')

  describe.each(damaged)('%s', (_name, tcc, kind) => {
    const expectNamed = async (text: string) => {
      for (const t of [text, await read(REPORT_FILE)]) {
        expect(t).toContain('TCC')
        expect(t).not.toContain('ACCEPTED')
        if (kind) expect(t).toMatch(kind)
      }
    }

    it('keeps the earlier snapshot byte for byte and names the company', async () => {
      expect((await run(serve())).outcome).toBe('saved')
      const before = await readFile(path.join(dir, SNAPSHOT_FILE))
      const result = await run(serve(tcc), '2026-12-24T15:30:00Z')
      expect(result.outcome).not.toBe('saved')
      expect(await readFile(path.join(dir, SNAPSHOT_FILE))).toEqual(before)
      expect((await readdir(dir)).sort()).toEqual([REPORT_FILE, SNAPSHOT_FILE])
      await expectNamed(result.text)
    })

    it('saves no snapshot into an empty folder', async () => {
      const result = await run(serve(tcc))
      expect(result.outcome).not.toBe('saved')
      expect(await readdir(dir)).toEqual([REPORT_FILE])
      await expectNamed(result.text)
    })
  })

  it('1.6 a download refused after all retries is still a missing price with a warning', async () => {
    let asked = 0
    const result = await run(serve(() => (asked++, new Response('oops', { status: 500 }))))
    expect(asked).toBe(3)
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
    expect(result.report?.warnings.join('\n')).toContain('TCC')
  })

  it('1.7 a day repeated right after itself is still fine', async () => {
    const result = await run(
      serve(
        changed((r) => {
          r.timestamp.push((r.timestamp[r.timestamp.length - 1] as number) + 100)
          r.indicators.quote[0].close.push(42)
        }),
      ),
    )
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced).toEqual([])
    const saved = JSON.parse(await read(SNAPSHOT_FILE)) as { companies: { ticker: string; price: number | null }[] }
    expect(saved.companies.find((c) => c.ticker === 'TCC')?.price).toBe(42)
  })
})
