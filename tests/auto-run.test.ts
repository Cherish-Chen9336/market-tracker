/**
 * The automatic run's two safeguards, against the pretend internet and a pretend build
 * (invented data only; no network, no real build).
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { realAutoFiles, runAuto, type AutoFiles } from '../scripts/auto-run.ts'
import { PoliteClient } from '../scripts/lib/http.ts'
import { runRefresh } from '../scripts/refresh.ts'
import { COMPANIES_URL } from '../scripts/sources/companies.ts'
import { WEIGHTS_URL } from '../scripts/sources/weights.ts'
import { dataStamp } from '../scripts/stamp.ts'
import type { Snapshot } from '../scripts/types.ts'
import { defaultSpec, makeWorld, type Spec, type World } from './fixtures/world.ts'

const NO_WAIT = async () => {}
const NOW = '2026-12-24T14:00:00Z'
/** The first question starts ten days before the last completed day; the refresh starts ten years back. */
const firstQuestionStart = (lastComplete: string) => String(Date.parse(`${lastComplete}T00:00:00Z`) / 1000 - 10 * 86_400)
const isFirstQuestion = (url: string, lastComplete = '2026-12-23') =>
  url.includes('/chart/%5EGSPC?') && new URL(url).searchParams.get('period1') === firstQuestionStart(lastComplete)

type Hook = (url: string, count: number) => Response | undefined

/** A fake internet serving the invented world; `hook` can answer differently. */
function serve(world: World, hook?: Hook): { fetchImpl: typeof fetch; urls: string[] } {
  const urls: string[] = []
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input)
    urls.push(url)
    const other = hook?.(url, urls.length)
    if (other) return other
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
  return { fetchImpl, urls }
}

const spec = (change: Partial<Spec>) => ({ ...defaultSpec(), ...change })
/** The 23rd is a market holiday: the last trading day is the 22nd. */
const holidayWorld = () => makeWorld(spec({ marketDay: '2026-12-22', holidays: ['2026-12-23'], holdingsAsOf: '2026-12-21', fxLastDay: '2026-12-22' }))

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const page = (...marks: string[]) =>
  `<!doctype html><html><head>${marks.map((m) => `<meta name="market-tracker-data" content="${m}">`).join('')}</head><body>Zürich</body></html>`

const KEYS = ['shown-day', 'run-started-utc', 'result', 'reason', 'market-latest-day', 'requests', 'warnings', 'commit', 'snapshot-sha256', 'page-sha256']

let root: string
let dataDir: string
let distDir: string
let readyPage: string
let statusFile: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mt-auto-'))
  dataDir = path.join(root, 'data')
  distDir = path.join(root, 'dist')
  readyPage = path.join(distDir, 'auto', 'market-tracker.html')
  statusFile = path.join(distDir, 'auto', 'status.txt')
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const exists = (file: string) => readFile(file).then(() => true, () => false)
const readSaved = async () => readFile(path.join(dataDir, 'snapshot.json'), 'utf8')
const savedSnapshot = async () => JSON.parse(await readSaved()) as Snapshot

interface Setup {
  world?: World
  hook?: Hook
  now?: string
  /** What the pretend build writes, given the saved snapshot; null = it writes nothing. */
  build?: (saved: Snapshot) => string | null
  files?: AutoFiles
}

async function run(shownDay: string | undefined, setup: Setup = {}) {
  const internet = serve(setup.world ?? makeWorld(defaultSpec()), setup.hook)
  let builds = 0
  let clockReadings = 0
  let built: string | null = null
  const result = await runAuto({
    shownDay,
    client: new PoliteClient({ fetchImpl: internet.fetchImpl, sleep: NO_WAIT }),
    clock: () => (++clockReadings, new Date(setup.now ?? NOW)),
    dataDir,
    distDir,
    commit: 'invented-commit',
    files: setup.files,
    build: async () => {
      builds++
      const html = (setup.build ?? ((saved) => page(dataStamp(saved))))(await savedSnapshot())
      if (html === null) return
      // Like the real build, it empties the whole dist folder first.
      await rm(distDir, { recursive: true, force: true })
      await mkdir(distDir, { recursive: true })
      await writeFile(path.join(distDir, 'market-tracker.html'), html, 'utf8')
      built = html
    },
  })
  expect(clockReadings).toBe(1)
  const lines = result.text.split('\n')
  const status: Record<string, string> = {}
  if (result.outcome !== 'bad-input') {
    // Check 18: the status, in every case that has one.
    expect(lines[0]).toBe('market-tracker automatic run: status')
    expect(lines.slice(1).map((l) => l.slice(0, l.indexOf(': ')))).toEqual(KEYS)
    expect(lines.filter((l) => l.startsWith('shown-day: '))).toHaveLength(1)
    for (const l of lines.slice(1)) status[l.slice(0, l.indexOf(': '))] = l.slice(l.indexOf(': ') + 2)
    expect(await readFile(statusFile, 'utf8')).toBe(result.text + '\n')
    expect(status.requests).toBe(String(internet.urls.length))
    expect(status['run-started-utc']).toBe(new Date(setup.now ?? NOW).toISOString())
    expect(status.commit).toBe('invented-commit')
  }
  expect(result.exitCode).toBe(result.outcome === 'publish' || result.outcome === 'nothing-new' ? 0 : 1)
  if (result.outcome !== 'publish' && result.outcome !== 'bad-input') {
    expect(status['page-sha256']).toBe('none')
    expect(status['shown-day']).toBe(shownDay)
  }
  return { result, status, urls: internet.urls, builds, built: built as string | null }
}

