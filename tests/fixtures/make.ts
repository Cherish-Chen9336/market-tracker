// Small invented data for tests. Nothing here comes from a real market.
import { alignMarket, type Day, type IndexRow, type RateRow } from '../../src/calc/index.ts'

/** Weekday dates from `from` to `to` (inclusive), skipping `holidays`. */
export function weekdays(from: string, to: string, holidays: string[] = []): string[] {
  const out: string[] = []
  const end = Date.parse(`${to}T00:00:00Z`)
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    const d = new Date(t)
    const dow = d.getUTCDay()
    const iso = d.toISOString().slice(0, 10)
    if (dow !== 0 && dow !== 6 && !holidays.includes(iso)) out.push(iso)
  }
  return out
}

/** Days with explicit levels (price-only level equal) and one flat rate. */
export function fromLevels(dates: string[], levels: number[], rate = 7): Day[] {
  const index: IndexRow[] = dates.map((date, i) => ({ date, level: levels[i], priceLevel: levels[i] }))
  return alignMarket(index, [{ date: dates[0], rate }])
}

/** Consecutive weekdays starting on 2022-01-03 with the given closes. */
export function consecutive(levels: number[], rate = 7): Day[] {
  return fromLevels(weekdays('2022-01-03', '2022-12-30').slice(0, levels.length), levels, rate)
}

/** Weekday data where the level steps up on given dates (step function). */
export function stepped(from: string, to: string, steps: Record<string, number>, base: number, holidays: string[] = [], rate = 7): Day[] {
  const dates = weekdays(from, to, holidays)
  let level = base
  const levels = dates.map((d) => {
    if (steps[d] !== undefined) level = steps[d]
    return level
  })
  return fromLevels(dates, levels, rate)
}

export const rates = (rows: [string, number][]): RateRow[] => rows.map(([date, rate]) => ({ date, rate }))
