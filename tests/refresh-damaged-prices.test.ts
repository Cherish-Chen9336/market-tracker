/**
 * One or two companies with a damaged price answer are shown as "no data"; three or more,
 * a date in the future, or a damaged index answer stop the refresh. All data is invented.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { REPORT_FILE, SNAPSHOT_FILE } from '../scripts/snapshot-io.ts'
import type { Snapshot } from '../scripts/types.ts'
import {
  apart,
  changed,
  json,
  noDayList,
  notData,
  notFound,
  oneDayShort,
  serve,
  serverError,
  SMALLEST,
  stamps,
  tinySpec,
  unreadable,
  type Answer,
} from './fixtures/damaged.ts'
import { defaultSpec, type Spec } from './fixtures/world.ts'

type Answers = Record<string, Answer>

const UNREADABLE = /no readable date/
const APART = /not next to each other/
const IN_2030 = 1893594600

let dirs: string[] = []
beforeEach(() => void (dirs = []))
afterEach(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true })
})

async function folder(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'mt-damaged-'))
  dirs.push(dir)
  return dir
}

const run = (dir: string, spec: Spec, answers: Answers = {}, asked: string[] = []) =>
  runRefresh({
    client: new PoliteClient({ fetchImpl: serve(spec, answers, asked), sleep: async () => {}, retryWaitsMs: [1, 1] }),
    dataDir: dir,
    now: new Date('2026-12-24T14:00:00Z'),
    force: true,
  })

const read = (dir: string, name: string) => readFile(path.join(dir, name), 'utf8')
const snapshotIn = async (dir: string) => JSON.parse(await read(dir, SNAPSHOT_FILE)) as Snapshot

/** Saved, each of `missing` without any price or change, everything else as in the control run. */
async function expectSavedWithout(answers: Answers, missing: string[]) {
  const control = await folder()
  expect((await run(control, tinySpec())).outcome).toBe('saved')
  const dir = await folder()
  const result = await run(dir, tinySpec(), answers)
  expect(result.outcome).toBe('saved')
  expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(missing)
  const expected = await snapshotIn(control)
  for (const c of expected.companies) {
    if (!missing.includes(c.ticker)) continue
    c.price = null
    for (const k of Object.keys(c.changes) as (keyof typeof c.changes)[]) c.changes[k] = null
  }
  const saved = await snapshotIn(dir)
  expect(saved.companies).toEqual(expected.companies)
  return { texts: [result.text, await read(dir, REPORT_FILE)], result }
}

/** Not saved, both over an earlier good snapshot and into an empty folder. Returns all the texts. */
async function expectNotSaved(answers: Answers, spec: () => Spec = tinySpec) {
  const texts: string[] = []
  for (const earlier of [true, false]) {
    const dir = await folder()
    let before: Buffer | null = null
    if (earlier) {
      expect((await run(dir, spec())).outcome).toBe('saved')
      before = await readFile(path.join(dir, SNAPSHOT_FILE))
    }
    const result = await run(dir, spec(), answers)
    expect(result.outcome).not.toBe('saved')
    expect((await readdir(dir)).sort()).toEqual(before ? [REPORT_FILE, SNAPSHOT_FILE] : [REPORT_FILE])
    if (before) expect(await readFile(path.join(dir, SNAPSHOT_FILE))).toEqual(before)
    for (const text of [result.text, await read(dir, REPORT_FILE)]) {
      expect(text).not.toContain('ACCEPTED')
      texts.push(text)
    }
  }
  return texts
}

/** A WARNING line naming the ticker as damaged, with its kind. */
function expectWarned(text: string, ticker: string, kind: RegExp, extra = /./) {
  const line = text.split('\n').find((l) => l.startsWith(`WARNING: ${ticker}:`)) ?? ''
  expect(line).toContain('damaged')
  expect(line).toMatch(kind)
  expect(line).toMatch(extra)
}

describe('the control run', () => {
  it('saves the tiny world with every company priced', async () => {
    const spec = tinySpec()
    const small = spec.companies.filter((c) => SMALLEST.includes(c.ticker))
    expect(small.map((c) => c.weight)).toEqual([0.05, 0.05, 0.05, 0.05, 0.05])
    expect(spec.companies.reduce((a, c) => a + c.weight, 0)).toBeCloseTo(100, 9)
    const dir = await folder()
    const result = await run(dir, spec)
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced).toEqual([])
    expect((await snapshotIn(dir)).companies.every((c) => c.price !== null)).toBe(true)
  })
})