/** One address was asked for, the first question, and no page came of it. */
async function expectOneQuestion(r: Awaited<ReturnType<typeof run>>, lastComplete = '2026-12-23') {
  expect(r.urls).toHaveLength(1)
  expect(isFirstQuestion(r.urls[0], lastComplete)).toBe(true)
  expect(r.builds).toBe(0)
  expect(await exists(readyPage)).toBe(false)
}

async function expectNoPage(r: Awaited<ReturnType<typeof run>>) {
  expect(r.result.outcome).toBe('stopped')
  expect(r.status.result).toBe('STOPPED')
  expect(await exists(readyPage)).toBe(false)
}

describe('safeguard 1: nothing new', () => {
  it('a new day: PUBLISH, with the checked page ready', async () => {
    const r = await run('2026-12-22')
    expect(r.result.outcome).toBe('publish')
    expect(r.status.result).toBe('PUBLISH')
    expect(r.status['shown-day']).toBe('2026-12-23')
    expect(r.status['market-latest-day']).toBe('2026-12-23')
    expect(await readFile(readyPage)).toEqual(Buffer.from(r.built as string, 'utf8'))
    expect(r.status['page-sha256']).toBe(sha(await readFile(readyPage)))
    expect(r.status['snapshot-sha256']).toBe(sha(await readSaved()))
    expect((await readdir(path.join(distDir, 'auto'))).sort()).toEqual(['market-tracker.html', 'status.txt'])
    expect(isFirstQuestion(r.urls[0])).toBe(true)
    expect(r.urls.filter((u) => isFirstQuestion(u))).toHaveLength(1)
    expect(r.urls).toHaveLength(1 + 1 + 1 + 1 + 2 + 55) // first question, list, weights, rates, two indexes, companies
    expect(r.builds).toBe(1)
  })

  it('already shown: NOTHING NEW after one question', async () => {
    const r = await run('2026-12-23')
    expect(r.result.outcome).toBe('nothing-new')
    expect(r.status.result).toBe('NOTHING NEW')
    expect(r.status['shown-day']).toBe('2026-12-23')
    await expectOneQuestion(r)
  })

  it('a holiday: NOTHING NEW', async () => {
    const r = await run('2026-12-22', { world: holidayWorld() })
    expect(r.result.outcome).toBe('nothing-new')
    await expectOneQuestion(r)
  })

  it('a weekend: NOTHING NEW', async () => {
    const world = makeWorld(spec({ marketDay: '2026-12-18', holdingsAsOf: '2026-12-17', fxLastDay: '2026-12-18' }))
    const r = await run('2026-12-18', { world, now: '2026-12-20T12:00:00Z' })
    expect(r.result.outcome).toBe('nothing-new')
    await expectOneQuestion(r, '2026-12-19')
  })

  it('a day not yet over is not the latest day', async () => {
    const world = () => makeWorld(spec({ indexExtraDays: ['2026-12-24'] }))
    const same = await run('2026-12-23', { world: world() })
    expect(same.result.outcome).toBe('nothing-new')
    expect(same.status['market-latest-day']).toBe('2026-12-23')
    const newer = await run('2026-12-22', { world: world() })
    expect(newer.result.outcome).toBe('publish')
    expect(newer.status['shown-day']).toBe('2026-12-23')
  })

  it('catching up after a missed day publishes the latest day there is', async () => {
    const r = await run('2026-12-21', { world: holidayWorld() })
    expect(r.result.outcome).toBe('publish')
    expect(r.status['shown-day']).toBe('2026-12-22')
    expect((await savedSnapshot()).marketDay).toBe('2026-12-22')
  })

  it('a shown day later than the market: STOPPED', async () => {
    const r = await run('2026-12-24')
    await expectNoPage(r)
    expect(r.status.reason).toContain('disagree')
    expect(r.status['shown-day']).toBe('2026-12-24')
    await expectOneQuestion(r)
  })

  it.each([undefined, '', 'unknown', 'yesterday', '2026-13-40', '2026-02-30', '2026-12-23 '])('bad input %j: an error, nothing asked or written', async (given) => {
    const r = await run(given)
    expect(r.result.outcome).toBe('bad-input')
    expect(r.result.exitCode).toBe(1)
    expect(r.result.text).toContain('--shown-day')
    expect(r.urls).toEqual([])
    expect(r.builds).toBe(0)
    expect(await readdir(root)).toEqual([])
  })

  it('the first question is refused: STOPPED after one request', async () => {
    const r = await run('2026-12-22', { hook: () => new Response('no', { status: 403 }) })
    await expectNoPage(r)
    expect(r.status.reason).toContain('Access denied')
    expect(r.status['market-latest-day']).toBe('unknown')
    await expectOneQuestion(r)
  })

  it('the first question fails every time: STOPPED after the usual four tries', async () => {
    const r = await run('2026-12-22', { hook: () => new Response('oops', { status: 500 }) })
    await expectNoPage(r)
    expect(r.status.reason).toContain('after 3 retries')
    expect(r.urls).toHaveLength(4)
    expect(r.urls.every((u) => isFirstQuestion(u))).toBe(true)
    expect(r.builds).toBe(0)
  })
})

