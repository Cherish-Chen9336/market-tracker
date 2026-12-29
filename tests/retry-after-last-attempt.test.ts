// A "Retry-After" on the last attempt of one download delays the next download.
// Everything runs on a pretend clock: `sleep` adds to a counter and never waits.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type ClientOptions, parseRetryAfter, PoliteClient, RefusedError } from '../scripts/lib/http.ts'

const A = 'https://example.invalid/a'
const B = 'https://example.invalid/b'
const PAUSE = 800

type Answer = () => Response
const ok: Answer = () => new Response('ok')
const status =
  (code: number): Answer =>
  () =>
    new Response('no', { status: code })
const busy =
  (after?: string): Answer =>
  () =>
    new Response('busy', { status: 429, headers: after === undefined ? {} : { 'Retry-After': after } })

/** A pretend server giving `answers` in turn (then success), noting the pretend time of every request. */
function setup(answers: Answer[], options: ClientOptions = {}) {
  let clock = 0
  const seen: { url: string; at: number }[] = []
  const fetchImpl = (async (input: string | URL | Request) => {
    seen.push({ url: String(input), at: clock })
    return (answers[seen.length - 1] ?? ok)()
  }) as typeof fetch
  const client = new PoliteClient({ fetchImpl, sleep: async (ms) => void (clock += ms), ...options })
  /** Time from the last attempt of A to the first attempt of B. */
  const gap = () => seen.find((r) => r.url === B)!.at - seen.findLast((r) => r.url === A)!.at
  return { client, seen, gap }
}

const threeThen = (last: Answer): Answer[] => [busy(), busy(), busy(), last]

/** Download A (which may fail), then B, and return the gap between them. */
async function gapAfter(answers: Answer[], options: ClientOptions = {}): Promise<number> {
  const { client, gap } = setup(answers, options)
  await client.get(A).catch(() => undefined)
  await client.get(B)
  return gap()
}

function expectBetween(value: number, least: number, most: number) {
  expect(value).toBeGreaterThanOrEqual(least)
  expect(value).toBeLessThanOrEqual(most)
}

afterEach(() => vi.restoreAllMocks())

describe('Retry-After on the last attempt', () => {
  it('2.1 delays the next download by the wait', async () => {
    expectBetween(await gapAfter(threeThen(busy('30'))), 30_000, 30_000 + PAUSE)
  })

  it('2.1 also delays a download that was already queued', async () => {
    const { client, gap } = setup(threeThen(busy('30')))
    await Promise.allSettled([client.get(A), client.get(B)])
    expectBetween(gap(), 30_000, 30_000 + PAUSE)
  })

  it('2.2 caps the wait at 120 seconds', async () => {
    expectBetween(await gapAfter(threeThen(busy('999'))), 120_000, 120_000 + PAUSE)
  })

  const now = Date.UTC(2031, 4, 14, 9, 30, 0)
  const later = new Date(now + 45_000)
  const weekday = later.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  const [day, date, month, year, time] = later.toUTCString().replace(',', '').split(' ')
  it.each([
    ['usual form', later.toUTCString()],
    ['old long form', `${weekday}, ${date}-${month}-${year.slice(2)} ${time} GMT`],
    ['old short form (no zone, meaning GMT)', `${day} ${month} ${String(Number(date)).padStart(2, ' ')} ${time} ${year}`],
  ])('2.3 reads the date form: %s', async (_name, line) => {
    vi.spyOn(Date, 'now').mockReturnValue(now)
    expectBetween(await gapAfter(threeThen(() => busy(line)())), 45_000, 45_000 + PAUSE)
  })

  it.each([undefined, 'soon', '', 'in 2099', 'Error 2099', '2099.5', '-5'])(
    '2.4 no readable line (%s) leaves the ordinary pause',
    async (line) => {
      expect(await gapAfter(threeThen(busy(line)))).toBe(PAUSE)
    },
  )

  it('2.4 a date-like line that is not an HTTP date is unreadable', () => {
    for (const line of ['in 2099', 'Error 2099', '2099.5', '-5', 'soon']) expect(parseRetryAfter(line, 0)).toBeNull()
  })

  it('2.5 applies with no retries', async () => {
    expectBetween(await gapAfter([busy('30')], { retryWaitsMs: [] }), 30_000, 30_000 + PAUSE)
  })

  it('2.5 applies with one retry', async () => {
    expectBetween(await gapAfter([busy(), busy('7')], { retryWaitsMs: [5_000] }), 7_000, 7_000 + PAUSE)
  })

  it('2.6 gives no extra attempt and counts one failure', async () => {
    const round = threeThen(busy('30'))
    const { client, seen } = setup([...round, ...round, ...round])
    for (const failed of [1, 2, 3]) {
      expect(client.stopped).toBe(false)
      await expect(client.get(A)).rejects.toThrow(/Could not download/)
      expect(seen).toHaveLength(4 * failed)
    }
    expect(client.stopped).toBe(true)
  })

  it('2.7 makes no request once stopped', async () => {
    const { client, seen } = setup(threeThen(busy('30')), { maxConsecutiveFailures: 1 })
    await expect(client.get(A)).rejects.toThrow(RefusedError)
    await expect(client.get(B)).rejects.toThrow(/Stopped/)
    expect(seen.map((r) => r.url)).toEqual([A, A, A, A])
  })

  it('2.8 (a) only the last answer counts', async () => {
    expect(await gapAfter([busy(), busy(), busy('30'), status(500)])).toBe(PAUSE)
  })

  it('2.8 (b) a success carries nothing over', async () => {
    expect(await gapAfter([busy('30'), ok])).toBe(PAUSE)
  })
})
