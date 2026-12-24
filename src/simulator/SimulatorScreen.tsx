import { useMemo, useState } from 'react'
import type { Snapshot } from '../../scripts/types.ts'
import { formatPct, formatPctSigned, formatRmb, formatRmbSigned, formatUsd } from '../format.ts'
import { SimulatorChart } from './SimulatorChart.tsx'
import {
  DEFAULTS,
  INDEX_MODES,
  STRATEGIES,
  defaultStartDate,
  runSimulation,
  sentence,
  type DcaWindow,
  type IndexMode,
  type SimInputs,
  type SimOutput,
} from './model.ts'

export const LIMITS = [
  'No taxes and no fees are taken off.',
  'Inflation is not taken into account.',
  'Cash that is waiting to be invested earns nothing.',
  'Exchange rates are reference rates (European Central Bank), not the rate a bank or broker would give you.',
  "China's yearly foreign-exchange quota is not modelled.",
  'This is a hypothetical investment in the index itself, not in a particular fund.',
  'It shows what happened in the past period above. The past does not predict the future.',
]

export function SimulatorScreen({ snapshot }: { snapshot: Snapshot }) {
  const initialStart = useMemo(() => defaultStartDate(snapshot) ?? '', [snapshot])
  const [input, setInput] = useState<SimInputs>({ ...DEFAULTS, start: initialStart })
  const set = <K extends keyof SimInputs>(key: K, value: SimInputs[K]) => setInput((cur) => ({ ...cur, [key]: value }))

  const first = snapshot.index[0]?.date
  const last = snapshot.index[snapshot.index.length - 1]?.date
  const result = useMemo(() => runSimulation(snapshot, input), [snapshot, input])
  const compact = typeof window !== 'undefined' && window.innerWidth < 700

  if (!first || !last) return <p role="alert">This data has no index prices, so the simulator cannot run. Run the data refresh, then build the page again.</p>

  return (
    <section className="simulator" aria-label="Strategy simulator">
      <p className="explain">
        What if you had put the same money into the S&P 500 in three different ways, starting on a past date? All three accounts start with
        the same amount of RMB. Prices are in US dollars and are converted at the exchange rate of each day.
      </p>

      <form className="inputs" onSubmit={(e) => e.preventDefault()} aria-label="Simulator settings">
        <label>
          Amount (RMB)
          <input type="text" inputMode="decimal" value={input.amount} onChange={(e) => set('amount', e.target.value)} />
        </label>
        <label>
          Start date
          <input type="date" value={input.start} min={first} max={last} onChange={(e) => set('start', e.target.value)} />
        </label>
        <label>
          Index
          <select value={input.mode} onChange={(e) => set('mode', e.target.value as IndexMode)}>
            {INDEX_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Dollar-cost averaging: spread the purchases over
          <select value={input.dcaWindow} onChange={(e) => set('dcaWindow', e.target.value as DcaWindow)}>
            <option value="whole">the whole period (one a month)</option>
            <option value="12">12 months</option>
            <option value="36">36 months</option>
          </select>
        </label>
        <label>
          Buying dips: dip size (%)
          <input type="text" inputMode="decimal" value={input.dipPercent} onChange={(e) => set('dipPercent', e.target.value)} />
        </label>
        <label>
          Buying dips: number of parts
          <input type="text" inputMode="numeric" value={input.parts} onChange={(e) => set('parts', e.target.value)} />
        </label>
      </form>
      <p className="hint" data-testid="sim-range">
        The data runs from {first} to {last}. The start date is moved to the first trading day on or after it. A dip is measured on the
        price-only index, whichever index you pick. Buying dips: one part is bought when the index closes a dip size below its highest close
        since the start, the next part at twice that fall, and so on; each purchase is made at the next trading day's close.
      </p>

      {result.ok ? <Results output={result.output} compact={compact} /> : (
        <p className="problem" role="alert" data-testid="sim-message">
          {result.message}
        </p>
      )}

      <div className="limits" data-testid="sim-limits">
        <h3>Limits of this simulation</h3>
        <ul>
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function Results({ output, compact }: { output: SimOutput; compact: boolean }) {
  const { sim, mode } = output
  const levelName = mode === 'total' ? 'dividends reinvested' : 'price only'
  const rows: { label: string; value: (r: (typeof sim)['lumpSum']) => string }[] = [
    { label: 'Final value', value: (r) => formatRmb(r.finalValue) },
    { label: 'Gain or loss', value: (r) => formatRmbSigned(r.gain) },
    { label: 'Yearly rate', value: (r) => (r.yearlyRate === null ? 'n/a (no time passed)' : formatPctSigned(r.yearlyRate)) },
    { label: 'Deepest fall of the account', value: (r) => formatPct(r.deepestFall) },
    { label: 'Money invested', value: (r) => formatRmb(r.invested) },
    { label: 'Cash left, not invested', value: (r) => formatRmb(r.cashLeft) },
    { label: 'Final value in US dollars', value: (r) => formatUsd(r.finalUsd) },
    { label: 'Final value if the exchange rate had stayed at its start value', value: (r) => formatRmb(r.fixedRateFinal) },
    { label: 'Effect of exchange-rate changes', value: (r) => formatRmbSigned(r.exchangeRateEffect) },
  ]
  return (
    <div data-testid="sim-results">
      <h3 data-testid="sim-period">
        {formatRmb(output.amount)} from {output.startDay} to {output.endDay} ({INDEX_MODES.find((m) => m.id === mode)!.label})
      </h3>
      <SimulatorChart output={output} height={compact ? 300 : 380} />
      <p className="hint">Markers show each purchase. The three lines start at the same amount.</p>

      <table className="results" data-testid="sim-table">
        <caption>Results at the end of the data ({output.endDay}), in RMB</caption>
        <thead>
          <tr>
            <th scope="col">&nbsp;</th>
            {STRATEGIES.map((s) => (
              <th key={s.key} scope="col">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {STRATEGIES.map((s) => (
                <td key={s.key} data-testid={`${s.key}:${row.label}`}>
                  {row.value(sim[s.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div data-testid="sim-sentences">
        {STRATEGIES.map((s) => (
          <p key={s.key} data-testid={`sentence-${s.key}`}>
            {sentence(s.key, sim[s.key], output)}
          </p>
        ))}
      </div>

      <h3>Purchases</h3>
      {STRATEGIES.map((s) => {
        const purchases = sim[s.key].purchases
        return (
          <details key={s.key} open data-testid={`purchases-${s.key}`}>
            <summary>
              {s.name}: {purchases.length} purchase{purchases.length === 1 ? '' : 's'}
            </summary>
            {purchases.length === 0 ? (
              <p>No purchase was made in this period: the index never fell far enough, so all the money stayed as cash.</p>
            ) : (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Spent (RMB)</th>
                      <th scope="col">Rate (RMB per US dollar)</th>
                      <th scope="col">Index level ({levelName})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((p, i) => (
                      <tr key={`${p.date}-${p.rmb}-${p.indexLevel}-${i}`}>
                        <td>{p.date}</td>
                        <td>{formatRmb(p.rmb)}</td>
                        <td>{p.rate.toFixed(4)}</td>
                        <td>{p.indexLevel.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
        )
      })}
    </div>
  )
}