describe('safeguard 2: the gate', () => {
  it('a gate fails (one of the 50 largest has no price): STOPPED, no build', async () => {
    const s = defaultSpec()
    s.companies[0].noPrices = true
    const r = await run('2026-12-22', { world: makeWorld(s) })
    await expectNoPage(r)
    expect(r.status.reason).toContain('did not save (rejected)')
    expect(r.status.reason).toMatch(/50 largest.*TAA|TAA.*50 largest/)
    expect(r.builds).toBe(0)
  })

  it('the weights site refuses: STOPPED, no build', async () => {
    const r = await run('2026-12-22', { hook: (url) => (url === WEIGHTS_URL ? new Response('no', { status: 403 }) : undefined) })
    await expectNoPage(r)
    expect(r.status.reason).toContain('did not save (stopped)')
    expect(r.status.reason).toContain('Access denied')
    expect(r.builds).toBe(0)
  })

  it.each([
    ['a normal world', () => makeWorld(defaultSpec()), '2026-12-23'],
    ['a holiday world, where the skip rule would not catch it', holidayWorld, '2026-12-22'],
  ])('a snapshot for the latest day is already held (%s): STOPPED, nothing downloaded again', async (_name, world, day) => {
    const first = await runRefresh({ client: new PoliteClient({ fetchImpl: serve(world()).fetchImpl, sleep: NO_WAIT }), dataDir, now: new Date(NOW) })
    expect(first.outcome).toBe('saved')
    const before = await readSaved()
    const r = await run('2026-12-21', { world: world() })
    await expectNoPage(r)
    expect(r.status.reason).toContain(`already holds a snapshot for ${day}`)
    await expectOneQuestion(r)
    expect(await readSaved()).toBe(before)
  })

  it('the refresh saves another day than the first question named: STOPPED, no build', async () => {
    const newer = makeWorld(defaultSpec()).charts.get('^GSPC')
    const r = await run('2026-12-21', { world: holidayWorld(), hook: (url) => (isFirstQuestion(url) ? new Response(JSON.stringify(newer)) : undefined) })
    await expectNoPage(r)
    expect(r.status.reason).toContain('saved market day 2026-12-22, but the first question named 2026-12-23')
    expect(r.builds).toBe(0)
  })

  it('the build fails: STOPPED, with the reason on one line', async () => {
    const r = await run('2026-12-22', {
      build: () => {
        throw new Error('type error\nin two lines')
      },
    })
    await expectNoPage(r)
    expect(r.status.reason).toBe('the build failed (type error in two lines)')
    expect(r.builds).toBe(1)
  })

  const real = (saved: Snapshot) => dataStamp(saved).split(' ')
  it.each<[string, (saved: Snapshot) => string, RegExp]>([
    ['a sample page', () => page('sample'), /does not match/],
    ['another snapshot fingerprint', (s) => page(dataStamp({ ...s, weightsAsOf: '2026-12-21' })), /does not match/],
    ['another day', (s) => page(['real', '2026-12-22', real(s)[2], real(s)[3]].join(' ')), /does not match/],
    ['another refresh time', (s) => page(['real', real(s)[1], '2026-12-23T14:00:00.000Z', real(s)[3]].join(' ')), /does not match/],
    ['no mark', () => page(), /exactly once/],
    ['the mark twice', (s) => page(dataStamp(s), dataStamp(s)), /exactly once/],
  ])('the built page has %s: STOPPED, no page file', async (_name, build, reason) => {
    const r = await run('2026-12-22', { build })
    await expectNoPage(r)
    expect(r.status.reason).toMatch(reason)
    expect(r.builds).toBe(1)
  })

  it('a build that writes nothing: an older page lying in dist does not go out', async () => {
    await mkdir(distDir, { recursive: true })
    await writeFile(path.join(distDir, 'market-tracker.html'), page('sample'), 'utf8')
    const r = await run('2026-12-22', { build: () => null })
    await expectNoPage(r)
  })

  const leftover = async () => {
    await mkdir(path.dirname(readyPage), { recursive: true })
    await writeFile(readyPage, "yesterday's page", 'utf8')
  }

  it.each([
    ['NOTHING NEW', '2026-12-23', 'nothing-new'],
    ['STOPPED', '2026-12-24', 'stopped'],
  ])('a page left from before is gone after a run ending %s', async (_name, shown, outcome) => {
    await leftover()
    const r = await run(shown)
    expect(r.result.outcome).toBe(outcome)
    expect(await exists(readyPage)).toBe(false)
  })

  it('the ready folder cannot be emptied: STOPPED, nothing asked for, the old page not left behind', async () => {
    await leftover()
    const r = await run('2026-12-22', {
      files: {
        ...realAutoFiles,
        emptyDir: async () => {
          throw new Error('folder is locked')
        },
      },
    })
    await expectNoPage(r)
    expect(r.status.reason).toContain('could not be emptied')
    expect(r.urls).toEqual([])
  })

  it('the final rename fails: no file under the final name', async () => {
    const written: string[] = []
    const r = await run('2026-12-22', {
      files: {
        ...realAutoFiles,
        writeFile: async (file, text) => {
          written.push(file)
          await realAutoFiles.writeFile(file, text)
        },
        rename: async (from, to) => {
          if (to === readyPage) throw new Error('disk gone')
          await realAutoFiles.rename(from, to)
        },
      },
    })
    await expectNoPage(r)
    // The final name is only ever reached by the rename: a killed run cannot leave half a page there.
    expect(written).not.toContain(readyPage)
    expect(r.status.reason).toContain('disk gone')
    expect(await readdir(path.dirname(readyPage))).toEqual(['status.txt'])
  })
})

