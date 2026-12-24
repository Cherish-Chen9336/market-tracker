import { describe, expect, it } from 'vitest'
import { historyStart, periodStartDay, periodTargetDate, previousBusinessDay } from '../scripts/periods.ts'
import { weekdays } from './fixtures/make.ts'

describe('period start dates', () => {
  it('reaches back 1 week, 1/3/6 months, 1/5/10 years on the calendar', () => {
    const end = '2026-12-23'
    expect(periodTargetDate(end, '1D')).toBeNull()
    expect(periodTargetDate(end, '1W')).toBe('2026-12-16')
    expect(periodTargetDate(end, '1M')).toBe('2026-11-23')
    expect(periodTargetDate(end, '3M')).toBe('2026-09-23')
    expect(periodTargetDate(end, '6M')).toBe('2026-06-23')
    expect(periodTargetDate(end, '1Y')).toBe('2025-12-23')
    expect(periodTargetDate(end, '5Y')).toBe('2021-12-23')
    expect(periodTargetDate(end, '10Y')).toBe('2016-12-23')
  })
  it('a day that does not exist that far back becomes the last day of that month', () => {
    expect(periodTargetDate('2026-08-31', '6M')).toBe('2026-02-28')
    expect(periodTargetDate('2026-05-31', '1M')).toBe('2026-04-30')
    expect(periodTargetDate('2026-03-31', '1M')).toBe('2026-02-28')
  })
  it('handles the leap day, both as the end day and as the target', () => {
    expect(periodTargetDate('2028-02-29', '1Y')).toBe('2027-02-28')
    expect(periodTargetDate('2024-02-29', '10Y')).toBe('2014-02-28')
    expect(periodTargetDate('2028-03-31', '1M')).toBe('2028-02-29')
    expect(periodTargetDate('2024-03-29', '1M')).toBe('2024-02-29')
    expect(periodTargetDate('2025-03-01', '1Y')).toBe('2024-03-01')
    expect(periodTargetDate('2024-03-07', '1W')).toBe('2024-02-29')
    expect(periodTargetDate('2024-03-06', '1W')).toBe('2024-02-28')
    expect(periodTargetDate('2024-03-01', '1W')).toBe('2024-02-23')
  })
  it('uses the trading day on or just before the target; the leap day can be the start day', () => {
    const days = weekdays('2023-01-02', '2024-04-30')
    expect(periodStartDay('2024-03-29', '1M', days)).toBe('2024-02-29') // a Thursday
    expect(periodStartDay('2024-03-01', '1D', days)).toBe('2024-02-29')
    expect(periodStartDay('2024-03-28', '1M', days)).toBe('2024-02-28')
  })
  it('a target on a weekend or holiday falls back to the trading day before it', () => {
    const days = weekdays('2023-01-02', '2024-04-30', ['2024-02-23'])
    // 1W back from 2024-03-01 is the 23rd (a market holiday here), so the 22nd.
    expect(periodStartDay('2024-03-01', '1W', days)).toBe('2024-02-22')
    expect(periodStartDay('2026-01-05', '1W', weekdays('2025-01-01', '2026-01-05'))).toBe('2025-12-29')
    expect(periodStartDay('2026-01-02', '1W', weekdays('2025-01-01', '2026-01-02'))).toBe('2025-12-26')
  })
  it('1D is the trading day before the market day, across a weekend', () => {
    const days = weekdays('2026-12-01', '2026-12-28')
    expect(periodStartDay('2026-12-28', '1D', days)).toBe('2026-12-25')
    expect(periodStartDay('2026-12-21', '1D', days)).toBe('2026-12-18')
  })
  it('gives nothing when the data does not reach back that far', () => {
    expect(periodStartDay('2026-12-23', '1Y', weekdays('2026-06-01', '2026-12-23'))).toBeNull()
    expect(periodStartDay('2026-12-23', '1D', ['2026-12-23'])).toBeNull()
  })
  it('downloads start 10 years and 14 days back', () => {
    expect(historyStart('2026-12-23')).toBe('2016-12-09')
    expect(historyStart('2024-02-29')).toBe('2014-02-14')
  })
  it('previous business day skips weekends', () => {
    expect(previousBusinessDay('2026-12-23')).toBe('2026-12-22')
    expect(previousBusinessDay('2026-12-21')).toBe('2026-12-18')
    expect(previousBusinessDay('2026-12-20')).toBe('2026-12-18')
  })
})
