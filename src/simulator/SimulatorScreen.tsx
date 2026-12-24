import { useMemo, useState, type ReactNode } from 'react'
import type { Snapshot } from '../../scripts/types.ts'
import { formatDay, formatPct, formatPctSigned, formatRmb, formatRmbSigned, formatUsd } from '../format.ts'
import { Card } from '../ui/Card.tsx'
import { Disclosure } from '../ui/Disclosure.tsx'
import { SettingsPanel } from '../ui/SettingsPanel.tsx'
import { useCompact } from '../ui/useCompact.ts'
import { SimulatorChart } from './SimulatorChart.tsx'
import { LINE_COLOURS, LINE_DASHES, LINE_PATTERN_NAMES } from './chartOption.ts'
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

/** The complete list of limits on one line, kept in sight directly under the results. The full sentences are in the "Limits" disclosure. */
export const LIMITS_LINE =
  "No taxes, fees or inflation · waiting cash earns nothing · reference exchange rates · China's yearly foreign-exchange quota not modelled · hypothetical index investment · one past period only."

export function SimulatorScreen({ snapshot, noteSlot = null }: { snapshot: Snapshot; noteSlot?: ReactNode }) {
  const initialStart = useMemo(() => defaultStartDate(snapshot) ?? '', [snapshot])
  const [input, setInput] = useState<SimInputs>({ ...DEFAULTS, start: initialStart })
  const set = <K extends keyof SimInputs>(key: K, value: SimInputs[K]) => setInput((cur) => ({ ...cur, [key]: value }))

  const first = snapshot.index[0]?.date
  const last = snapshot.index[snapshot.index.length - 1]?.date
  const result = useMemo(() => runSimulation(snapshot, input), [snapshot, input])
  const compact = useCompact()

  if (!first || !last) {
    return (
      <>
        <p role="alert">This data has no index prices, so the simulator cannot run. Run the data refresh, then build the page again.</p>
        {noteSlot}
      </>
    )
  }

  return (
    <section className="simulator screen-grid" aria-label="Strategy simulator">
      <SettingsPanel brief={`${input.amount.trim()} RMB · from ${input.start || 'no date'}`}>
        <form className="inputs" onSubmit={(e) => e.preventDefault()} aria-label="Simulator settings">
          <fieldset>
            <legend>Settings</legend>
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
          </fieldset>
          <fieldset>
            <legend>Dollar-cost averaging</legend>
            <label>
              Spread the purchases over
              <select value={input.dcaWindow} onChange={(e) => set('dcaWindow', e.target.value as DcaWindow)}>
                <option value="whole">the whole period (one a month)</option>
                <option value="12">12 months</option>
                <option value="36">36 months</option>
              </select>
            </label>
          </fieldset>
          <fieldset>
            <legend>Buying dips</legend>
            <label>
              Dip size (%)
              <input type="text" inputMode="decimal" value={input.dipPercent} onChange={(e) => set('dipPercent', e.target.value)} />
            </label>
            <label>
              Number of parts
              <input type="text" inputMode="numeric" value={input.parts} onChange={(e) => set('parts', e.target.value)} />
            </label>
          </fieldset>
        </form>
      </SettingsPanel>

      <div className="results-col">
        {result.ok ? (
          <Results output={result.output} compact={compact} first={first} last={last} />
        ) : (
          <>
            <p className="problem" role="alert" data-testid="sim-message">
              {result.message}
            </p>
            <LimitsLine />
            <div className="stack">
              <LimitsDisclosure />
              <HowItWorks first={first} last={last} />
            </div>
          </>
        )}
        {noteSlot}
      </div>
    </section>
  )
}

/** The full limits, the same in the result state and in the problem state. */
function LimitsDisclosure() {
  return (
    <Disclosure summary="Limits">
      <div data-testid="sim-limits">
        <ul>
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </Disclosure>
  )
}

function LimitsLine() {
  return (
    <p className="limits-line" data-testid="sim-limits-line">
      {LIMITS_LINE}
    </p>
  )
}

/** The long explanations, moved here from the top of the screen word for word. */
function HowItWorks({ first, last }: { first: string; last: string }) {
  return (
    <Disclosure summary="Learn more: how it works" className="how">
      <p className="explain">
        What if you had put the same money into the S&P 500 in three different ways, starting on a past date? All three accounts start with
        the same amount of RMB. Prices are in US dollars and are converted at the exchange rate of each day.
      </p>
      <p className="hint" data-testid="sim-range">
        The data runs from {first} to {last}. The start date is moved to the first trading day on or after it. A dip is measured on the
        price-only index, whichever index you pick. Buying dips: one part is bought when the index closes a dip size below its highest close
        since the start, the next part at twice that fall, and so on; each purchase is made at the next trading day's close.
      </p>
      <p className="hint">Markers sit on a line where that account bought; hover one for the amounts. A line with more than 24 purchase dates (usually dollar-cost averaging) has no markers, so its pattern stays clear: every purchase is listed under "Purchases". The three lines start at the same amount.</p>
    </Disclosure>
  )
}