describe('the ready page and the status file', () => {
  it('the build output changed after the check does not reach the ready file', async () => {
    const built = () => path.join(distDir, 'market-tracker.html')
    const r = await run('2026-12-22', {
      files: {
        ...realAutoFiles,
        readBytes: async (file) => {
          const bytes = await realAutoFiles.readBytes(file)
          // A second build replaces the output just after it was read for checking.
          if (file === built()) await writeFile(file, page('sample'), 'utf8')
          return bytes
        },
      },
    })
    expect(r.result.outcome).toBe('publish')
    expect(await readFile(readyPage, 'utf8')).toBe(r.built)
    expect(r.status['page-sha256']).toBe(sha(await readFile(readyPage)))
  })

  /** File operations that note each status written and whether the page was there by then. */
  const watched = (change: Partial<AutoFiles> = {}, failFirstStatus = false) => {
    const statuses: { result: string; pageThere: boolean }[] = []
    const files: AutoFiles = {
      ...realAutoFiles,
      writeFile: async (file, text) => {
        const isStatus = file === statusFile
        if (isStatus) statuses.push({ result: /^result: (.*)$/m.exec(text)?.[1] ?? '', pageThere: await exists(readyPage) })
        await realAutoFiles.writeFile(file, text)
        // The text reaches the disk, then the write reports a fault.
        if (isStatus && failFirstStatus && statuses.length === 1) throw new Error('status disk full')
      },
      ...change,
    }
    return { files, statuses }
  }

  it('the status is written before the page appears', async () => {
    const { files, statuses } = watched()
    const r = await run('2026-12-22', { files })
    expect(r.result.outcome).toBe('publish')
    expect(statuses).toEqual([{ result: 'PUBLISH', pageThere: false }])
    expect(await exists(readyPage)).toBe(true)
  })

  it('a failed status write: STOPPED, no page, the status rewritten', async () => {
    const { files, statuses } = watched({}, true)
    const r = await run('2026-12-22', { files })
    await expectNoPage(r)
    expect(statuses.map((s) => s.result)).toEqual(['PUBLISH', 'STOPPED'])
    expect(statuses.some((s) => s.pageThere)).toBe(false)
    expect(r.status.reason).toContain('status disk full')
    expect(await readdir(path.dirname(readyPage))).toEqual(['status.txt'])
  })

  it('a failed rename: no page, and the PUBLISH status is rewritten as STOPPED', async () => {
    const { files, statuses } = watched({
      rename: async (from, to) => {
        if (to === readyPage) throw new Error('disk gone')
        await realAutoFiles.rename(from, to)
      },
    })
    const r = await run('2026-12-22', { files })
    await expectNoPage(r)
    expect(statuses.map((s) => s.result)).toEqual(['PUBLISH', 'STOPPED'])
    expect(r.status.reason).toContain('disk gone')
    expect(await readdir(path.dirname(readyPage))).toEqual(['status.txt'])
  })

  it('the reason shows the project folder as "."', async () => {
    const r = await run('2026-12-22', {
      build: () => {
        throw new Error(`cannot open ${root}/index.html from ${root}`)
      },
    })
    await expectNoPage(r)
    expect(r.status.reason).toBe('the build failed (cannot open ./index.html from .)')
    expect(r.result.text).not.toContain(root)
  })
})

