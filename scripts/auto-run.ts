/**
 * The automatic run (`npm run auto`): the two safeguards for a run nobody is watching.
 * 1. Nothing new, no full download and no page: one small question to the price feed comes first.
 * 2. A page file exists only if this run's data passed every check, up to the mark in the built page.
 * Everything from outside (web client, clock, folders, file operations, build) is passed in.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { formatReport, lastCompleteDay } from './assemble.ts'
import type { PoliteClient } from './lib/http.ts'
import { addDays } from './periods.ts'
import { runRefresh, type RefreshResult } from './refresh.ts'
import { readSnapshotStrictly, realFiles, SNAPSHOT_FILE, type FileOps } from './snapshot-io.ts'
import { fetchPrices, INDEX_PRICE_SYMBOL } from './sources/prices.ts'
import { dataStamp, fingerprint, readStamp } from './stamp.ts'

/** The page the build writes, and the name of the checked copy in the ready folder. */
export const PAGE_FILE = 'market-tracker.html'
export const READY_DIR = 'auto'
export const STATUS_FILE = 'status.txt'
/** How far back the first question looks, in calendar days. */
export const FIRST_QUESTION_DAYS = 10

export interface AutoFiles extends FileOps {
  readBytes: (file: string) => Promise<Buffer>
  writeBytes: (file: string, bytes: Buffer) => Promise<void>
  /** Leave the folder there and empty. */
  emptyDir: (dir: string) => Promise<void>
}

export const realAutoFiles: AutoFiles = {
  ...realFiles,
  readBytes: (file) => readFile(file),
  writeBytes: (file, bytes) => writeFile(file, bytes),
  emptyDir: async (dir) => {
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
  },
}

export interface AutoOptions {
  /** The market day the page already shows, exactly as given on the command line. */
  shownDay: string | undefined
  client: PoliteClient
  clock: () => Date
  dataDir: string
  distDir: string
  /** Builds `distDir/market-tracker.html` from the data folder; throws if it cannot. */
  build: () => Promise<void>
  commit: string
  files?: AutoFiles
  log?: (line: string) => void
}

export interface AutoResult {
  outcome: 'publish' | 'nothing-new' | 'stopped' | 'bad-input'
  text: string
  exitCode: 0 | 1
}

type Verdict = 'PUBLISH' | 'NOTHING NEW' | 'STOPPED'

function isCalendarDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const moment = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(moment.getTime()) && moment.toISOString().slice(0, 10) === text
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

function whyNotSaved(result: RefreshResult): string {
  const failures = result.report?.failures ?? []
  return `the refresh did not save (${result.outcome}): ${failures.length > 0 ? failures.join('; ') : result.text.split('\n')[0]}`
}

/**
 * Every warning of a refresh: the report's own, and those only its text carries
 * (damaged answers when the refresh stopped; a report file that could not be updated).
 */
function warningsOf({ report, text }: RefreshResult): string[] {
  if (!report) return text.split('\n').flatMap((line) => (line.startsWith('WARNING: ') ? [line.slice('WARNING: '.length)] : []))
  // Cut at each new warning, not at each line: a reason inside one may have a line break.
  const added = text.slice(formatReport(report).length).split(/^WARNING: /m).slice(1)
  return [...report.warnings, ...added]
}

