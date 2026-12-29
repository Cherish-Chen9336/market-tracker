/**
 * A day list or price list that is not a list, or a chart with more than one result block, is
 * damage, and a date in the future is looked for in every block. All data is invented.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { REPORT_FILE, SNAPSHOT_FILE } from '../scripts/snapshot-io.ts'
import { DamagedAnswerError, fetchPrices, parseChart } from '../scripts/sources/prices.ts'
import type { Snapshot } from '../scripts/types.ts'
import { changed, json, serve, tinySpec, type Answer } from './fixtures/damaged.ts'

const T0 = Date.parse('2026-12-01T12:00:00Z') / 1000
const DAY = 86_400
const IN_2030 = Date.parse('2030-01-02T14:30:00Z') / 1000

const block = (fields: object) => ({ meta: { gmtoffset: 0 }, ...fields })
const withClose = (close: unknown) => ({ indicators: { quote: [{ close }] } })
const chartOf = (result: unknown) => ({ chart: { error: null, result } })
const answer = (fields: object) => chartOf([block(fields)])

const good = block({ timestamp: [T0], ...withClose([10]) })
const future = block({ timestamp: [IN_2030], ...withClose([10]) })
const unreadableBlock = block({ timestamp: ['soon'], ...withClose([10]) })

describe('a price list that is not a list', () => {
  const closes: [string, unknown][] = [
    ['an object with a length', { 0: 100, length: 1 }],
    ['an object without a length', { 0: 100 }],
    ['an object with a length of zero', { length: 0 }],
    ['text as long as the day list', 'x'],
    ['a number', 100],
    ['zero', 0],
    ['false', false],
    ['empty text', ''],
  ]
  const days: [string, object][] = [
    ['with a day list', { timestamp: [T0] }],
    ['with no day list', {}],
    ['with a null day list', { timestamp: null }],
  ]

  describe.each(days)('%s', (_days, stamps) => {
    it.each(closes)('is refused: %s', (_name, close) => {
      expect(() => parseChart(answer({ ...stamps, ...withClose(close) }), 'AAA')).toThrow(/the price list is not a list/)
    })
  })
})

describe('a day list that is not a list', () => {
  it.each<[string, unknown]>([
    ['an object with a length', { 0: T0, length: 1 }],
    ['an object without a length', { 0: T0 }],
    ['text', 'soon'],
    ['a number', T0],
    ['zero', 0],
    ['false', false],
    ['empty text', ''],
  ])('is refused, with and without prices: %s', (_name, timestamp) => {
    for (const prices of [withClose([10]), withClose([]), withClose(null), {}]) {
      expect(() => parseChart(answer({ timestamp, ...prices }), 'AAA')).toThrow(/the day list is not a list/)
    }
  })
})

describe('the result blocks', () => {
  it.each<[string, unknown[]]>([
    ['two good ones', [good, good]],
    ['a good one and an empty one', [good, {}]],
    ['a good one and a null one', [good, null]],
    ['a damaged one and a good one', [unreadableBlock, good]],
  ])('more than one is refused: %s', (_name, result) => {
    expect(() => parseChart(chartOf(result), 'AAA')).toThrow(/more than one result/)
  })

  it.each<[string, unknown]>([
    ['keyed blocks', { 0: good, 1: future }],
    ['one keyed block', { 0: good }],
    ['text', 'soon'],
  ])('a result that is not a list is refused: %s', (_name, result) => {
    expect(() => parseChart(chartOf(result), 'AAA')).toThrow(/the result is not a list/)
  })

  const refusal = async (result: unknown) => {
    const client = new PoliteClient({ fetchImpl: (async () => json(chartOf(result))) as typeof fetch, sleep: async () => {} })
    const error = await fetchPrices(client, 'AAA', '2026-12-01', new Date('2026-12-24T14:00:00Z')).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DamagedAnswerError)
    return error as DamagedAnswerError
  }

  it.each<[string, unknown]>([
    ['the second block', [good, future]],
    ['the third block', [good, good, future]],
    ['a block after a null one', [null, future]],
    ['a second keyed block', { 0: good, 1: future }],
    ['a result that is itself the block', future],
  ])('the future-date search reaches %s', async (_name, result) => {
    expect((await refusal(result)).latestDay).toBe('2030-01-02')
  })

  it('the future-date search sees a stamp after the year 9999 in the second block', async () => {
    expect((await refusal([good, block({ timestamp: [1e20] })])).afterYear9999).toBe(true)
  })

  it('each block is read with its own offset', async () => {
    const late = { meta: { gmtoffset: DAY }, timestamp: [IN_2030] }
    expect((await refusal([good, late])).latestDay).toBe('2030-01-03')
  })
})

describe('what was read before is still read', () => {
  it.each<[string, object]>([
    ['no close', { indicators: { quote: [{}] } }],
    ['a null close', withClose(null)],
    ['no quote', {}],
  ])('a day list with %s keeps the last bar date', (_name, prices) => {
    expect(parseChart(answer({ timestamp: [T0, T0 + DAY], ...prices }), 'AAA')).toEqual({
      symbol: 'AAA',
      rows: [],
      droppedRows: 2,
      lastBarDate: '2026-12-02',
    })
  })

  it.each<[string, object]>([
    ['nothing at all', {}],
    ['a null day list and a null close', { timestamp: null, ...withClose(null) }],
    ['no days and a null close', withClose(null)],
    ['no days and an empty price list', withClose([])],
    ['empty lists', { timestamp: [], ...withClose([]) }],
  ])('%s is no data', (_name, fields) => {
    expect(parseChart(answer(fields), 'AAA')).toEqual({ symbol: 'AAA', rows: [], droppedRows: 0, lastBarDate: null })
  })

  it('one result block with lists is read', () => {
    expect(parseChart(chartOf([good]), 'AAA').rows).toEqual([{ date: '2026-12-01', close: 10 }])
  })

  it('an empty result list is still "no result"', () => {
    expect(() => parseChart(chartOf([]), 'AAA')).toThrow(/has no result/)
  })
})

describe('a whole refresh', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mt-lists-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const run = (answers: Record<string, Answer> = {}) =>
    runRefresh({
      client: new PoliteClient({ fetchImpl: serve(tinySpec(), answers), sleep: async () => {}, retryWaitsMs: [1, 1] }),
      dataDir: dir,
      now: new Date('2026-12-24T14:00:00Z'),
      force: true,
    })

  /** A second result block, after the good one, whose only stamp is `stamp`. */
  const secondBlock = (stamp: number): Answer => (chart) => {
    const result = chart.chart.result as object[]
    result.push(block({ timestamp: [stamp], ...withClose([10]) }))
    return json(chart)
  }

  it.each(['TCC', '^GSPC', '^SP500TR'])('a future stamp in a second block of %s stops the run', async (symbol) => {
    expect((await run()).outcome).toBe('saved')
    const before = await readFile(path.join(dir, SNAPSHOT_FILE))
    const result = await run({ [symbol]: secondBlock(IN_2030) })
    expect(result.outcome).toBe('stopped')
    expect(result.text).toContain(symbol)
    expect(result.text).toContain('more than one result')
    if (symbol === 'TCC') expect(result.text).toContain('date in the future (2030-01-02')
    expect(await readFile(path.join(dir, SNAPSHOT_FILE))).toEqual(before)
    expect((await readdir(dir)).sort()).toEqual([REPORT_FILE, SNAPSHOT_FILE])
  })

  it.each<[string, Answer]>([
    ['a second block with a past stamp', secondBlock(T0)],
    [
      'a price list that only looks like one',
      changed((r) => {
        r.timestamp = r.timestamp.slice(-1)
        r.indicators.quote[0].close = { 0: 100, length: 1 } as unknown as number[]
      }),
    ],
  ])('%s: saved with no data for TCC', async (_name, damage) => {
    const result = await run({ TCC: damage })
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
    const snapshot = JSON.parse(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')) as Snapshot
    expect(snapshot.companies.find((c) => c.ticker === 'TCC')?.price).toBeNull()
  })
})
