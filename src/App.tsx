import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Snapshot } from '../scripts/types.ts'
import { CompoundScreen } from './compound/CompoundScreen.tsx'
import { HeatmapScreen } from './heatmap/HeatmapScreen.tsx'
import { SimulatorScreen } from './simulator/SimulatorScreen.tsx'
import { formatDay, formatRefreshed } from './format.ts'

export const NOTE =
  'Based on past data. Not investment advice. Past results do not predict future results.'

export const CALC_NOTE = 'This is arithmetic on the numbers you entered. It is not a forecast and not investment advice.'

export const SCREENS = [
  { id: 'heatmap', label: 'Heatmap', title: 'S&P 500 heatmap' },
  { id: 'simulator', label: 'Simulator', title: 'Strategy simulator' },
  { id: 'calculator', label: 'Compound interest', title: 'Compound interest calculator' },
] as const

type ScreenId = (typeof SCREENS)[number]['id']

export const SOURCES =
  'Sources: Yahoo Finance chart feed (prices, index) · State Street SPY holdings (weights) · the open datasets/s-and-p-500-companies list, from Wikipedia (companies, sectors) · Frankfurter, European Central Bank reference rates (exchange rates).'

export function App({ snapshot = null, isSample = false }: { snapshot?: Snapshot | null; isSample?: boolean }) {
  const [active, setActive] = useState<ScreenId>('heatmap')
  const [noteHeight, setNoteHeight] = useState(0)
  const noteRef = useRef<HTMLDivElement>(null)
  const screen = SCREENS.find((s) => s.id === active)!
  const usesMarketData = active !== 'calculator'

  // The page keeps room at its bottom equal to the note bar's real height (it can wrap to two lines).
  useEffect(() => {
    const el = noteRef.current
    if (!el) return
    const root = document.documentElement
    const measure = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      setNoteHeight(h)
      // The scrolling root needs the value too, for its bottom scroll padding.
      root.style.setProperty('--note-h', `${h}px`)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      root.style.removeProperty('--note-h')
    }
    // The bar is a different element when it moves under the heatmap's details row, so measure again then.
  }, [active, snapshot])

  // On a phone the note sits directly under the heatmap's details row; elsewhere it follows the screen.
  const noteBar = (
    <div className="note-bar" ref={noteRef}>
      <p data-testid="note">{active === 'calculator' ? CALC_NOTE : NOTE}</p>
    </div>
  )

  return (
    <div className="app" style={{ '--note-h': `${noteHeight}px` } as CSSProperties}>
      <header className="topbar">
        <h1 className="brand">Market Tracker</h1>
        <nav aria-label="Screens">
          {SCREENS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === active ? 'page' : undefined}
              onClick={() => setActive(s.id)}
            >
              {s.label}
            </button>
          ))}
        </nav>
        {usesMarketData && (
          <p className="date-line" data-testid="data-date">
            {snapshot ? (
              <>
                <strong>US market close · {formatDay(snapshot.marketDay)} · not live</strong> · file refreshed {formatRefreshed(snapshot.refreshedAt)}
              </>
            ) : (
              <strong>US market close · no data loaded yet</strong>
            )}
          </p>
        )}
      </header>
      {isSample && (
        <p className="sample-banner" role="alert" data-testid="sample-banner">
          SAMPLE DATA - not real figures
        </p>
      )}
      <main>
        <h2 className="sr-only">{screen.title}</h2>
        {active === 'calculator' ? (
          <CompoundScreen noteSlot={noteBar} />
        ) : snapshot ? (
          active === 'heatmap' ? (
            <HeatmapScreen snapshot={snapshot} noteSlot={noteBar} />
          ) : (
            <SimulatorScreen snapshot={snapshot} noteSlot={noteBar} />
          )
        ) : (
          <p>No data loaded. Run the data refresh, then build the page again.</p>
        )}
        {!snapshot && active !== 'calculator' && noteBar}
        {usesMarketData && (
          <p className="sources" data-testid="sources">
            {SOURCES}
          </p>
        )}
      </main>
    </div>
  )
}