describe('the warnings line', () => {
  /** The smallest company's price answer arrives wrongly shaped (the others are fine). */
  const damagedSmallest: Hook = (url) => (url.includes('/chart/TCC?') ? new Response('{}') : undefined)

  it('a clean PUBLISH: warnings: 0', async () => {
    const r = await run('2026-12-22')
    expect(r.result.outcome).toBe('publish')
    expect(r.status.warnings).toBe('0')
  })

  it('a PUBLISH with one damaged price answer: warnings: 1, naming the company', async () => {
    const r = await run('2026-12-22', { hook: damagedSmallest })
    expect(r.result.outcome).toBe('publish')
    expect(r.status.warnings).toMatch(/^1; TCC: damaged price answer: .*shown as "no data"\.$/)
  })

  it('NOTHING NEW and a STOPPED run that never refreshed: warnings: 0', async () => {
    expect((await run('2026-12-23')).status.warnings).toBe('0')
    expect((await run('2026-12-24')).status.warnings).toBe('0')
  })

  it('a run STOPPED after the refresh keeps its warnings', async () => {
    const r = await run('2026-12-22', {
      hook: damagedSmallest,
      build: () => {
        throw new Error('type error')
      },
    })
    await expectNoPage(r)
    expect(r.status.warnings).toMatch(/^1; TCC: damaged price answer/)
  })

  it('a refresh stopped by three damaged answers still names them', async () => {
    const r = await run('2026-12-22', { hook: (url) => (/\/chart\/T(CA|CB|CC)\?/.test(url) ? new Response('{}') : undefined) })
    await expectNoPage(r)
    expect(r.status.warnings).toMatch(/^3; TCA: damaged .*Nothing was saved\. TCB: damaged .*TCC: damaged /)
  })

  it('a warning with a line break in it stays on one line, without the project folder', async () => {
    // The refresh's own warning after saving: the report file cannot be updated, with a two-line reason.
    let reportWrites = 0
    const r = await run('2026-12-22', {
      hook: damagedSmallest,
      files: {
        ...realAutoFiles,
        writeFile: async (file, text) => {
          if (file.includes('last-refresh-report.txt') && ++reportWrites === 2) throw new Error(`cannot write ${file}\nshown-day: 2000-01-01`)
          await realAutoFiles.writeFile(file, text)
        },
      },
    })
    expect(r.result.outcome).toBe('publish')
    expect(r.result.text.split('\n')).toHaveLength(11)
    expect(r.status.warnings).toMatch(/^2; TCC: damaged .*\. The new snapshot is live, .*shown-day: 2000-01-01/)
    expect(r.result.text).not.toContain(root)
  })
})