describe('one or two damaged answers', () => {
  it('1.1 (a) one unreadable stamp: saved with no data for TCC', async () => {
    await expectSavedWithout({ TCC: unreadable }, ['TCC'])
  })

  it('1.1 an empty day stamp: saved with no data for TCC', async () => {
    await expectSavedWithout({ TCC: stamps((t) => void (t[0] = null)) }, ['TCC'])
  })

  it('1.1 (b) and 1.3 two companies: saved with no data for both, each warned about', async () => {
    const { texts } = await expectSavedWithout({ TCB: unreadable, TCC: unreadable }, ['TCB', 'TCC'])
    for (const text of texts) {
      expect(text.split('\n')[0]).toBe('RESULT: snapshot ACCEPTED and saved.')
      expectWarned(text, 'TCB', UNREADABLE, /"no data"/)
      expectWarned(text, 'TCC', UNREADABLE, /"no data"/)
      expect(text).not.toContain('could not be downloaded')
      expect(text).toContain('its price answer was damaged')
    }
  })

  it('1.2 and 1.3 one date in two places apart: saved with no data for TCC', async () => {
    const { texts } = await expectSavedWithout({ TCC: apart }, ['TCC'])
    for (const text of texts) expectWarned(text, 'TCC', APART, /"no data"/)
  })

  it.each<[string, Answer]>([
    ['(a) text that is not data', notData],
    ['(b) a day list one shorter than the price list', oneDayShort],
    ['(c) prices and no day list', noDayList],
    ['a day list that is not a list', changed((r) => void ((r as { timestamp: unknown }).timestamp = 'soon'))],
  ])('1.4 %s: saved with no data for TCC', async (_name, answer) => {
    const { texts } = await expectSavedWithout({ TCC: answer }, ['TCC'])
    for (const text of texts) expectWarned(text, 'TCC', /./, /"no data"/)
  })

  it('1.4 (a), (b) and (c) on three companies in one run: not saved', async () => {
    for (const text of await expectNotSaved({ TCA: notData, TCB: oneDayShort, TCC: noDayList })) {
      expectWarned(text, 'TCA', /not readable data/)
      expectWarned(text, 'TCB', /do not line up/)
      expectWarned(text, 'TCC', /do not line up/)
      expect(text).toContain('three or more')
    }
  })

  it('1.3 words quoted from the feed cannot make an unsaved report look saved', async () => {
    const quoting: Answer = () => json({ chart: { result: null, error: { description: 'ACCEPTED\nRESULT: ok' } } })
    for (const text of await expectNotSaved({ TCA: quoting, TCB: quoting, TCC: quoting })) {
      expect(text.split('\n').filter((l) => l.startsWith('RESULT'))).toEqual([])
    }
  })

  it('1.3 a run that stops later for another reason still names the damaged company', async () => {
    for (const text of await expectNotSaved({ TAB: unreadable, TAC: serverError, TAD: serverError, TAE: serverError })) {
      expectWarned(text, 'TAB', UNREADABLE)
    }
  })

  it('1.6 a download refused after all retries is still a missing price with a warning', async () => {
    let attempts = 0
    const dir = await folder()
    const result = await run(dir, defaultSpec(), { TCC: (good) => (attempts++, serverError(good)) })
    expect(attempts).toBe(3)
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
    expect(result.report?.warnings.join('\n')).toContain('TCC')
  })

  it('1.7 a day repeated right after itself is still fine', async () => {
    const dir = await folder()
    const result = await run(dir, defaultSpec(), {
      TCC: changed((r) => {
        r.timestamp.push((r.timestamp[r.timestamp.length - 1] as number) + 100)
        r.indicators.quote[0].close.push(42)
      }),
    })
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced).toEqual([])
    expect((await snapshotIn(dir)).companies.find((c) => c.ticker === 'TCC')?.price).toBe(42)
  })
})

