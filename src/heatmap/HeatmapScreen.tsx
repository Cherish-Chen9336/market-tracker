import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PERIOD_KEYS, type PeriodKey } from '../../scripts/periods.ts'
import type { Snapshot, SnapshotCompany } from '../../scripts/types.ts'
import { OUT_OF_DATE_TEXT, formatDayWithWeekday, maybeOutOfDate } from '../format.ts'
import { Disclosure } from '../ui/Disclosure.tsx'
import { Segmented } from '../ui/Segmented.tsx'
import { COLOUR_SCALE, NO_DATA_COLOUR, colourFor, mapTitle, signedPercent } from './colors.ts'
import { HeatmapChart } from './HeatmapChart.tsx'
import { buildTree, searchCompanies, sectorsOf, sortCompanies, type LeafInfo, type SortKey } from './model.ts'

const PHONE_WIDTH = 700
const PHONE_MAP_HEIGHT = 480
const MIN_MAP_HEIGHT = 430
/** Room kept for the one details row under the map (it keeps this height whether or not a company is picked). */
const DETAILS_ROW_HEIGHT = 64
const RESIZE_DELAY_MS = 150
const MAX_RESULTS = 8

const PERIOD_WORDS: Record<PeriodKey, string> = {
  '1D': '1-day',
  '1W': '1-week',
  '1M': '1-month',
  '3M': '3-month',
  '6M': '6-month',
  '1Y': '1-year',
  '5Y': '5-year',
  '10Y': '10-year',
}

/** The colour of a signed figure in text: green for a gain, red for a loss, the page ink otherwise (the sign and the number are always there too). */
const changeColour = (change: number | null): string | undefined => (change === null ? undefined : change > 0 ? 'var(--gain)' : change < 0 ? 'var(--loss)' : undefined)

/** The seven legend steps, as fractions of the period's full-colour move: -1 ... 0 ... +1. */
export const LEGEND_STEPS = [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1] as const

/** A legend number such as "-3%", "+1.7%", "0%", "+267%": a whole number from 10 up, one decimal below that. */
export function legendLabel(change: number): string {
  const pct = change * 100
  const abs = Math.abs(pct)
  const text = abs >= 10 ? String(Math.round(abs)) : String(Math.round(abs * 10) / 10)
  return pct === 0 || Number(text) === 0 ? '0%' : `${pct > 0 ? '+' : '-'}${text}%`
}

const MEMBERS_CAPTION = "5Y and 10Y show today's index members only, including how they did before they joined. Not the index's own history."

/**
 * The map's height: the window's height less what sits above the map and everything below it (details, the members caption on 5Y and
 * 10Y, the note line), so the whole map and the note fit the window. Fixed on a phone. `below` is the measured space from the map's
 * bottom to the note's bottom; before it can be measured, the one details row is allowed for.
 */
function computeLayout(mapTop: number | null, below: number | null = null): { narrow: boolean; height: number } {
  const narrow = window.innerWidth < PHONE_WIDTH
  if (narrow) return { narrow, height: PHONE_MAP_HEIGHT }
  const top = mapTop ?? 0
  const rest = below ?? DETAILS_ROW_HEIGHT + 24
  return { narrow, height: Math.max(MIN_MAP_HEIGHT, Math.floor(window.innerHeight - top - rest - 24)) }
}

