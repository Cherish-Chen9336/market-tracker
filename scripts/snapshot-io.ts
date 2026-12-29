import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Snapshot } from './types.ts'

export const SNAPSHOT_FILE = 'snapshot.json'
export const REPORT_FILE = 'last-refresh-report.txt'

/** The few file operations the refresh uses; tests replace them to simulate an interruption. */
export interface FileOps {
  mkdir: (dir: string) => Promise<void>
  writeFile: (file: string, text: string) => Promise<void>
  rename: (from: string, to: string) => Promise<void>
  rm: (file: string) => Promise<void>
  readFile: (file: string) => Promise<string>
  list: (dir: string) => Promise<string[]>
}

export const realFiles: FileOps = {
  mkdir: async (dir) => void (await mkdir(dir, { recursive: true })),
  writeFile: (file, text) => writeFile(file, text, 'utf8'),
  rename,
  rm: (file) => rm(file, { force: true }),
  readFile: (file) => readFile(file, 'utf8'),
  list: (dir) => readdir(dir),
}

/**
 * Write a file so it is either the complete old file or the complete new file, never half:
 * write to a temporary name in the same folder, then rename over the real name (a rename is one step).
 * If anything fails, the temporary file is removed and the old file is untouched.
 */
export async function writeAtomically(files: FileOps, file: string, text: string): Promise<void> {
  const temporary = `${file}.tmp-${process.pid}`
  try {
    await files.writeFile(temporary, text)
    await files.rename(temporary, file)
  } catch (error) {
    await files.rm(temporary).catch(() => undefined)
    throw error
  }
}

/** Remove leftovers of an earlier refresh that was killed halfway. */
export async function removeLeftovers(files: FileOps, dir: string): Promise<string[]> {
  const names = (await files.list(dir).catch(() => [])).filter((n) => /\.tmp-\d+$/.test(n))
  for (const n of names) await files.rm(path.join(dir, n))
  return names
}

export async function readSnapshot(files: FileOps, dir: string): Promise<Snapshot | null> {
  try {
    const parsed = JSON.parse(await files.readFile(path.join(dir, SNAPSHOT_FILE))) as Snapshot
    return parsed && parsed.version === 1 ? parsed : null
  } catch {
    return null
  }
}

/** Like readSnapshot, but a file that is there and cannot be read is an error, not "no snapshot". */
export async function readSnapshotStrictly(files: FileOps, dir: string): Promise<Snapshot | null> {
  try {
    await files.readFile(path.join(dir, SNAPSHOT_FILE))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code && code !== 'ENOENT') throw error
  }
  return readSnapshot(files, dir)
}

/** The last saved report, or null if none can be read. */
export async function readReport(files: FileOps, dir: string): Promise<string | null> {
  return files.readFile(path.join(dir, REPORT_FILE)).catch(() => null)
}

export async function saveSnapshot(files: FileOps, dir: string, snapshot: Snapshot): Promise<void> {
  const staged = await stageSnapshot(files, dir, snapshot)
  await staged.commit()
}

export interface StagedSnapshot {
  /** Publish: one rename over the real name. This is the last step of a run. */
  commit: () => Promise<void>
  /** Throw the staged copy away; the published snapshot is untouched. */
  discard: () => Promise<void>
}

/** Write the new snapshot next to the real one, without publishing it. */
export async function stageSnapshot(files: FileOps, dir: string, snapshot: Snapshot): Promise<StagedSnapshot> {
  await files.mkdir(dir)
  const text = JSON.stringify(snapshot)
  JSON.parse(text) // never write something that cannot be read back
  const file = path.join(dir, SNAPSHOT_FILE)
  const temporary = `${file}.tmp-${process.pid}`
  const discard = async () => void (await files.rm(temporary).catch(() => undefined))
  try {
    await files.writeFile(temporary, text)
  } catch (error) {
    await discard()
    throw error
  }
  return {
    commit: async () => {
      try {
        await files.rename(temporary, file)
      } catch (error) {
        await discard()
        throw error
      }
    },
    discard,
  }
}

export async function saveReport(files: FileOps, dir: string, text: string): Promise<void> {
  await files.mkdir(dir)
  await writeAtomically(files, path.join(dir, REPORT_FILE), text + '\n')
}
