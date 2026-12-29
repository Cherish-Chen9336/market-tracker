/**
 * What an unfinished report says, and how a run that cannot settle one says to recover (invented data only).
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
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
const UNCONFIRMED = 'RESULT: snapshot accepted, publishing not yet confirmed.'
const T1 = new Date('2026-12-24T14:00:00Z')
const T2 = new Date('2026-12-24T15:30:00Z')
const LATER = new Date('2026-12-24T20:00:00Z')

const world = makeWorld(defaultSpec())
let requests = 0
const fetchImpl = (async (input: string | URL | Request) => {
  requests++
  const url = String(input)
  if (url === COMPANIES_URL) return new Response(world.listCsv)
  if (url === WEIGHTS_URL) return new Response(new Uint8Array(world.holdingsXlsx))
  if (url.startsWith('https://api.frankfurter.dev/v1/')) return new Response(JSON.stringify(world.fxJson))
  const m = /\/v8\/finance\/chart\/([^?]+)\?/.exec(url)
  const json = m ? world.charts.get(decodeURIComponent(m[1])) : undefined
  return json ? new Response(JSON.stringify(json)) : new Response('Not Found', { status: 404 })
}) as typeof fetch

const refresh = (dataDir: string, now: Date, options: { force?: boolean; files?: FileOps } = {}) =>
  runRefresh({
    client: new PoliteClient({ fetchImpl, sleep: async () => {}, retryWaitsMs: [1, 1] }),
    dataDir,
    now,
    force: options.force,
    files: options.files,
  })

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mt-wording-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const report = () => readFile(path.join(dir, REPORT_FILE), 'utf8')

/** A good save at T1, then a save at T2 whose final report write fails: the unfinished report stays. */
async function leaveUnfinishedReport(): Promise<void> {
  await refresh(dir, T1)
  let live = false
  const files: FileOps = {
    ...realFiles,
    writeFile: async (file, text) => {
      if (live && path.basename(file).startsWith(REPORT_FILE)) throw new Error('disk full')
      await realFiles.writeFile(file, text)
    },
    rename: async (from, to) => {
      await realFiles.rename(from, to)
      if (path.basename(to) === SNAPSHOT_FILE) live = true
    },
  }
  expect((await refresh(dir, T2, { force: true, files })).outcome).toBe('saved')
}

describe('an unfinished report', () => {
  it('left after publishing, claims neither "saved" nor "not yet published", and the next run settles it', async () => {
    await leaveUnfinishedReport()
    expect((await report()).split('\n')[0]).toBe(UNCONFIRMED)
    expect((await refresh(dir, LATER)).outcome).toBe('skipped')
    expect((await report()).split('\n')[0]).toBe(SAVED)
    expect(await report()).toContain(`Refresh time (UTC): ${T2.toISOString()}`)
  })

  const broken: [string, Partial<FileOps>][] = [
    [
      'the disk will not write',
      {
        writeFile: async () => {
          throw new Error('disk full')
        },
      },
    ],
    [
      'snapshot.json exists but cannot be read',
      {
        readFile: async (file) => {
          if (path.basename(file) === SNAPSHOT_FILE) throw Object.assign(new Error('permission denied'), { code: 'EACCES' })
          return realFiles.readFile(file)
        },
      },
    ],
  ]
  for (const [name, fault] of broken) {
    it(`that cannot be settled (${name}) stops the run before any download and says how to recover`, async () => {
      await leaveUnfinishedReport()
      const before = await report()
      requests = 0
      const result = await refresh(dir, LATER, { force: true, files: { ...realFiles, ...fault } })
      expect(result.outcome).toBe('stopped')
      expect(requests).toBe(0)
      expect(await report()).toBe(before)
      expect(result.text).toContain('Fix the file or disk problem')
      expect(result.text).toContain(`delete the unfinished report file ${REPORT_FILE} in the data folder`)
    })
  }
})
