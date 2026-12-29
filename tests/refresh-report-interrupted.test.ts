/**
 * The report must never say "saved" for a snapshot that is not live (invented data only).
 * A "kill" is a pretend disk that carries out the first k changes and then refuses every
 * further change without effect, the code's own clean-up included.
 */
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { realFiles, REPORT_FILE, SNAPSHOT_FILE, type FileOps } from '../scripts/snapshot-io.ts'
import { COMPANIES_URL } from '../scripts/sources/companies.ts'
import { WEIGHTS_URL } from '../scripts/sources/weights.ts'
import { defaultSpec, makeWorld } from './fixtures/world.ts'

const SAVED = 'RESULT: snapshot ACCEPTED and saved.'
const T1 = new Date('2026-12-24T14:00:00Z')
const T2 = new Date('2026-12-24T15:30:00Z')
const LATER = new Date('2026-12-24T20:00:00Z') // the same market day is still the current one
const MARKET_DAY = '2026-12-23'

const world = makeWorld(defaultSpec())
const fetchImpl = (async (input: string | URL | Request) => {
  const url = String(input)
  if (url === COMPANIES_URL) return new Response(world.listCsv)
  if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
  if (url.startsWith('https://api.frankfurter.dev/v1/')) return new Response(JSON.stringify(world.fxJson))
  const m = /\/v8\/finance\/chart\/([^?]+)\?/.exec(url)
  const json = m ? world.charts.get(decodeURIComponent(m[1])) : undefined
  return json ? new Response(JSON.stringify(json)) : new Response('Not Found', { status: 404 })
}) as typeof fetch

const refresh = (dataDir: string, now: Date, options: { force?: boolean; files?: FileOps; fetchImpl?: typeof fetch } = {}) =>
  runRefresh({
    client: new PoliteClient({ fetchImpl: options.fetchImpl ?? fetchImpl, sleep: async () => {}, retryWaitsMs: [1, 1] }),
    dataDir,
    now,
    force: options.force,
    files: options.files,
  })

/** A disk that records every change and, after `allowed` of them, refuses all others without effect. */
function disk(allowed = Infinity): { files: FileOps; changes: string[] } {
  const changes: string[] = []
  const change = async (what: string, act: () => Promise<void>) => {
    if (changes.length >= allowed) throw new Error('killed')
    changes.push(what)
    await act()
  }
  const name = (file: string) => path.basename(file)
  const files: FileOps = {
    ...realFiles,
    mkdir: async (dir) => {
      if (changes.length >= allowed) throw new Error('killed')
      await realFiles.mkdir(dir)
    },
    writeFile: (file, text) => change(`write ${name(file)} ${text}`, () => realFiles.writeFile(file, text)),
    rename: (from, to) => change(`rename ${name(from)} ${name(to)}`, () => realFiles.rename(from, to)),
    rm: (file) => change(`delete ${name(file)}`, () => realFiles.rm(file)),
  }
  return { files, changes }
}

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mt-report-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const report = (dir: string) => readFile(path.join(dir, REPORT_FILE), 'utf8')
const liveTime = async (dir: string): Promise<string> => JSON.parse(await readFile(path.join(dir, SNAPSHOT_FILE), 'utf8')).refreshedAt
const namedTime = (text: string) => /^Refresh time \(UTC\): (.+)$/m.exec(text)?.[1]

/** 3.1: a saved claim on disk names the live snapshot. */
async function expectTrueClaim(dir: string, at: string): Promise<void> {
  const text = await report(dir)
  if (text.split('\n').includes(SAVED)) expect(namedTime(text), at).toBe(await liveTime(dir))
}

/** The folder after a good save at T1, and every change a forced refresh at T2 makes to it. */
async function setUp(): Promise<{ template: string; changes: string[] }> {
  const template = path.join(root, 'template')
  await refresh(template, T1)
  const recording = path.join(root, 'recording')
  await cp(template, recording, { recursive: true })
  const recorder = disk()
  expect((await refresh(recording, T2, { force: true, files: recorder.files })).outcome).toBe('saved')
  return { template, changes: recorder.changes }
}

/** What the folder holds after the T2 refresh was killed after k changes. */
async function killedAfter(k: number, setup: { template: string; changes: string[] }): Promise<string> {
  const dir = path.join(root, `k${k}`)
  await cp(setup.template, dir, { recursive: true })
  const killed = disk(k)
  await refresh(dir, T2, { force: true, files: killed.files }).catch(() => undefined)
  expect(killed.changes).toEqual(setup.changes.slice(0, k))
  return dir
}

