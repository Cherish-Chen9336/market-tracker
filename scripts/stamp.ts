/**
 * The plain mark in the built page: which data the page was built from. It is read back by the
 * automatic run, which lets a page through only if the mark matches the snapshot it just saved.
 * Nothing on screen changes.
 */
import { createHash } from 'node:crypto'
import type { Snapshot } from './types.ts'

export const STAMP_NAME = 'market-tracker-data'

/** sha256 as hexadecimal text: two files with the same fingerprint are the same. */
export function fingerprint(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * `real <market day> <refresh time> <snapshot fingerprint>`, or `sample` when there is no snapshot.
 * The fingerprint is of the snapshot written as the refresh saves it (`JSON.stringify`), so for a
 * saved snapshot it is also the fingerprint of the file.
 */
export function dataStamp(snapshot: Snapshot | null): string {
  if (!snapshot) return 'sample'
  return `real ${snapshot.marketDay} ${snapshot.refreshedAt} ${fingerprint(JSON.stringify(snapshot))}`
}

/** The mark's text, or null if the page has no mark or more than one. */
export function readStamp(html: string): string | null {
  const marks = [...html.matchAll(new RegExp(`<meta\\s[^<>]*name="${STAMP_NAME}"[^<>]*>`, 'g'))]
  if (marks.length !== 1) return null
  return /\scontent="([^"]*)"/.exec(marks[0][0])?.[1] ?? null
}