export function HeatmapScreen({ snapshot, noteSlot = null }: { snapshot: Snapshot; noteSlot?: ReactNode }) {
  const [period, setPeriod] = useState<PeriodKey>('1D')
  const [zoom, setZoom] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [resultsOpen, setResultsOpen] = useState(true)
  const [hovered, setHovered] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('share')
  const [descending, setDescending] = useState(true)
  const [layout, setLayout] = useState(() => (typeof window === 'undefined' ? { narrow: false, height: 600 } : computeLayout(null)))
  const mapRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchAreaRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const asofRef = useRef<HTMLDivElement>(null)
  const detailsRef = useRef<HTMLDivElement>(null)
  const captionRef = useRef<HTMLParagraphElement>(null)
  const applyRef = useRef<() => void>(() => {})
  const scrollPending = useRef(0)
  const [scrollTick, setScrollTick] = useState(0)

  const byTicker = useMemo(() => new Map(snapshot.companies.map((c) => [c.ticker, c])), [snapshot])
  const tree = useMemo(() => buildTree(snapshot, period, zoom), [snapshot, period, zoom])
  const sectors = useMemo(() => sectorsOf(snapshot), [snapshot])
  const results = useMemo(() => searchCompanies(snapshot.companies, query), [snapshot, query])
  const list = useMemo(() => sortCompanies(snapshot.companies, sortKey, descending, period), [snapshot, sortKey, descending, period])
  // A picked company wins over a hover: hovering only shows details while nothing is picked.
  const shown = byTicker.get(selected ?? hovered ?? '')
  const shareLabel = `Share of the S&P 500 (from SPY fund weights, as of ${snapshot.weightsAsOf}; sums to 100%)`
  const scale = COLOUR_SCALE[period]
  const showMembers = period === '5Y' || period === '10Y'

  // The map is as tall as the window allows, using the real space above the map and the real space under it (details, caption, note).
  // A change is acted on at most once every 150 ms (each change rebuilds the chart).
  useLayoutEffect(() => {
    const apply = () => {
      const top = mapRef.current ? mapRef.current.getBoundingClientRect().top + window.scrollY : null
      const note = document.querySelector('.note-line')
      const below = mapRef.current && note ? note.getBoundingClientRect().bottom - mapRef.current.getBoundingClientRect().bottom : null
      const next = computeLayout(top, below)
      setLayout((old) => (old.narrow === next.narrow && old.height === next.height ? old : next))
    }
    applyRef.current = apply
    apply()
    let timer: ReturnType<typeof setTimeout> | undefined
    const onResize = () => {
      clearTimeout(timer)
      timer = setTimeout(apply, RESIZE_DELAY_MS)
    }
    window.addEventListener('resize', onResize)
    // The details row can wrap taller, and the lines above the map can wrap, without the window changing.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    for (const el of [toolbarRef.current, asofRef.current, detailsRef.current, captionRef.current]) if (el) observer?.observe(el)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [])

  // The members caption on 5Y and 10Y takes room under the map: measure again when it comes or goes.
  useLayoutEffect(() => {
    applyRef.current()
  }, [showMembers])

  // After a pick, bring the whole details row into view once it has been drawn with the new company (it can be taller, and the map
  // changes height a moment later), so it ends above the fixed note bar. Runs again if the layout changes soon after the pick.
  useEffect(() => {
    if (!scrollPending.current) return
    if (Date.now() - scrollPending.current > RESIZE_DELAY_MS + 300) {
      scrollPending.current = 0
      return
    }
    const frame = requestAnimationFrame(() => detailsRef.current?.scrollIntoView?.({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [scrollTick, layout.height])

  // Typing opens the result list again after a pick or an Escape.
  useEffect(() => {
    setResultsOpen(true)
  }, [query])

  // A press outside the search area closes the result list (a keyboard move out is handled by the area's blur).
  useEffect(() => {
    if (!resultsOpen) return
    const onDown = (e: Event) => {
      if (searchAreaRef.current && e.target instanceof Node && !searchAreaRef.current.contains(e.target)) setResultsOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [resultsOpen])

  const pick = (c: SnapshotCompany | LeafInfo) => {
    setSelected(c.ticker)
    // A hover would otherwise keep winning over the company that was just picked (search, list, keyboard).
    setHovered(null)
    // The details row can grow taller once it shows this company, so it is brought into view after the screen has drawn (see the effect below).
    scrollPending.current = Date.now()
    setScrollTick((n) => n + 1)
  }
  const sortBy = (key: SortKey) => {
    if (key === sortKey) setDescending(!descending)
    else {
      setSortKey(key)
      setDescending(key !== 'name')
    }
  }
  const ariaSort = (key: SortKey) => (key === sortKey ? (descending ? 'descending' : 'ascending') : undefined)
  const arrow = (key: SortKey) => (key === sortKey ? (descending ? ' \u25BE' : ' \u25B4') : '')

  return (
    <section className="heatmap" aria-label="Heatmap">
      <div className="heat-head">
        <div className="headline" ref={asofRef} data-testid="map-asof">
          <span className="headline-title">S&amp;P 500</span>
          {/* Room for the index's own figure (a later step) sits between the title and the date line. */}
          <p className="when">
            <strong>US market close · {formatDayWithWeekday(snapshot.marketDay)} · not live</strong>
          </p>
          <p className="what" data-testid="map-what">
            {PERIOD_WORDS[period]} price change, from {formatDayWithWeekday(snapshot.periodStarts[period] ?? 'n/a')}
          </p>
          {maybeOutOfDate(snapshot.marketDay) && (
            <p className="stale-hint" data-testid="stale-hint">
              {OUT_OF_DATE_TEXT}
            </p>
          )}
        </div>
        <div className="toolbar" ref={toolbarRef}>
          <Segmented className="periods" label="Period" options={PERIOD_KEYS.map((p) => ({ value: p, label: p }))} value={period} onChange={setPeriod} />
          <label className="sector-pick">
            <select aria-label="Sector" value={zoom ?? ''} onChange={(e) => setZoom(e.target.value === '' ? null : e.target.value)}>
              <option value="">All sectors</option>
              {sectors.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <div
            className="search"
            ref={searchAreaRef}
            onBlur={(e) => {
              if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setResultsOpen(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query.trim() !== '' && resultsOpen) {
                setResultsOpen(false)
                searchRef.current?.focus()
              }
            }}
          >
            <label htmlFor="company-search" className="sr-only">
              Find a company (ticker or name)
            </label>
            <input
              id="company-search"
              ref={searchRef}
              type="search"
              value={query}
              placeholder="Search ticker or name"
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && resultsOpen && results[0]) {
                  pick(results[0])
                  setResultsOpen(false)
                }
              }}
            />
            <div className="sr-only" role="status" aria-live="polite" data-testid="search-status">
              {query.trim() !== '' && resultsOpen ? (results.length === 0 ? 'No companies found.' : `${results.length} ${results.length === 1 ? 'company' : 'companies'} found.`) : ''}
            </div>
            {query.trim() !== '' && resultsOpen && (
              <ul aria-label="Search results" data-testid="search-results">
                {results.length === 0 && <li>No company found.</li>}
                {results.slice(0, MAX_RESULTS).map((c) => (
                  <li key={c.ticker}>
                    <button
                      type="button"
                      onClick={() => {
                        pick(c)
                        setResultsOpen(false)
                        searchRef.current?.focus({ preventScroll: true })
                      }}
                    >
                      <span>
                        {c.ticker} - {c.name}
                      </span>
                      <strong>{signedPercent(c.changes[period])}</strong> <span>({period})</span>
                    </button>
                  </li>
                ))}
                {results.length > MAX_RESULTS && <li className="more">and {results.length - MAX_RESULTS} more: type more letters to narrow the list.</li>}
              </ul>
            )}
          </div>
        </div>
      </div>

      <div className="map-row">
        <div ref={mapRef} className="map-cell" role="figure" aria-label={mapTitle(period)} data-testid="map-figure">
          <HeatmapChart tree={tree} height={layout.height} resetKey={zoom ?? ''} onHover={(i) => setHovered(i?.ticker ?? null)} onSelect={pick} onSector={setZoom} />
        </div>

        <div className="details" ref={detailsRef} data-testid="details" aria-live="polite">
          {shown ? (
            <>
              <h3 className="details-who">
                <span className="details-name">{shown.name}</span> <span className="details-ticker">({shown.ticker})</span>
              </h3>
              <p className="details-meta">
                {shown.sector} · Share {shown.share.toFixed(2)}%
              </p>
              <p className="details-big">
                <span className="details-big-number" style={{ color: changeColour(shown.changes[period]) }}>
                  {signedPercent(shown.changes[period])}
                </span>
                <span className="details-big-what">
                  {PERIOD_WORDS[period]} price change to the close of {formatDayWithWeekday(snapshot.marketDay)}
                </span>
              </p>
              <table className="details-table">
                <caption className="sr-only">Price change by period</caption>
                <tbody>
                  {PERIOD_KEYS.map((p) => {
                    const change = shown.changes[p]
                    const size = change === null ? 0 : Math.min(Math.abs(change) / COLOUR_SCALE[p], 1)
                    return (
                      <tr key={p} aria-current={p === period ? 'true' : undefined} className={p === period ? 'is-current' : undefined}>
                        <th scope="row">{p}</th>
                        <td className={change === null ? 'no-data' : change > 0 ? 'gain' : change < 0 ? 'loss' : undefined} style={{ '--size': size, color: changeColour(change) } as CSSProperties}>
                          {signedPercent(change)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </>
          ) : (
            <p className="details-empty">Pick a box, a search result or a list row to see the details here.</p>
          )}
        </div>

        <div className="key">
          <div className="legend" role="group" aria-label={`Colour key, ${PERIOD_WORDS[period]} price change`} data-testid="legend">
            {LEGEND_STEPS.map((f) => {
              const change = f * scale
              return (
                <span className="step" key={f} data-change={change}>
                  <i style={{ background: colourFor(change, scale).colour }} />
                  <span>{legendLabel(change)}</span>
                </span>
              )
            })}
            <span className="step nodata">
              <i style={{ background: NO_DATA_COLOUR }} />
              <span>no data</span>
            </span>
          </div>
          <p className="key-note" data-testid="map-key-note">
            Box size = share of the index · colour = {PERIOD_WORDS[period]} price change
          </p>
        </div>
      </div>

      {showMembers && (
        <p className="caption" data-testid="members-caption" ref={captionRef}>
          {MEMBERS_CAPTION}
        </p>
      )}

      {noteSlot}

      <div className="stack">
        <Disclosure summary={`All companies (${snapshot.companies.length})`} className="all-companies">
          {showMembers && <p className="caption">{MEMBERS_CAPTION}</p>}
          <div className="list">
            <div className="list-scroll">
              <table data-testid="company-list">
                <thead>
                  <tr>
                    <th scope="col" aria-sort={ariaSort('name')}>
                      <button type="button" onClick={() => sortBy('name')}>
                        Company{arrow('name')}
                      </button>
                    </th>
                    <th scope="col">Sector</th>
                    <th scope="col" title={shareLabel} aria-sort={ariaSort('share')}>
                      <button type="button" onClick={() => sortBy('share')}>
                        Share{arrow('share')}
                      </button>
                    </th>
                    <th scope="col" aria-sort={ariaSort('change')}>
                      <button type="button" onClick={() => sortBy('change')}>
                        Change ({period}){arrow('change')}
                      </button>
                    </th>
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
          </div>
        </Disclosure>

        <Disclosure summary="Learn more: how to read this map" className="learn-more">
          <div className="explain">
            <p>
              Box size = the company's {shareLabel.charAt(0).toLowerCase() + shareLabel.slice(1)}. Colour = price change over the period: green =
              gain, red = loss, the brighter the bigger the move; the signed number is in each label, the details and the list. One box per
              share class (for example GOOGL and GOOG are two boxes).
            </p>
            <p>
              Full colour at -{Math.round(scale * 100)}% or lower, 0%, +{Math.round(scale * 100)}% or higher (bigger moves are shown at the same
              full colour). Grey = no data.
            </p>
            <p data-testid="map-dates">
              Market day: {snapshot.marketDay}. Data refreshed: {snapshot.refreshedAt}. This period starts from {snapshot.periodStarts[period] ?? 'n/a'}.
            </p>
            <p data-testid="members-note">
              The 5Y and 10Y views show only today's members of the index, including how they did before they joined it. They do not show how
              the index itself did.
            </p>
            <p>Changes are price changes adjusted for share splits; dividends are not counted.</p>
            <p className="hint">Hover or tap a box for details. Tap a sector name to zoom in; use the Sector drop-down above to zoom out.</p>
          </div>
        </Disclosure>
      </div>
    </section>
  )
}