export async function runAuto(options: AutoOptions): Promise<AutoResult> {
  const { client, dataDir, distDir, shownDay } = options
  const files = options.files ?? realAutoFiles
  const log = options.log ?? (() => {})
  const now = options.clock() // the one clock reading of this run

  if (shownDay === undefined || !isCalendarDay(shownDay)) {
    const given = shownDay === undefined ? 'it is missing' : `"${oneLine(shownDay)}" is not a calendar date`
    const text = `The market day the page shows must be given as --shown-day=YYYY-MM-DD, but ${given}. Nothing was downloaded or written.`
    return { outcome: 'bad-input', text, exitCode: 1 }
  }

  const readyDir = path.join(distDir, READY_DIR)
  const readyPage = path.join(readyDir, PAGE_FILE)
  // The checked page waits here until the status is written.
  const waitingPage = `${readyPage}.tmp-${process.pid}`
  let latest: string | null = null
  let snapshotSha: string | null = null
  let pageSha: string | null = null
  let warnings: string[] = []

  const decide = async (): Promise<[Verdict, string]> => {
    try {
      await files.emptyDir(readyDir)
    } catch (error) {
      return ['STOPPED', `the ready folder could not be emptied (${message(error)})`]
    }

    // Safeguard 1: one small download says whether there is anything new.
    const complete = lastCompleteDay(now)
    const recent = await fetchPrices(client, INDEX_PRICE_SYMBOL, addDays(complete, -FIRST_QUESTION_DAYS), now)
    latest = recent.rows.filter((r) => r.date <= complete).at(-1)?.date ?? null
    if (latest === null) return ['STOPPED', 'the price feed gave no completed trading day in its last days']
    if (latest === shownDay) return ['NOTHING NEW', `the page already shows the latest completed trading day, ${latest}`]
    if (latest < shownDay) return ['STOPPED', `the page shows ${shownDay}, later than the feed's latest completed day ${latest}: they disagree`]

    const held = await readSnapshotStrictly(files, dataDir)
    if (held && held.marketDay >= latest) {
      return ['STOPPED', `the data folder already holds a snapshot for ${held.marketDay}; nothing is downloaded again`]
    }

    const refresh = await runRefresh({ client, dataDir, now, files, log })
    warnings = warningsOf(refresh)
    if (refresh.outcome !== 'saved') return ['STOPPED', whyNotSaved(refresh)]

    // Safeguard 2: the saved snapshot is this run's, and the built page was built from exactly it.
    const saved = await readSnapshotStrictly(files, dataDir)
    if (!saved) return ['STOPPED', 'the saved snapshot cannot be read']
    if (saved.marketDay !== latest) return ['STOPPED', `the refresh saved market day ${saved.marketDay}, but the first question named ${latest}`]
    if (saved.refreshedAt !== now.toISOString()) return ['STOPPED', `the saved snapshot was refreshed at ${saved.refreshedAt}, not by this run`]
    snapshotSha = fingerprint(await files.readBytes(path.join(dataDir, SNAPSHOT_FILE)))
    const expected = dataStamp(saved)
    // The mark's fingerprint and the file's must be one and the same.
    if (!expected.endsWith(` ${snapshotSha}`)) return ['STOPPED', 'the snapshot file is not written the way the refresh saves it']

    try {
      await options.build()
    } catch (error) {
      return ['STOPPED', `the build failed (${message(error)})`]
    }
    const page = await files.readBytes(path.join(distDir, PAGE_FILE))
    const mark = readStamp(page.toString('utf8'))
    if (mark === null) return ['STOPPED', 'the built page does not carry its data mark exactly once']
    if (mark !== expected) return ['STOPPED', `the built page's data mark does not match this run's data (it says "${mark}")`]
    // The build empties the whole dist folder, the ready folder included.
    await files.mkdir(readyDir)
    // The bytes just checked, not the build's file: a second build could replace that one.
    await files.writeBytes(waitingPage, page)
    pageSha = fingerprint(page)
    return ['PUBLISH', `this run's data for ${latest} passed every check`]
  }

  let verdict: Verdict
  let reason: string
  try {
    ;[verdict, reason] = await decide()
  } catch (error) {
    ;[verdict, reason] = ['STOPPED', message(error)]
  }

  const projectDir = path.dirname(path.resolve(distDir))
  // For the status: one line, with the project folder shown as ".".
  const shown = (text: string) => oneLine(text.replaceAll(projectDir, '.'))
  const statusText = () =>
    [
      'market-tracker automatic run: status',
      `shown-day: ${verdict === 'PUBLISH' ? latest : shownDay}`,
      `run-started-utc: ${now.toISOString()}`,
      `result: ${verdict}`,
      `reason: ${shown(reason)}`,
      `market-latest-day: ${latest ?? 'unknown'}`,
      `requests: ${client.requests}`,
      `warnings: ${warnings.length > 0 ? `${warnings.length}; ${shown(warnings.join(' '))}` : '0'}`,
      `commit: ${options.commit}`,
      `snapshot-sha256: ${snapshotSha ?? 'none'}`,
      `page-sha256: ${pageSha ?? 'none'}`,
    ].join('\n')

  const writeStatus = async () => {
    await files.mkdir(readyDir)
    await files.writeFile(path.join(readyDir, STATUS_FILE), statusText() + '\n')
  }
  const removePages = async () => {
    await files.rm(waitingPage).catch(() => undefined)
    await files.rm(readyPage).catch(() => undefined)
  }
  const stop = (why: string) => {
    ;[verdict, reason, pageSha] = ['STOPPED', `${why}; before that: ${reason}`, null]
  }

  // A STOPPED run leaves no page, even one that could not be cleared away with the folder.
  if (verdict === 'STOPPED') await removePages()
  let failedLate = false
  try {
    await writeStatus()
  } catch (error) {
    failedLate = true
    stop(`the status file could not be written (${message(error)})`)
  }
  // The page appearing is the last step, after a complete status. A rename is one step: never half a file.
  if (verdict === 'PUBLISH') {
    try {
      await files.rename(waitingPage, readyPage)
    } catch (error) {
      failedLate = true
      stop(`the page could not be put in place (${message(error)})`)
    }
  }
  if (failedLate) {
    await removePages()
    // If STOPPED cannot be written either, no status is better than one still saying PUBLISH.
    await writeStatus().catch(() => files.rm(path.join(readyDir, STATUS_FILE)).catch(() => undefined))
  }

  const outcome = verdict === 'PUBLISH' ? 'publish' : verdict === 'NOTHING NEW' ? 'nothing-new' : 'stopped'
  return { outcome, text: statusText(), exitCode: verdict === 'STOPPED' ? 1 : 0 }
}