/** A short line sample of the pattern each strategy's line has in the chart, so the cards and the lines can be matched without colour. */
function Swatch({ index }: { index: number }) {
  return (
    <svg className="swatch" width="28" height="8" viewBox="0 0 28 8" aria-hidden="true" focusable="false">
      <line x1="1" y1="4" x2="27" y2="4" stroke={LINE_COLOURS[index]} strokeWidth="2" strokeDasharray={LINE_DASHES[index]} />
    </svg>
  )
}

function Results({ output, compact, first, last }: { output: SimOutput; compact: boolean; first: string; last: string }) {
  const { sim, mode } = output
  const levelName = mode === 'total' ? 'dividends reinvested' : 'price only'
  const yearly = (r: (typeof sim)['lumpSum']) => (r.yearlyRate === null ? 'n/a (no time passed)' : formatPctSigned(r.yearlyRate))
  const rows: { label: string; value: (r: (typeof sim)['lumpSum']) => string }[] = [
    { label: 'Final value', value: (r) => formatRmb(r.finalValue) },
    { label: 'Gain or loss', value: (r) => formatRmbSigned(r.gain) },
    { label: 'Yearly rate', value: yearly },
    { label: 'Deepest fall of the account', value: (r) => formatPct(r.deepestFall) },
    { label: 'Money invested', value: (r) => formatRmb(r.invested) },
    { label: 'Cash left, not invested', value: (r) => formatRmb(r.cashLeft) },
    { label: 'Final value in US dollars', value: (r) => formatUsd(r.finalUsd) },
    { label: 'Final value if the exchange rate had stayed at its start value', value: (r) => formatRmb(r.fixedRateFinal) },
    { label: 'Effect of exchange-rate changes', value: (r) => formatRmbSigned(r.exchangeRateEffect) },
  ]
  return (
    <div data-testid="sim-results">
      <h3 className="result-title" data-testid="sim-period">
        {formatRmb(output.amount)} from {output.startDay} to {output.endDay} ({INDEX_MODES.find((m) => m.id === mode)!.label})
      </h3>
      <p className="result-sub" data-testid="sim-asof">
        Results run to the US market close of {formatDay(output.endDay)}, not live · {levelName}
      </p>

      <div className="cards" data-testid="sim-cards">
        {STRATEGIES.map((s, i) => {
          const r = sim[s.key]
          return (
            <Card
              key={s.key}
              className="strategy-card"
              label={
                <>
                  <Swatch index={i} /> {s.name} <span className="pattern">({LINE_PATTERN_NAMES[i]} line)</span>
                </>
              }
              value={
                <dl className="final-value">
                  <dt>Final value</dt>
                  <dd data-testid={`card-${s.key}-final`}>{formatRmb(r.finalValue)}</dd>
                </dl>
              }
              detail={
                <>
                  <span>
                    Gain or loss <b data-testid={`card-${s.key}-gain`}>{formatRmbSigned(r.gain)}</b>
                  </span>
                  <span>
                    Yearly rate <b data-testid={`card-${s.key}-rate`}>{yearly(r)}</b>
                  </span>
                </>
              }
            />
          )
        })}
      </div>

      <LimitsLine />

      <h3 className="chart-title">Account value in RMB over time</h3>
      <SimulatorChart output={output} height={compact ? 300 : 380} />

      <div className="stack">
        <Disclosure summary="Compare all figures">
          <div className="scroll-x">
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
          </div>
        </Disclosure>

        <Disclosure summary="In words">
          <div data-testid="sim-sentences">
            {STRATEGIES.map((s) => (
              <p key={s.key} data-testid={`sentence-${s.key}`}>
                {sentence(s.key, sim[s.key], output)}
              </p>
            ))}
          </div>
        </Disclosure>

        <Disclosure summary="Purchases">
          {STRATEGIES.map((s) => {
            const purchases = output.purchases[s.key]
            return (
              <details key={s.key} open data-testid={`purchases-${s.key}`}>
                <summary>
                  {s.name}: {purchases.length} purchase{purchases.length === 1 ? '' : 's'}
                </summary>
                {purchases.length === 0 ? (
                  <p>No purchase was executed before the data ended.</p>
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
        </Disclosure>

        <LimitsDisclosure />

        <HowItWorks first={first} last={last} />
      </div>
    </div>
  )
}