describe('the report never says "saved" for a snapshot that is not live', () => {
  it('3.1: killed after any number of disk changes, a saved claim names the live snapshot', async () => {
    const setup = await setUp()
    for (let k = 0; k <= setup.changes.length; k++) {
      await expectTrueClaim(await killedAfter(k, setup), `killed after ${k} changes`)
    }
  })

  it('3.2: the next ordinary run settles whatever was left, then skips', async () => {
    const setup = await setUp()
    const t1Report = await readFile(path.join(setup.template, REPORT_FILE), 'utf8')
    const seen = new Set<string>()
    for (let k = 0; k <= setup.changes.length; k++) {
      const at = `killed after ${k} changes`
      const dir = await killedAfter(k, setup)
      const published = (await liveTime(dir)) === T2.toISOString()
      // Had the killed run put a report of its own in place?
      const ownReport = (await report(dir)) !== t1Report
      expect((await refresh(dir, LATER)).outcome, at).toBe('skipped')
      const text = await report(dir)
      await expectTrueClaim(dir, at)
      expect((await readdir(dir)).sort(), at).toEqual([REPORT_FILE, SNAPSHOT_FILE])
      expect(text, at).not.toContain('publishing not yet confirmed')
      if (published) {
        seen.add('after the rename')
        expect(text.split('\n')[0], at).toBe(SAVED)
        expect(namedTime(text), at).toBe(T2.toISOString())
      } else if (ownReport) {
        seen.add('between report and rename')
        expect(await liveTime(dir), at).toBe(T1.toISOString())
        expect(text, at).not.toContain(SAVED)
        expect(text, at).toContain('interrupted before publishing')
        expect(text, at).toContain(`Market day (last completed US trading day): ${MARKET_DAY}`)
        expect(namedTime(text), at).toBe(T1.toISOString())
      } else {
        seen.add('no trace')
        expect(await liveTime(dir), at).toBe(T1.toISOString())
        expect(text, at).toBe(t1Report)
      }
    }
    expect([...seen].sort()).toEqual(['after the rename', 'between report and rename', 'no trace'])
  })

  it('3.2: a first-ever run killed before publishing is settled before anything is downloaded', async () => {
    const recorder = disk()
    await refresh(path.join(root, 'recording'), T1, { files: recorder.files })
    const publish = recorder.changes.findIndex((c) => c.startsWith('rename') && c.endsWith(` ${SNAPSHOT_FILE}`))
    const dir = path.join(root, 'first')
    await refresh(dir, T1, { files: disk(publish).files })
    let atFirstRequest: string | undefined
    const watching = (async (input: string | URL | Request) => {
      atFirstRequest ??= await report(dir)
      return fetchImpl(input)
    }) as typeof fetch
    expect((await refresh(dir, LATER, { fetchImpl: watching })).outcome).toBe('saved')
    expect(atFirstRequest).toContain('interrupted before publishing')
    expect(atFirstRequest).toContain('There is no readable live snapshot')
    expect(atFirstRequest).not.toContain(SAVED)
  })

  it('3.4: an uninterrupted run reads as before and leaves only the two files', async () => {
    const dir = path.join(root, 'normal')
    const result = await refresh(dir, T1)
    expect(result.outcome).toBe('saved')
    expect(result.text.split('\n')[0]).toBe(SAVED)
    expect(await report(dir)).toBe(`${result.text}\n`)
    expect((await readdir(dir)).sort()).toEqual([REPORT_FILE, SNAPSHOT_FILE])
  })

  for (const failing of ['the write of its temporary file', 'the rename that puts it in place'] as const) {
    it(`3.5: the final report fails after publishing (${failing}): the run says the snapshot is live`, async () => {
      const dir = path.join(root, 'final')
      await refresh(dir, T1)
      let live = false
      const files: FileOps = {
        ...realFiles,
        writeFile: async (file, text) => {
          if (live && failing === 'the write of its temporary file' && path.basename(file).startsWith(REPORT_FILE)) throw new Error('disk full')
          await realFiles.writeFile(file, text)
        },
        rename: async (from, to) => {
          if (live && failing === 'the rename that puts it in place' && path.basename(to) === REPORT_FILE) throw new Error('disk full')
          await realFiles.rename(from, to)
          if (path.basename(to) === SNAPSHOT_FILE) live = true
        },
      }
      const result = await refresh(dir, T2, { force: true, files })
      expect(result.outcome).toBe('saved')
      expect(await liveTime(dir)).toBe(T2.toISOString())
      expect(result.text).toContain('The new snapshot is live, but the report file could not be updated')
      expect(result.text).toContain('disk full')
      expect(result.text).not.toContain('previous snapshot is kept')
      await expectTrueClaim(dir, failing)
      expect((await refresh(dir, LATER)).outcome).toBe('skipped')
      expect((await report(dir)).split('\n')[0]).toBe(SAVED)
      expect(namedTime(await report(dir))).toBe(T2.toISOString())
      expect((await readdir(dir)).sort()).toEqual([REPORT_FILE, SNAPSHOT_FILE])
    })
  }
})
