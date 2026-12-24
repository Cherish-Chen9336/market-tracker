import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError, PoliteClient, RefusedError, USER_AGENT } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { realFiles, SNAPSHOT_FILE, writeAtomically, type FileOps } from '../scripts/snapshot-io.ts'
import { COMPANIES_URL } from '../scripts/sources/companies.ts'
import { WEIGHTS_URL } from '../scripts/sources/weights.ts'
import { defaultSpec, makeWorld, type World } from './fixtures/world.ts'

const NO_WAIT = async () => {}

/** A fake internet serving the invented world; `hook` can refuse requests. */
function serve(world: World, hook?: (url: string, count: number) => Response | undefined): { fetchImpl: typeof fetch; urls: string[]; headers: Headers[] } {
  const urls: string[] = []
  const headers: Headers[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    urls.push(url)
    headers.push(new Headers(init?.headers))
    const refused = hook?.(url, urls.length)
    if (refused) return refused
    if (url === COMPANIES_URL) return new Response(world.listCsv)
    if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
    if (url.startsWith('https://api.frankfurter.dev/v1/')) return new Response(JSON.stringify(world.fxJson))
    const m = /\/v8\/finance\/chart\/([^?]+)\?/.exec(url)
    if (m) {
      const json = world.charts.get(decodeURIComponent(m[1]))
      return json ? new Response(JSON.stringify(json)) : new Response('Not Found', { status: 404 })
    }
    return new Response('?', { status: 404 })
  }) as typeof fetch
  return { fetchImpl, urls, headers }
}

