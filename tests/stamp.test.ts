import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dataStamp, readStamp } from '../scripts/stamp.ts'
import type { Snapshot } from '../scripts/types.ts'

// A path from the project folder, as vite.config.ts reads it (tests run there).
const sample = JSON.parse(readFileSync('tests/fixtures/sample-heatmap.json', 'utf8')) as Snapshot
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const page = (...marks: string[]) =>
  `<!doctype html><html><head>${marks.map((m) => `<meta name="market-tracker-data" content="${m}">`).join('')}</head><body></body></html>`

describe('the data mark', () => {
  it('a snapshot gives its market day, refresh time and fingerprint', () => {
    expect(dataStamp(sample)).toBe(`real 2001-01-04 2001-01-05T09:00:00.000Z ${sha(JSON.stringify(sample))}`)
  })
  it('changing one number changes the fingerprint', () => {
    const changed = structuredClone(sample)
    changed.companies[0].price = (changed.companies[0].price as number) + 0.01
    const last = (stamp: string) => stamp.split(' ')[3]
    expect(last(dataStamp(changed))).toMatch(/^[0-9a-f]{64}$/)
    expect(last(dataStamp(changed))).not.toBe(last(dataStamp(sample)))
  })
  it('no snapshot gives "sample"', () => {
    expect(dataStamp(null)).toBe('sample')
  })
  it('readStamp returns the same values', () => {
    expect(readStamp(page(dataStamp(sample)))).toBe(dataStamp(sample))
    expect(readStamp(page('sample'))).toBe('sample')
  })
  it('no mark, or two marks, is read as "no mark"', () => {
    expect(readStamp(page())).toBeNull()
    expect(readStamp(page(dataStamp(sample), dataStamp(sample)))).toBeNull()
    expect(readStamp(page('sample', dataStamp(sample)))).toBeNull()
  })
})
