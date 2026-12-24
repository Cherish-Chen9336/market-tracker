import { useMemo, useState } from 'react'
import { PERIOD_KEYS, type PeriodKey } from '../../scripts/periods.ts'
import type { Snapshot, SnapshotCompany } from '../../scripts/types.ts'
import { COLOUR_SCALE, NO_DATA_COLOUR, colourFor, legendStops, mapTitle, signedPercent } from './colors.ts'
import { HeatmapChart } from './HeatmapChart.tsx'
import { buildTree, searchCompanies, sectorsOf, sortCompanies, type LeafInfo, type SortKey } from './model.ts'

const pct0 = (fraction: number): string => `${Math.round(fraction * 100)}%`

export function HeatmapScreen({ snapshot }: { snapshot: Snapshot }) {
  const [period, setPeriod] = useState<PeriodKey>('1D')
  const [zoom, setZoom] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [hovered, setHovered] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('share')
  const [descending, setDescending] = useState(true)

  const byTicker = useMemo(() => new Map(snapshot.companies.map((c) => [c.ticker, c])), [snapshot])
  const tree = useMemo(() => buildTree(snapshot, period, zoom), [snapshot, period, zoom])
  const sectors = useMemo(() => sectorsOf(snapshot), [snapshot])
  const results = useMemo(() => searchCompanies(snapshot.companies, query), [snapshot, query])
  const list = useMemo(() => sortCompanies(snapshot.companies, sortKey, descending, period), [snapshot, sortKey, descending, period])
  const shown = byTicker.get(hovered ?? selected ?? '')
  const shareLabel = `Share of the S&P 500 (from SPY fund weights, as of ${snapshot.weightsAsOf}; sums to 100%)`
  const scale = COLOUR_SCALE[period]
  const stops = legendStops()
  const compact = typeof window !== 'undefined' && window.innerWidth < 700
  const chartHeight = compact ? 520 : 600

  const pick = (c: SnapshotCompany | LeafInfo) => {
    setSelected(c.ticker)
    // A hover would otherwise keep winning over the company that was just picked (search, list, keyboard).
    setHovered(null)
    // On a phone the details sit far from the list: bring them into view.
    document.querySelector('[data-testid="details"]')?.scrollIntoView?.({ block: 'nearest' })
  }
  const sortBy = (key: SortKey) => {
    if (key === sortKey) setDescending(!descending)
    else {
      setSortKey(key)
      setDescending(key !== 'name')
    }
  }
  const arrow = (key: SortKey) => (key === sortKey ? (descending ? ' (high to low)' : ' (low to high)') : '')

  return (
    <section className="heatmap" aria-label="Heatmap">
      <div className="periods" role="group" aria-label="Period">
        {PERIOD_KEYS.map((p) => (
          <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>
            {p}
          </button>
        ))}
      </div>

      <h3 data-testid="map-title">{mapTitle(period)}</h3>

      <div className="sectors" role="group" aria-label="Zoom to a sector">
        <button type="button" aria-pressed={zoom === null} onClick={() => setZoom(null)}>
          All sectors
        </button>
        {sectors.map((s) => (
          <button key={s.name} type="button" aria-pressed={zoom === s.name} onClick={() => setZoom(zoom === s.name ? null : s.name)}>
            {s.name}
          </button>
        ))}
      </div>

      <div className="legend" data-testid="legend">
        <span className="legend-label">Loss</span>
        <span className="legend-bar" style={{ background: `linear-gradient(to right, ${stops.loss[1]}, ${stops.loss[0]} 50%, ${stops.gain[1]})` }} />
        <span className="legend-label">Gain</span>
        <span className="legend-scale">
          full colour at -{pct0(scale)} or lower, 0%, +{pct0(scale)} or higher (bigger moves are shown at the same full colour)
        </span>
        <span className="legend-nodata">
          <span className="swatch" style={{ background: NO_DATA_COLOUR }} /> grey = no data
        </span>
      </div>

      <HeatmapChart tree={tree} height={chartHeight} resetKey={zoom ?? ''} onHover={(i) => setHovered(i?.ticker ?? null)} onSelect={pick} onSector={setZoom} />
      <p className="hint">Hover or tap a box for details. Tap a sector name to zoom in; use the sector buttons above to zoom out.</p>

      <div className="details" data-testid="details" aria-live="polite">
        {shown ? (
          <>
            <h3>
              {shown.name} ({shown.ticker})
            </h3>
            <p>
              Sector: {shown.sector}. {shareLabel}: {shown.share.toFixed(2)}%.
            </p>
            <table>
              <caption>Price change, all periods</caption>
              <thead>
                <tr>
                  {PERIOD_KEYS.map((p) => (
                    <th key={p} scope="col">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {PERIOD_KEYS.map((p) => (
                    <td key={p} style={{ borderBottom: `4px solid ${colourFor(shown.changes[p], COLOUR_SCALE[p]).colour}` }}>
                      {signedPercent(shown.changes[p])}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </>
        ) : (
          <p>Pick a box, a search result or a list row to see the details here.</p>
        )}
      </div>

      <div className="explain">
        <p>
          Box size = the company's {shareLabel.charAt(0).toLowerCase() + shareLabel.slice(1)}. Colour = price change over the
          period: green = gain, red = loss, the brighter the bigger the move; the signed number is in each label, the details and the
          list. One box per share class (for example GOOGL and GOOG are two boxes).
        </p>
        <p data-testid="map-dates">
          Market day: {snapshot.marketDay}. Data refreshed: {snapshot.refreshedAt}. This period starts from {snapshot.periodStarts[period] ?? 'n/a'}.
        </p>
        <p data-testid="members-note" className={period === '5Y' || period === '10Y' ? 'emphasis' : undefined}>
          The 5Y and 10Y views show only today's members of the index, including how they did before they joined it. They do not show how
          the index itself did.
        </p>
        <p>Changes are price changes adjusted for share splits; dividends are not counted.</p>
      </div>

      <div className="search">
        <label htmlFor="company-search">Find a company (ticker or name)</label>
        <input
          id="company-search"
          type="search"
          value={query}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) pick(results[0])
          }}
        />
        {query.trim() !== '' && (
          <ul aria-label="Search results" data-testid="search-results">
            {results.length === 0 && <li>No company found.</li>}
            {results.slice(0, 20).map((c) => (
              <li key={c.ticker}>
                <button type="button" onClick={() => pick(c)}>
                  <span>
                    {c.ticker} - {c.name}
                  </span>
                  <strong>{signedPercent(c.changes[period])}</strong> <span>({period})</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="list">
        <h3>All companies ({snapshot.companies.length})</h3>
        <div className="sorts" role="group" aria-label="Sort the list">
          <button type="button" onClick={() => sortBy('share')} aria-pressed={sortKey === 'share'}>
            Sort by share{arrow('share')}
          </button>
          <button type="button" onClick={() => sortBy('change')} aria-pressed={sortKey === 'change'}>
            Sort by change ({period}){arrow('change')}
          </button>
          <button type="button" onClick={() => sortBy('name')} aria-pressed={sortKey === 'name'}>
            Sort by name{arrow('name')}
          </button>
        </div>
        <table data-testid="company-list">
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col">Sector</th>
              <th scope="col" title={shareLabel}>Share (%)</th>
              <th scope="col">Change ({period})</th>
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr key={c.ticker} aria-selected={c.ticker === selected}>
                <th scope="row">
                  <button type="button" onClick={() => pick(c)}>
                    {c.ticker} <span className="name">{c.name}</span>
                  </button>
                </th>
                <td>{c.sector}</td>
                <td>{c.share.toFixed(2)}%</td>
                <td style={{ color: c.changes[period] === null ? undefined : c.changes[period]! > 0 ? 'var(--gain)' : c.changes[period]! < 0 ? 'var(--loss)' : undefined }}>
                  {signedPercent(c.changes[period])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