describe('polite client', () => {
  it('sends a generic client name and nothing personal', async () => {
    const world = makeWorld(defaultSpec())
    const s = serve(world)
    await new PoliteClient({ fetchImpl: s.fetchImpl, sleep: NO_WAIT }).getText(COMPANIES_URL)
    expect(s.headers[0].get('user-agent')).toBe(USER_AGENT)
    expect(USER_AGENT).toBe('market-tracker-personal/1.0')
    // only letters, digits, slash, dot and hyphen: no spaces, no "@", nothing that could name a person
    expect(USER_AGENT).toMatch(/^[A-Za-z0-9./-]+$/)
  })
  it('pauses after every request', async () => {
    const waits: number[] = []
    const client = new PoliteClient({ fetchImpl: serve(makeWorld(defaultSpec())).fetchImpl, sleep: async (ms) => void waits.push(ms), pauseMs: 750 })
    await client.get(COMPANIES_URL)
    await client.get(COMPANIES_URL)
    expect(waits).toEqual([750, 750])
  })
  it('makes one request at a time, even when asked for many at once', async () => {
    let running = 0
    let most = 0
    const fetchImpl = (async () => {
      running++
      most = Math.max(most, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return new Response('x')
    }) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: NO_WAIT })
    await Promise.all([client.get('a'), client.get('b'), client.get('c')])
    expect(most).toBe(1)
  })
  it('retries with growing waits, then succeeds', async () => {
    const waits: number[] = []
    let calls = 0
    const fetchImpl = (async () => (++calls < 3 ? new Response('busy', { status: 429 }) : new Response('ok'))) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: async (ms) => void waits.push(ms), pauseMs: 1, retryWaitsMs: [100, 200, 400] })
    expect(await client.getText('x')).toBe('ok')
    expect(calls).toBe(3)
    expect(waits).toEqual([100, 200, 1])
  })
  it('a 404 is "not found": no retries', async () => {
    let calls = 0
    const fetchImpl = (async () => (++calls, new Response('no', { status: 404 }))) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: NO_WAIT })
    await expect(client.get('x')).rejects.toBeInstanceOf(NotFoundError)
    expect(calls).toBe(1)
    expect(client.stopped).toBe(false)
  })
  it('stops for good after three refusals in a row', async () => {
    let calls = 0
    const fetchImpl = (async () => (++calls, new Response('no', { status: 503 }))) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: NO_WAIT, retryWaitsMs: [1, 1] })
    for (let i = 0; i < 3; i++) await expect(client.get('x')).rejects.toBeInstanceOf(RefusedError)
    expect(calls).toBe(9) // 3 requests, each tried 3 times
    expect(client.stopped).toBe(true)
    await expect(client.get('x')).rejects.toThrow(/Stopped/)
    expect(calls).toBe(9) // no further request was sent
  })
  it('an explicit access denial (403, 451) stops the whole run at once: one request, no retries', async () => {
    for (const status of [403, 451]) {
      let calls = 0
      const waits: number[] = []
      const fetchImpl = (async () => (++calls, new Response('no', { status }))) as typeof fetch
      const client = new PoliteClient({ fetchImpl, sleep: async (ms) => void waits.push(ms) })
      await expect(client.get('x')).rejects.toBeInstanceOf(RefusedError)
      expect(calls).toBe(1)
      expect(waits).not.toContain(5_000) // no retry wait
      expect(client.stopped).toBe(true)
      await expect(client.get('y')).rejects.toThrow(/Stopped/)
      expect(calls).toBe(1)
    }
  })
  it('the documented attempt counts: a failing request is tried 4 times (three retries, waits 5, 20, 60 seconds)', async () => {
    let calls = 0
    const waits: number[] = []
    const fetchImpl = (async () => (++calls, new Response('oops', { status: 500 }))) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: async (ms) => void waits.push(ms) })
    await expect(client.get('x')).rejects.toBeInstanceOf(RefusedError)
    expect(calls).toBe(4)
    expect(waits.slice(0, 3)).toEqual([5_000, 20_000, 60_000])
    expect(client.stopped).toBe(false)
    for (let i = 0; i < 2; i++) await expect(client.get('x')).rejects.toBeInstanceOf(RefusedError)
    expect(client.stopped).toBe(true) // three failed requests in a row
    expect(calls).toBe(12)
  })
  it('429 with Retry-After waits that long, capped at 120 seconds', async () => {
    const waits: number[] = []
    let calls = 0
    const answers = ['30', '999', undefined]
    const fetchImpl = (async () => {
      const after = answers[calls++]
      return calls <= 3 ? new Response('busy', { status: 429, headers: after ? { 'Retry-After': after } : {} }) : new Response('ok')
    }) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: async (ms) => void waits.push(ms), pauseMs: 1 })
    expect(await client.getText('x')).toBe('ok')
    expect(waits).toEqual([30_000, 120_000, 60_000, 1]) // 3rd retry has no header: the normal 60 s step
  })
  it('a success in between resets the count', async () => {
    let calls = 0
    const fetchImpl = (async () => (++calls % 4 === 0 ? new Response('ok') : new Response('no', { status: 500 }))) as typeof fetch
    const client = new PoliteClient({ fetchImpl, sleep: NO_WAIT, retryWaitsMs: [1, 1, 1] })
    await expect(client.get('x')).resolves.toBeInstanceOf(Buffer)
    expect(client.stopped).toBe(false)
  })
})

