/**
 * A price answer with prices but no days, or with a day stamp that is not a plain
 * YYYY-MM-DD date (milliseconds instead of seconds), is damage. All data is invented.
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { REPORT_FILE } from '../scripts/snapshot-io.ts'
import { COMPANIES_URL } from '../scripts/sources/companies.ts'
import { parseChart } from '../scripts/sources/prices.ts'
import { WEIGHTS_URL } from '../scripts/sources/weights.ts'
import { defaultSpec, makeWorld } from './fixtures/world.ts'

interface Result {
  timestamp?: unknown[] | null
  indicators: { quote: { close?: (number | null)[] }[] }
}

const T0 = Date.parse('2026-12-01T12:00:00Z') / 1000
const DAY = 86_400

const answer = (result: object) => ({ chart: { error: null, result: [{ meta: { gmtoffset: 0 }, ...result }] } })
const bars = (timestamp: unknown, close: (number | null)[]) => answer({ timestamp, indicators: { quote: [{ close }] } })

const noDays: [string, (r: Result) => void][] = [
  ['missing', (r) => void delete r.timestamp],
  ['null', (r) => void (r.timestamp = null)],
  ['empty', (r) => void (r.timestamp = [])],
]

/** A stamp in milliseconds, positive and negative: both give a year outside four digits. */
const badStamps: [string, number][] = [
  ['in milliseconds', T0 * 1000],
  ['negative, in milliseconds', -T0 * 1000],
]

describe('the price reader', () => {
  it.each(noDays)('refuses prices with a %s day list', (_name, change) => {
    const result: Result = { timestamp: [T0], indicators: { quote: [{ close: [10] }] } }
    change(result)
    expect(() => parseChart(answer(result), 'AAA')).toThrow(/do not line up/)
  })

  it.each([
    ['nothing at all', {}],
    ['a null day list and no quote', { timestamp: null }],
    ['empty lists', { timestamp: [], indicators: { quote: [{ close: [] }] } }],
    ['no days and an empty price list', { indicators: { quote: [{ close: [] }] } }],
  ])('still reads %s as no data', (_name, result) => {
    expect(parseChart(answer(result), 'AAA')).toEqual({ symbol: 'AAA', rows: [], droppedRows: 0, lastBarDate: null })
  })

  describe.each(badStamps)('a day stamp %s', (_name, bad) => {
    it.each([0, 1, 2])('is refused at position %i', (at) => {
      const stamps = [T0, T0 + DAY, T0 + 2 * DAY]
      stamps[at] = bad
      expect(() => parseChart(bars(stamps, [10, 11, 12]), 'AAA')).toThrow(/no readable date/)
    })
  })

  it.each([1e20, -1e20])('refuses the stamp %d as unreadable', (bad) => {
    expect(() => parseChart(bars([T0, bad], [10, 11]), 'AAA')).toThrow(/no readable date/)
  })

  it('still passes an ordinary future date on to the future-date check', () => {
    const future = Date.parse('2030-01-02T12:00:00Z') / 1000
    expect(parseChart(bars([T0, future], [10, null]), 'AAA').lastBarDate).toBe('2030-01-02')
  })
})

describe('a whole refresh with a damaged answer for one small company', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mt-days-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  /** Run the refresh on the invented internet, with TCC's price answer changed. */
  const run = (change: (r: Result) => void) => {
    const world = makeWorld(defaultSpec())
    change((world.charts.get('TCC') as { chart: { result: Result[] } }).chart.result[0])
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input)
      if (url === COMPANIES_URL) return new Response(world.listCsv)
      if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
      if (url.startsWith('https://api.frankfurter.dev/v1/')) return new Response(JSON.stringify(world.fxJson))
      const json = world.charts.get(decodeURIComponent(/\/chart\/([^?]+)\?/.exec(url)?.[1] ?? ''))
      return json ? new Response(JSON.stringify(json)) : new Response('Not Found', { status: 404 })
    }) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: async () => {}, retryWaitsMs: [1, 1] })
    return runRefresh({ client, dataDir: dir, now: new Date('2026-12-24T14:00:00Z'), force: true })
  }

  /** Saved, with TCC (and only TCC) shown as having no price, and warned about. */
  const expectNoData = async (change: (r: Result) => void, reason: RegExp) => {
    const result = await run(change)
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
    expect(result.report?.warnings.join('\n')).toContain('TCC')
    expect(result.text).toMatch(reason)
  }

  const badAt = (where: string, bad: number) => (r: Result) => {
    const stamps = r.timestamp as unknown[]
    stamps[where === 'first' ? 0 : where === 'last' ? stamps.length - 1 : stamps.length - 5] = bad
  }

  it.each(noDays)('1.4 shows no data when the day list is %s', async (_name, change) => {
    await expectNoData(change, /do not line up/)
  })

  describe.each(['first', 'middle', 'last'])('a day stamp in milliseconds as the %s one', (where) => {
    it('1.12 does not save a positive one: it is a date in the future', async () => {
      const result = await run(badAt(where, T0 * 1000))
      expect(result.outcome).not.toBe('saved')
      expect(result.text).toContain('TCC')
      expect(result.text).toMatch(/no readable date/)
      expect(result.text).toContain('date in the future')
      expect(await readdir(dir)).toEqual([REPORT_FILE])
    })

    it('1.12 shows no data for a negative one', async () => {
      await expectNoData(badAt(where, -T0 * 1000), /no readable date/)
    })
  })

  it('rejects an ordinary future date at the future-date gate', async () => {
    const result = await run((r) => {
      const stamps = r.timestamp as unknown[]
      stamps[stamps.length - 1] = Date.parse('2030-01-02T14:30:00Z') / 1000
    })
    expect(result.outcome).toBe('rejected')
    expect(result.text).toContain('date in the future (2030-01-02')
  })
})
