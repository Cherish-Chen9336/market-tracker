/**
 * A polite web client: one request at a time, a pause between requests, a generic
 * client name, retries with waiting, and a stop after repeated refusals.
 * `fetch` and `sleep` can be replaced so tests never touch the network or wait.
 */

/** A generic client name with no personal details. */
export const USER_AGENT = 'market-tracker-personal/1.0'

export class RefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RefusedError'
  }
}

/** A request the server answered with "no such thing" (404): not retried, not a refusal. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotFoundError'
  }
}

/** Answers that say "you may not have this": the run stops at once, with no retry. */
export const DENIAL_STATUSES = [403, 451]
/** The longest wait we accept when a server says "try again after N seconds". */
export const MAX_RETRY_AFTER_MS = 120_000

/** "Retry-After" as milliseconds: whole seconds or an HTTP date; null when absent or unreadable. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) return null
  const text = value.trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  // Only the HTTP date forms: `Date.parse` alone also reads junk such as "in 2099" as a date.
  const zoned = /^[A-Za-z]+, \d\d[ -][A-Za-z]{3}[ -](\d\d){1,2} \d\d:\d\d:\d\d GMT$/.test(text)
  // The old "asctime" form names no zone but means GMT, so say so (or it is read as local time).
  const unzoned = /^[A-Za-z]{3} [A-Za-z]{3} [ \d]\d \d\d:\d\d:\d\d \d{4}$/.test(text)
  if (!zoned && !unzoned) return null
  const at = Date.parse(unzoned ? `${text} GMT` : text)
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : null
}

export interface ClientOptions {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Pause after every request, in milliseconds. */
  pauseMs?: number
  /** Waits before retry 1, 2, 3 ... (so its length is the number of retries). */
  retryWaitsMs?: number[]
  /** Stop the whole run after this many requests in a row that failed even after retries. */
  maxConsecutiveFailures?: number
  timeoutMs?: number
  log?: (line: string) => void
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class PoliteClient {
  private readonly fetchImpl: typeof fetch
  private readonly sleep: (ms: number) => Promise<void>
  private readonly pauseMs: number
  private readonly retryWaitsMs: number[]
  private readonly maxConsecutiveFailures: number
  private readonly timeoutMs: number
  private readonly log: (line: string) => void
  private consecutiveFailures = 0
  /** Requests made, retries included. */
  requests = 0
  /** Everything runs strictly one after another: each call waits for the one before. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(options: ClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.sleep = options.sleep ?? realSleep
    this.pauseMs = options.pauseMs ?? 800
    this.retryWaitsMs = options.retryWaitsMs ?? [5_000, 20_000, 60_000]
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.log = options.log ?? (() => {})
  }

  /** True once too many requests in a row have failed: no further request will be made. */
  get stopped(): boolean {
    return this.consecutiveFailures >= this.maxConsecutiveFailures
  }

  /** Download one address as bytes. Throws NotFoundError (404) or RefusedError (could not get it). */
  get(url: string): Promise<Buffer> {
    const run = this.queue.then(() => this.getNow(url))
    this.queue = run.catch(() => undefined)
    return run
  }

  async getText(url: string): Promise<string> {
    return (await this.get(url)).toString('utf8')
  }

  private async getNow(url: string): Promise<Buffer> {
    if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
      throw new RefusedError(`Stopped: ${this.consecutiveFailures} requests in a row failed, so no more requests are made.`)
    }
    let lastProblem = ''
    let retryAfterMs: number | null = null
    for (let attempt = 0; attempt <= this.retryWaitsMs.length; attempt++) {
      if (attempt > 0) {
        const wait = retryAfterMs === null ? this.retryWaitsMs[attempt - 1] : Math.min(retryAfterMs, MAX_RETRY_AFTER_MS)
        retryAfterMs = null
        this.log(`  retry ${attempt} in ${Math.round(wait / 1000)}s (${lastProblem})`)
        await this.sleep(wait)
      }
      this.requests++
      try {
        const response = await this.fetchImpl(url, {
          headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
          redirect: 'follow',
          signal: AbortSignal.timeout(this.timeoutMs),
        })
        if (response.ok) {
          const body = Buffer.from(await response.arrayBuffer())
          this.consecutiveFailures = 0
          await this.sleep(this.pauseMs)
          return body
        }
        if (response.status === 404) {
          this.consecutiveFailures = 0
          await this.sleep(this.pauseMs)
          throw new NotFoundError(`Not found (404): ${url}`)
        }
        if (DENIAL_STATUSES.includes(response.status)) {
          // An explicit "no": stop the whole run now. We do not retry and do not work around it.
          this.consecutiveFailures = this.maxConsecutiveFailures
          await this.sleep(this.pauseMs)
          throw new RefusedError(`Access denied (HTTP ${response.status}) for ${url}; stopping, no retries.`)
        }
        if (response.status === 429) retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), Date.now())
        lastProblem = `HTTP ${response.status}`
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof RefusedError) throw error
        lastProblem = error instanceof Error ? error.message : String(error)
      }
    }
    this.consecutiveFailures++
    // A wait asked for on the last attempt still holds: the next download must not start before it is over.
    await this.sleep(Math.max(this.pauseMs, Math.min(retryAfterMs ?? 0, MAX_RETRY_AFTER_MS)))
    throw new RefusedError(`Could not download ${url} after ${this.retryWaitsMs.length} retries (${lastProblem}).`)
  }
}
