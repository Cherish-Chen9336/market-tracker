import { describe, expect, it } from 'vitest'
import { assemble } from '../scripts/assemble.ts'
import { parseChart } from '../scripts/sources/prices.ts'
import { defaultSpec, downloadsFrom, makeWorld } from './fixtures/world.ts'

/**
 * A share split and a dividend, and why the heatmap uses the feed's "close" and not "adjclose".
 *
 * Invented company "SPL": 2-for-1 split on 2026-12-17 (one share becomes two, each worth half, so
 * nothing is gained or lost), then a 2.00 dividend paid out on 2026-12-23: on that day the price falls
 * by about the dividend (the company handed that cash to its shareholders).
 *  - close:    price adjusted for the split only. Before the split it is shown as it would be after
 *              (100, not 200) so the line has no fake 50% drop. Dividends are NOT removed.
 *  - adjclose: also adjusts for the dividend, so the dip on 23 Dec disappears (total return).
 * The heatmap shows price change (dividends not counted), so it must use close.
 */
describe('split-adjusted close, not dividend-adjusted', () => {
  const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23']
  // as traded: 200, 200, 200, 100 (after the split) ... then 98 after the dividend
  const close = [100, 100, 100, 100, 100, 100, 100, 98]
  const adjclose = [98, 98, 98, 98, 98, 98, 98, 98]
  const feed = {
    chart: {
      error: null,
      result: [
        {
          meta: { gmtoffset: -18000 },
          timestamp: dates.map((d) => Math.floor(Date.parse(`${d}T09:30:00Z`) / 1000) + 18000),
          indicators: { quote: [{ close }], adjclose: [{ adjclose }] },
          events: { splits: { 1: { splitRatio: '2:1' } }, dividends: { 1: { amount: 2 } } },
        },
      ],
    },
  }

  it('the parser takes close, so the dividend day shows a 2% fall, and the split shows no jump', () => {
    const rows = parseChart(feed, 'SPL').rows
    expect(rows.map((r) => r.close)).toEqual(close)
    expect(rows[7].close / rows[0].close - 1).toBeCloseTo(-0.02, 12)
    // the same window by adjclose would say 0%: that is total return, not what the heatmap shows
    expect(adjclose[7] / adjclose[0] - 1).toBe(0)
  })

  it('the snapshot change for the week over the split and dividend is the close-based -2%', () => {
    const world = makeWorld(defaultSpec())
    const downloads = downloadsFrom(world, (d) => {
      // replace TAA's prices by the split/dividend story (flat 100 until the end, as above), padded back in time
      const series = parseChart(feed, 'TAA')
      const early = (d.companyPrices.get('TAA')?.rows ?? []).filter((r) => r.date < '2026-12-14')
      d.companyPrices.set('TAA', { symbol: 'TAA', droppedRows: 0, rows: [...early, ...series.rows] })
    })
    const { snapshot, report } = assemble(downloads)
    expect(report.failures).toEqual([])
    const t01 = snapshot?.companies.find((c) => c.ticker === 'TAA')
    // 1W: from 2026-12-16 (100) to 2026-12-23 (98), across the split on the 17th
    expect(t01?.changes['1W']).toBeCloseTo(-0.02, 12)
    expect(t01?.price).toBe(98)
  })
})