describe('whole refresh against the pretend internet', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mt-refresh-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  const client = (fetchImpl: typeof fetch) => new PoliteClient({ fetchImpl, sleep: NO_WAIT, retryWaitsMs: [1, 1] })
  const readSaved = async () => JSON.parse(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8'))
  const now = new Date('2026-12-24T14:00:00Z')

  it('saves a snapshot and a report, asking for each company once, one after another', async () => {
    const s = serve(makeWorld(defaultSpec()))
    const result = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now })
    expect(result.outcome).toBe('saved')
    const saved = await readSaved()
    expect(saved.version).toBe(1)
    expect(saved.marketDay).toBe('2026-12-23')
    expect(saved.companies).toHaveLength(55)
    expect(s.urls.length).toBe(1 + 1 + 1 + 2 + 55) // list, weights, rates, two indexes, companies
    expect(await readFile(path.join(dir, 'last-refresh-report.txt'), 'utf8')).toContain('ACCEPTED')
    expect((await readdir(dir)).sort()).toEqual(['last-refresh-report.txt', 'snapshot.json'])
  })

  it('refreshes at most once per trading day unless forced', async () => {
    const s = serve(makeWorld(defaultSpec()))
    await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now })
    const before = s.urls.length
    const again = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now: new Date('2026-12-24T20:00:00Z') })
    expect(again.outcome).toBe('skipped')
    expect(s.urls.length).toBe(before)
    const forced = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now, force: true })
    expect(forced.outcome).toBe('saved')
    // after the next day's close it is allowed again without --force
    const spec = defaultSpec()
    spec.marketDay = '2026-12-24'
    spec.holdingsAsOf = '2026-12-23'
    spec.fxLastDay = '2026-12-24'
    const next = serve(makeWorld(spec))
    const later = await runRefresh({ client: client(next.fetchImpl), dataDir: dir, now: new Date('2026-12-24T23:00:00Z') })
    expect(later.outcome).toBe('saved')
    expect((await readSaved()).marketDay).toBe('2026-12-24')
  })

  it('the once-a-day check follows the market day, not the calendar: a weekend run does not download Friday again', async () => {
    const friday = defaultSpec()
    friday.marketDay = '2026-12-18'
    friday.holdingsAsOf = '2026-12-17'
    friday.fxLastDay = '2026-12-18'
    const s = serve(makeWorld(friday))
    const first = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now: new Date('2026-12-19T15:00:00Z') }) // Saturday morning
    expect(first.outcome).toBe('saved')
    const before = s.urls.length
    for (const when of ['2026-12-19T23:00:00Z', '2026-12-20T22:00:00Z', '2026-12-21T12:00:00Z']) {
      // Saturday evening, Sunday after 17:00 (the calendar day is "complete" but no session happened), Monday morning
      const again = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now: new Date(when) })
      expect(again.outcome).toBe('skipped')
    }
    expect(s.urls.length).toBe(before)
    const forced = await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now: new Date('2026-12-20T22:00:00Z'), force: true })
    expect(forced.outcome).toBe('saved')
  })

  it('a stale earlier save (feed was a day late) does not stop a later refresh the same calendar day', async () => {
    const late = defaultSpec()
    late.marketDay = '2026-12-22'
    late.holdingsAsOf = '2026-12-21'
    late.fxLastDay = '2026-12-22'
    const first = await runRefresh({ client: client(serve(makeWorld(late)).fetchImpl), dataDir: dir, now })
    expect(first.outcome).toBe('saved')
    expect((await readSaved()).marketDay).toBe('2026-12-22')
    const second = await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now: new Date('2026-12-24T20:00:00Z') })
    expect(second.outcome).toBe('saved')
    expect((await readSaved()).marketDay).toBe('2026-12-23')
  })

  it('asks for exchange rates starting before the first index day, so that day has a rate', async () => {
    const s = serve(makeWorld(defaultSpec()))
    await runRefresh({ client: client(s.fetchImpl), dataDir: dir, now })
    const fxUrl = s.urls.find((u) => u.startsWith('https://api.frankfurter.dev/'))
    expect(fxUrl).toContain('/v1/2016-11-29..2026-12-23?') // 10 years and 14 days back is 2016-12-09; ten days earlier
  })

  it('the report is saved before the snapshot goes live: if the report cannot be written, the old snapshot stays and the run says so', async () => {
    await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now })
    const before = await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')
    const noReport: FileOps = {
      ...realFiles,
      writeFile: async (file, text) => {
        if (file.includes('last-refresh-report')) throw new Error('disk full')
        await writeFile(file, text, 'utf8')
      },
    }
    const later = new Date('2026-12-24T15:30:00Z') // a different refresh time, so a new snapshot would differ in bytes
    const result = await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now: later, force: true, files: noReport })
    expect(result.outcome).toBe('stopped')
    expect(result.text).toContain('disk full')
    expect(result.text).toContain('previous snapshot')
    expect(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).toBe(before)
    expect((await readdir(dir)).filter((n) => n.includes('.tmp-'))).toEqual([])
  })

  it('a rejected snapshot (broken weights file) leaves the previous snapshot exactly as it was and says why', async () => {
    await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now })
    const before = await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')
    const broken = defaultSpec()
    broken.companies = broken.companies.slice(5)
    const result = await runRefresh({ client: client(serve(makeWorld(broken)).fetchImpl), dataDir: dir, now, force: true })
    expect(result.outcome).toBe('rejected')
    expect(result.text).toContain('REJECTED')
    expect(result.text).toMatch(/Weights of company rows total/)
    expect(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).toBe(before)
    expect(await readFile(path.join(dir, 'last-refresh-report.txt'), 'utf8')).toContain('REJECTED')
  })

  it('INTERRUPTED: a write cut off halfway leaves the previous snapshot whole and readable', async () => {
    await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now })
    const before = await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')
    const cutOff: FileOps = {
      ...realFiles,
      writeFile: async (file, text) => {
        await writeFile(file, text.slice(0, Math.floor(text.length / 2)), 'utf8') // half of it reaches the disk
        if (file.includes(SNAPSHOT_FILE)) throw new Error('power cut')
      },
    }
    const result = await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now, force: true, files: cutOff })
    expect(result.outcome).toBe('stopped')
    expect(result.text).toContain('power cut')
    expect(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).toBe(before)
    expect(JSON.parse(before).marketDay).toBe('2026-12-23')
    expect((await readdir(dir)).filter((n) => n.includes('.tmp-'))).toEqual([])
  })

  it('INTERRUPTED: a process killed after writing the temporary file, before the rename, changes nothing; the next run cleans up', async () => {
    await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now })
    const before = await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')
    await writeFile(path.join(dir, `${SNAPSHOT_FILE}.tmp-4242`), '{"half":', 'utf8') // what a kill leaves behind
    expect(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).toBe(before)
    const result = await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now, force: true })
    expect(result.outcome).toBe('saved')
    expect((await readdir(dir)).filter((n) => n.includes('.tmp-'))).toEqual([])
  })

  it('writeAtomically: failing at the rename keeps the old file and removes the temporary one', async () => {
    const file = path.join(dir, 'x.json')
    await writeFile(file, 'old', 'utf8')
    const failing: FileOps = { ...realFiles, rename: async () => { throw new Error('disk gone') } }
    await expect(writeAtomically(failing, file, 'new')).rejects.toThrow('disk gone')
    expect(await readFile(file, 'utf8')).toBe('old')
    expect(await readdir(dir)).toEqual(['x.json'])
  })

  it('INTERRUPTED: the internet gives out halfway (refusals): stops, previous snapshot untouched', async () => {
    await runRefresh({ client: client(serve(makeWorld(defaultSpec())).fetchImpl), dataDir: dir, now })
    const before = await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')
    // from the 20th request on, every answer is a refusal
    const s = serve(makeWorld(defaultSpec()), (_url, n) => (n >= 20 ? new Response('Too Many Requests', { status: 429 }) : undefined))
    const c = client(s.fetchImpl)
    const result = await runRefresh({ client: c, dataDir: dir, now, force: true })
    expect(result.outcome).toBe('stopped')
    expect(result.text).toMatch(/STOPPED/)
    expect(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).toBe(before)
    expect(c.stopped).toBe(true)
    expect(s.urls.length).toBe(19 + 3 * 3) // 3 refused requests, each tried 3 times, then no more
  })

  it('a single company the feed does not know is recorded as unpriced, and the run continues', async () => {
    const spec = defaultSpec()
    spec.companies[54].noPrices = true
    const result = await runRefresh({ client: client(serve(makeWorld(spec)).fetchImpl), dataDir: dir, now })
    expect(result.outcome).toBe('saved')
    expect(result.report?.unpriced.map((u) => u.ticker)).toEqual(['TCC'])
  })
})
