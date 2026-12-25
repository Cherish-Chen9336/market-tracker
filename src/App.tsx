import { useState } from 'react'
import type { Snapshot } from '../scripts/types.ts'
import { CompoundScreen } from './compound/CompoundScreen.tsx'
import { HeatmapScreen } from './heatmap/HeatmapScreen.tsx'
import { SimulatorScreen } from './simulator/SimulatorScreen.tsx'
import { OUT_OF_DATE_TEXT, formatDayWithWeekday, formatRefreshed, maybeOutOfDate } from './format.ts'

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
  const screen = SCREENS.find((s) => s.id === active)!
  const usesMarketData = active !== 'calculator'

  // The advice note is a plain line in the page (no fixed bar). It follows the screen's results and is never inside a closed heading.
  const noteBar = <p className="note-line" data-testid="note">{active === 'calculator' ? CALC_NOTE : NOTE}</p>

  return (
    <div className="app">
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
          <p className={snapshot && active === 'heatmap' ? 'date-line in-headline' : 'date-line'} data-testid="data-date">
            {snapshot ? (
              <>
                <strong>US market close · {formatDayWithWeekday(snapshot.marketDay)} · not live</strong> · file refreshed {formatRefreshed(snapshot.refreshedAt)}
                {active !== 'heatmap' && maybeOutOfDate(snapshot.marketDay) && <> · {OUT_OF_DATE_TEXT}</>}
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
            {snapshot && active === 'heatmap' && <span className="sources-refreshed"> File refreshed {formatRefreshed(snapshot.refreshedAt)}.</span>}
          </p>
        )}
      </main>
    </div>
  )
}