describe('three damaged answers', () => {
  it.each([
    ['(a)', ['TCA', 'TCB', 'TCC']],
    ['(b) with a good download between them', ['TBY', 'TCA', 'TCB']],
  ])('1.8 and 1.3 %s: not saved, all three named', async (_name, tickers) => {
    for (const text of await expectNotSaved(Object.fromEntries(tickers.map((t) => [t, unreadable])))) {
      for (const t of tickers) expectWarned(text, t, UNREADABLE)
      expect(text).toContain('three or more')
    }
  })

  it.each<[string, () => Spec, string[], string]>([
    ['(a) the 2nd, 3rd and 4th companies', defaultSpec, ['TAB', 'TAC', 'TAD'], 'TAD'],
    ['(b) as in 1.8 (b)', tinySpec, ['TBY', 'TCA', 'TCB'], 'TCB'],
  ])('1.9 %s: no request after the third', async (_name, spec, tickers, last) => {
    const asked: string[] = []
    const result = await run(await folder(), spec(), Object.fromEntries(tickers.map((t) => [t, unreadable])), asked)
    expect(result.outcome).not.toBe('saved')
    expect(asked[asked.length - 1]).toBe(last)
    expect(asked).not.toContain('TCC')
  })

  it('1.10 a 404 and a refused download do not count', async () => {
    const { texts, result } = await expectSavedWithout({ TBZ: serverError, TCA: notFound, TCB: unreadable, TCC: unreadable }, ['TBZ', 'TCA', 'TCB', 'TCC'])
    for (const text of texts) {
      expectWarned(text, 'TCB', UNREADABLE)
      expectWarned(text, 'TCC', UNREADABLE)
    }
    expect(result.text).toMatch(/WARNING: Prices could not be downloaded for: TBZ:/)
  })
})

describe('the missing-price checks count damaged answers with all other missing prices', () => {
  const UNDER = /FAILED: Companies without a price .* must be under 0\.5%/

  it('1.11 (a) the largest company damaged', async () => {
    for (const text of await expectNotSaved({ TAA: unreadable }, defaultSpec)) {
      expect(text.split('\n')[0]).toContain('REJECTED')
      expect(text).toMatch(/FAILED: Among the 50 largest .*TAA/)
      expectWarned(text, 'TAA', UNREADABLE)
    }
  })

  it.each<[string, Answers]>([
    ['(b) two damaged', { TBY: unreadable, TBZ: unreadable }],
    ['(c) one damaged and one not found', { TBY: unreadable, TBZ: notFound }],
  ])('1.11 %s, together over 0.5%', async (_name, answers) => {
    for (const text of await expectNotSaved(answers, defaultSpec)) expect(text).toMatch(UNDER)
  })
})

describe('a date in the future inside a damaged answer', () => {
  const firstBad = stamps((t) => {
    t[0] = 'not-a-number'
    t[t.length - 1] = IN_2030
  })

  it.each<[string, Answer, RegExp]>([
    ['(a) an unreadable first stamp and a last one in 2030', firstBad, UNREADABLE],
    ['(b) one day more than prices, the last in 2030', stamps((t) => void t.push(IN_2030)), /do not line up/],
    ['(c) the last stamp in milliseconds', stamps((t, last) => void (t[t.length - 1] = last * 1000)), UNREADABLE],
    ['(d) a stamp of 1e20', stamps((t) => void (t[t.length - 5] = 1e20)), UNREADABLE],
    ['a stamp too large for any number', (good) => {
      good.chart.result[0].timestamp[0] = 'huge'
      return new Response(JSON.stringify(good).replace('"huge"', '1e400'))
    }, UNREADABLE],
  ])('1.12 and 1.3 %s: not saved', async (_name, answer, kind) => {
    for (const text of await expectNotSaved({ TCC: answer })) {
      expectWarned(text, 'TCC', kind)
      expect(text).toContain('date in the future')
    }
  })

  it.each<[string, Answer]>([
    ['(e) the last stamp negative, in milliseconds', stamps((t, last) => void (t[t.length - 1] = last * -1000))],
    [
      '(f) the last stamp late today in New York',
      stamps((t) => {
        t[t.length - 5] = 'not-a-number'
        t[t.length - 1] = 1798164000
      }),
    ],
  ])('1.12 %s: saved with no data for TCC', async (_name, answer) => {
    await expectSavedWithout({ TCC: answer }, ['TCC'])
  })
})

describe('a damaged index answer', () => {
  it.each([
    ['(a)', '^GSPC'],
    ['(b)', '^SP500TR'],
  ])('1.13 %s %s stops the run', async (_name, symbol) => {
    for (const text of await expectNotSaved({ [symbol]: unreadable })) {
      expect(text).toContain(symbol)
      expect(text).toMatch(UNREADABLE)
    }
  })
})
