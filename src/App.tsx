import { useState } from 'react'
import type { Snapshot } from '../scripts/types.ts'
import { CompoundScreen } from './compound/CompoundScreen.tsx'
import { HeatmapScreen } from './heatmap/HeatmapScreen.tsx'
import { SimulatorScreen } from './simulator/SimulatorScreen.tsx'

export const NOTE =
  'Based on past data. Not investment advice. Past results do not predict future results.'

export const CALC_NOTE = 'This is arithmetic on the numbers you entered. It is not a forecast and not investment advice.'

export const SCREENS = [
  { id: 'heatmap', label: 'Heatmap', title: 'S&P 500 heatmap' },
  { id: 'simulator', label: 'Strategy simulator', title: 'Strategy simulator' },
  { id: 'calculator', label: 'Compound interest', title: 'Compound interest calculator' },
] as const

type ScreenId = (typeof SCREENS)[number]['id']

export function App({ snapshot = null, isSample = false }: { snapshot?: Snapshot | null; isSample?: boolean }) {
  const [active, setActive] = useState<ScreenId>('heatmap')
  const screen = SCREENS.find((s) => s.id === active)!
  return (
    <div className="app">
      <h1>Market Tracker</h1>
      {isSample && (
        <p className="sample-banner" role="alert" data-testid="sample-banner">
          SAMPLE DATA - not real figures
        </p>
      )}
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
      <main>
        <h2>{screen.title}</h2>
        {active !== 'calculator' && (
          <p data-testid="data-date">
            {snapshot ? `Data date: ${snapshot.marketDay} (refreshed ${snapshot.refreshedAt})` : 'Data date: no data loaded yet'}
          </p>
        )}
        {active === 'calculator' ? (
          <CompoundScreen />
        ) : snapshot ? (
          active === 'heatmap' ? (
            <HeatmapScreen snapshot={snapshot} />
          ) : (
            <SimulatorScreen snapshot={snapshot} />
          )
        ) : (
          <p>No data loaded. Run the data refresh, then build the page again.</p>
        )}
        <p data-testid="note">{active === 'calculator' ? CALC_NOTE : NOTE}</p>
      </main>
    </div>
  )
}
