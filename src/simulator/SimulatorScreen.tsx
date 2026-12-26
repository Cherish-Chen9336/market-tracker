import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LegendSelection } from '../charts/EChart.tsx'
import type { Snapshot } from '../../scripts/types.ts'
import type { AfterNewHigh, HighKind } from '../calc/index.ts'
import { formatDay, formatPct, formatPctSigned, formatRmb, formatRmbSigned, formatUsd } from '../format.ts'
import { Card } from '../ui/Card.tsx'
import { lossClass, Money, Unit } from '../ui/Money.tsx'
import { TableBox } from '../ui/TableBox.tsx'
import { DateInput, Field, Select } from '../ui/Controls.tsx'
import { Disclosure, LazyDisclosure } from '../ui/Disclosure.tsx'
import { SettingsPanel, WIDE_FROM } from '../ui/SettingsPanel.tsx'
import { useCompact } from '../ui/useCompact.ts'
import { PALETTES, useScheme } from '../ui/theme.ts'
import { Segmented } from '../ui/Segmented.tsx'
import { OtherPlansTable, OtherStartDates } from './OtherStarts.tsx'
import { LIMITS, LIMITS_LINE } from './limits.ts'
import { SimulatorChart } from './SimulatorChart.tsx'
import { CashChart, FallsChart } from './TierCharts.tsx'
import { tierKey } from './tierChartOption.ts'
import { LINE_DASHES, LINE_PATTERN_NAMES } from './chartOption.ts'
import {
  DEFAULTS,
  INDEX_MODES,
  OUTCOME_TEXT,
  STRATEGIES,
  TIER_PRESETS,
  canAddTier,
  defaultStartDate,
  newTierRow,
  pctText,
  planLine,
  runSimulation,
  sentence,
  shareTotal,
  type DcaWindow,
  type DipPlan,
  type IndexMode,
  type TierRow,
  type SimInputs,
  type SimOutput,
} from './model.ts'

export { LIMITS, LIMITS_LINE } from './limits.ts'

export function SimulatorScreen({ snapshot, noteSlot = null }: { snapshot: Snapshot; noteSlot?: ReactNode }) {
  const initialStart = useMemo(() => defaultStartDate(snapshot) ?? '', [snapshot])
  const [input, setInput] = useState<SimInputs>({ ...DEFAULTS, start: initialStart })
  const set = <K extends keyof SimInputs>(key: K, value: SimInputs[K]) => setInput((cur) => ({ ...cur, [key]: value }))

  const first = snapshot.index[0]?.date
  const last = snapshot.index[snapshot.index.length - 1]?.date
  const result = useMemo(() => runSimulation(snapshot, input), [snapshot, input])
  const compact = useCompact()
  const [editing, setEditing] = useState(false)
  // The chart that is shown (one at a time). It is kept here, not in the results, so it stays chosen through any change of input.
  const [chartChoice, setChartChoice] = useState<ChartChoice>('value')
  // Lines the reader hid in a chart's key: kept here, so they stay hidden when the chart is drawn again, when another chart is shown and the first comes back, and when the device changes its look.
  const [legends, setLegends] = useState<{ value: LegendSelection; windows: LegendSelection }>({ value: {}, windows: {} })
  const plan = input.dipPlan ?? 'simple'
  const line = planLine(input)
  // The dip plan's one-line description is drawn once: inside the Buying dips box while the settings are open, and under the folded settings card on a phone while they are folded.
  const [settingsOpen, setSettingsOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= WIDE_FROM)
  const outsideLine = Boolean(line) && result.ok && compact && !settingsOpen

  if (!first || !last) {
    return (
      <>
        <p role="alert">This data has no index prices, so the simulator cannot run. Run the data refresh, then build the page again.</p>
        {noteSlot}
      </>
    )
  }

  return (
    <section className="simulator screen-stack" aria-label="Strategy simulator">
      {result.ok ? <ResultHead output={result.output} /> : null}
      <SettingsPanel onOpenChange={setSettingsOpen} brief={`${input.amount.trim()} RMB · from ${input.start || 'no date'}`}>
        <form className="inputs" onSubmit={(e) => e.preventDefault()} aria-label="Simulator settings">
          <div className="field-row">
            <label>
              Amount (RMB)
              <input type="text" inputMode="decimal" value={input.amount} onChange={(e) => set('amount', e.target.value)} />
            </label>
            <Field label="Start date">
              {(id) => (
                <DateInput id={id} label="Start date" value={input.start} min={first} max={last} onChange={(e) => set('start', e.target.value)} />
              )}
            </Field>
            <Field label="Index">
              {(id) => (
                <Select id={id} label="Index" value={input.mode} onChange={(e) => set('mode', e.target.value as IndexMode)}>
                  {INDEX_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Spread the purchases over">
              {(id) => (
                <Select id={id} label="Spread the purchases over" value={input.dcaWindow} onChange={(e) => set('dcaWindow', e.target.value as DcaWindow)}>
                  <option value="whole">the whole period (one a month)</option>
                  <option value="12">12 months</option>
                  <option value="36">36 months</option>
                </Select>
              )}
            </Field>
          </div>
          <div className="dip-field" role="group" aria-label="Buying dips">
            <div className="dip-head">
              <span className="dip-label">Buying dips</span>
              <span className="dip-text">
                {line ? (
                  outsideLine ? null : (
                    <span className="plan-inline" data-testid="plan-line">
                      {line}
                    </span>
                  )
                ) : (
                  <span className="dip-check">The dip settings need a look: press Edit.</span>
                )}
              </span>
              <button type="button" className="edit-link" aria-expanded={editing} aria-controls="dip-editor" onClick={() => setEditing(!editing)}>
                {editing ? 'Done' : 'Edit'}
                {' '}
                <span className="sr-only">{editing ? 'editing the buying dips plan' : 'the buying dips plan'}</span>
              </button>
            </div>
            {editing && (
              <div className="dip-editor" id="dip-editor">
                <Segmented<DipPlan>
                  label="Dip plan"
                  options={[
                    { value: 'tiers', label: 'Tiers' },
                    { value: 'simple', label: 'Simple' },
                  ]}
                  value={plan}
                  onChange={(v) => set('dipPlan', v)}
                />
                {plan === 'simple' ? (
                  <div className="field-row">
                    <label>
                      Dip size (%)
                      <input type="text" inputMode="decimal" value={input.dipPercent} onChange={(e) => set('dipPercent', e.target.value)} />
                    </label>
                    <label>
                      Number of parts
                      <input type="text" inputMode="numeric" value={input.parts} onChange={(e) => set('parts', e.target.value)} />
                    </label>
                  </div>
                ) : (
                  <>
                    <TierEditor rows={input.tiers ?? []} onChange={(rows) => set('tiers', rows)} />
                    <div className="field-row">
                      <label>
                        Bought on the start day (%)
                        <input type="text" inputMode="numeric" value={input.startPercent ?? ''} onChange={(e) => set('startPercent', e.target.value)} />
                      </label>
                      <Field label="After a new high">
                        {(id) => (
                          <Select id={id} label="After a new high" value={input.afterNewHigh ?? 'again'} onChange={(e) => set('afterNewHigh', e.target.value as AfterNewHigh)}>
                            <option value="again">Buy again</option>
                            <option value="once">Buy once</option>
                          </Select>
                        )}
                      </Field>
                      <Field label="Highest close so far">
                        {(id) => (
                          <Select id={id} label="Highest close so far" value={input.high ?? 'start'} onChange={(e) => set('high', e.target.value as HighKind)}>
                            <option value="start">Since the start</option>
                            <option value="rolling">252 trading days</option>
                          </Select>
                        )}
                      </Field>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </form>
      </SettingsPanel>

      {result.ok ? (
        <Results output={result.output} compact={compact} first={first} last={last} planText={outsideLine ? line : null} note={noteSlot} chart={chartChoice} onChart={setChartChoice} legends={legends} onLegends={(which, s) => setLegends((cur) => ({ ...cur, [which]: s }))} />
      ) : (
        <>
          <p className="problem" role="alert" data-testid="sim-message">
            {result.message}
          </p>
          <LimitsLine />
          {noteSlot}
          <div className="stack-group">
            <h3 className="group-title">About these results</h3>
            <div className="stack">
              <LimitsDisclosure />
              <HowItWorks first={first} last={last} plan={plan} />
            </div>
          </div>
        </>
      )}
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

/** The long explanations, moved here from the top of the screen word for word. The sentence about buying dips follows the chosen plan. */
function HowItWorks({ first, last, plan }: { first: string; last: string; plan: DipPlan }) {
  return (
    <Disclosure summary="Learn more: how it works" className="how">
      <p className="explain">
        What if you had put the same money into the S&P 500 in three different ways, starting on a past date? All three accounts start with
        the same amount of RMB. Prices are in US dollars and are converted at the exchange rate of each day.
      </p>
      <p className="hint" data-testid="sim-range">
        The data runs from {first} to {last}. The start date is moved to the first trading day on or after it. A dip is measured on the
        price-only index, whichever index you pick.{' '}
        {plan === 'simple'
          ? "Buying dips: one part is bought when the index closes a dip size below its highest close so far (counted from the start day), the next part at twice that fall, and so on; each purchase is made at the next trading day's close."
          : "Buying dips, Tiers plan: the share bought on the start day is the chosen percentage of the starting RMB amount, rounded down to a cent, and is bought at that day's close. The rest, the dip money, is cut into 100 parts of equal size in whole cents, the last dip part takes the remainder, and each tier owns as many parts as its share. An available tier signals when the close reaches its level. If there is a next trading day, it buys as many of its allotted parts as remain. Each day's close is compared with the highest earlier close in the window; a close above every earlier close in the window is a new high: with \"Buy again\" every tier can then buy again from the money that is left, with \"Buy once\" each tier buys at most once. The high is the highest close so far in the window, which is either everything since the start day, or the last 252 trading days (today and at most 251 earlier closes, never before the start day). The high never uses a later price. A signal on the last day buys nothing, and a tier reached when no money is left buys nothing; both are recorded under \"Tier signals\"."}
      </p>
      <div className="hint" data-testid="what-plan-knows">
        <p>
          <strong>What the plan knows, and when.</strong> The high shown is the highest close in the selected window through today; it never uses a later price. The plan
          looks once per trading day, after the US market has closed. If dip money remains and there is another trading day, the signal fixes
          the RMB amount that evening. At the next trading close, the selected index level and that day's exchange rate determine how many units it buys. The page has one price per day, so it cannot show
          what a buyer watching prices during the day, or buying at the next morning's opening price, would have got.
        </p>
        <p>
          Example: suppose 5% is the first available tier, dip money remains, tomorrow is another trading day, and the high so far is 100. The 5% level signals only if a day closes at 95 or lower.
          Touching 94 at noon and closing at 97 gives no 5% signal. Closing at 94 fixes the amount that evening; the next trading day's close decides the price paid.
        </p>
      </div>
      <p className="hint">Markers sit on a line where that account bought; hover one for the amounts. A line with more than 24 purchase dates (usually dollar-cost averaging) has no markers, so its pattern stays clear: every purchase is listed under "Purchases". The three lines start at the same amount.</p>
    </Disclosure>
  )
}

/** The tier list: one row per tier (fall and share, both in percent), buttons to fill, add and remove, and the running total of the shares. */
function TierEditor({ rows, onChange }: { rows: TierRow[]; onChange: (rows: TierRow[]) => void }) {
  const total = shareTotal(rows)
  // Each row has its own id that stays with it, so removing a middle row never hands its text or focus to its neighbour.
  const nextId = useRef(0)
  const newId = () => nextId.current++
  const ids = useRef<number[]>([])
  if (ids.current.length !== rows.length) ids.current = rows.map(newId)
  const fallBoxes = useRef(new Map<number, HTMLInputElement>())
  const addButton = useRef<HTMLButtonElement>(null)
  // Where the focus goes after the next render: a row id, or the Add button.
  const focusNext = useRef<number | 'add' | null>(null)
  useEffect(() => {
    const target = focusNext.current
    if (target === null) return
    focusNext.current = null
    if (target === 'add') addButton.current?.focus()
    else fallBoxes.current.get(target)?.focus()
  })
  const edit = (i: number, key: keyof TierRow, value: string) => onChange(rows.map((r, k) => (k === i ? { ...r, [key]: value } : r)))
  const fill = (preset: readonly TierRow[]) => {
    ids.current = preset.map(newId)
    onChange(preset.map((r) => ({ ...r })))
  }
  const add = () => {
    const id = newId()
    ids.current = [...ids.current, id]
    focusNext.current = id
    onChange([...rows, newTierRow(rows)])
  }
  const remove = (i: number) => {
    const left = ids.current.filter((_, k) => k !== i)
    ids.current = left
    // The row that moves up into this place, else the one before it; with none left, the Add button.
    focusNext.current = left.length === 0 ? 'add' : left[Math.min(i, left.length - 1)]
    onChange(rows.filter((_, k) => k !== i))
  }
  return (
    <div className="tier-editor" role="group" aria-label="Tiers">
      <div className="tier-fill">
        <button type="button" onClick={() => fill(TIER_PRESETS.equal)}>
          Fill: Equal
        </button>
        <button type="button" onClick={() => fill(TIER_PRESETS.growing)}>
          Fill: Growing
        </button>
      </div>
      <div className="tier-row tier-head" aria-hidden="true">
        <span />
        <span>Fall (%)</span>
        <span>Share (%)</span>
        <span />
      </div>
      {rows.map((r, i) => {
        const id = ids.current[i]
        return (
          <div className="tier-row" key={id} data-testid="tier-row">
            <span className="tier-no" aria-hidden="true">
              {i + 1}
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`Tier ${i + 1} fall (%)`}
              value={r.fall}
              ref={(el) => {
                if (el) fallBoxes.current.set(id, el)
                else fallBoxes.current.delete(id)
              }}
              onChange={(e) => edit(i, 'fall', e.target.value)}
            />
            <input type="text" inputMode="numeric" aria-label={`Tier ${i + 1} share (%)`} value={r.share} onChange={(e) => edit(i, 'share', e.target.value)} />
            <button type="button" className="tier-remove" aria-label={`Remove tier ${i + 1}`} onClick={() => remove(i)}>
              ×
            </button>
          </div>
        )
      })}
      <p className="tier-total" role="status" data-testid="tier-total">
        {total === null ? 'Shares: fill in every box with a number.' : total === 100 ? 'Shares add up to 100%.' : `Shares add up to ${total}%; they must add up to 100%.`}
      </p>
      <button type="button" className="tier-add" ref={addButton} disabled={!canAddTier(rows)} onClick={add}>
        Add a tier
      </button>
    </div>
  )
}

/** A short line sample of the pattern each strategy's line has in the chart, so the cards and the lines can be matched without colour. */
function Swatch({ index }: { index: number }) {
  const scheme = useScheme()
  return (
    <svg className="swatch" width="28" height="8" viewBox="0 0 28 8" aria-hidden="true" focusable="false">
      <line x1="1" y1="4" x2="27" y2="4" stroke={PALETTES[scheme].lines[index]} strokeWidth="2" strokeDasharray={LINE_DASHES[index]} />
    </svg>
  )
}

/** The title of the results, above the settings: amount, dates and index, and the market day the results run to. */
function ResultHead({ output }: { output: SimOutput }) {
  const levelName = output.mode === 'total' ? 'dividends reinvested' : 'price only'
  return (
    <div className="result-head">
      <h3 className="result-title" data-testid="sim-period">
        {formatRmb(output.amount)} from {output.startDay} to {output.endDay} ({INDEX_MODES.find((m) => m.id === output.mode)!.label})
      </h3>
      <p className="result-sub" data-testid="sim-asof">
        Results run to the US market close of {formatDay(output.endDay)}, not live · {levelName}
      </p>
    </div>
  )
}

export type ChartChoice = 'value' | 'falls' | 'cash'
const CHART_CHOICES: { value: ChartChoice; label: string }[] = [
  { value: 'value', label: 'Account value' },
  { value: 'falls', label: 'Falls and tiers' },
  { value: 'cash', label: 'Cash waiting' },
]

function Results({
  output,
  compact,
  first,
  last,
  planText,
  note,
  chart,
  onChart,
  legends,
  onLegends,
}: {
  output: SimOutput
  compact: boolean
  first: string
  last: string
  planText: string | null
  note: ReactNode
  chart: ChartChoice
  onChart: (c: ChartChoice) => void
  legends: { value: LegendSelection; windows: LegendSelection }
  onLegends: (which: 'value' | 'windows', s: LegendSelection) => void
}) {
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
    { label: 'Average share of the account held as cash', value: (r) => formatPct(r.averageCashShare) },
  ]
  return (
    <div data-testid="sim-results">
      {/* On a phone the settings are folded away, so the dip plan is also told here, in one line. */}
      {planText && (
        <p className="plan-line plan-line-results" data-testid="plan-line-results">
          Buying dips: {planText}
        </p>
      )}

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
                  <dd data-testid={`card-${s.key}-final`}>
                    <Money text={formatRmb(r.finalValue)} />
                  </dd>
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

      {/* One chart at a time: the switch says which; each chart keeps its name, its note and (for the falls chart) its key text. */}
      <div className="chart-area" data-testid="chart-area">
        <div className="chart-head">
          <h3 className="chart-title">
            {chart === 'value' ? 'Account value in RMB over time' : chart === 'falls' ? 'Falls from the high so far, and the tiers' : 'Cash waiting'}
          </h3>
          <Segmented<ChartChoice> className="chart-switch" label="Chart" options={CHART_CHOICES} value={chart} onChange={onChart} />
        </div>
        {chart === 'value' && <SimulatorChart output={output} height={compact ? 300 : 380} narrow={compact} selected={legends.value} onLegendChange={(s) => onLegends('value', s)} />}
        {chart === 'falls' && (
          <>
            <FallsChart output={output} height={compact ? 240 : 260} narrow={compact} />
            <p className="hint chart-note">
              Grey line: how far the price-only index closed below its high so far (0% at the top). A day that sets a new high shows 0%. Dashed lines: each tier, with its fall and its share
              of the dip money. Filled dot: a signal on this day led to a purchase at the next trading close. Hollow dot: a signal day that led to
              no purchase. Every signal is written out under "Tier signals".
            </p>
            <p className="hint tier-key" data-testid="tier-key">
              {tierKey(output)}
            </p>
          </>
        )}
        {chart === 'cash' && (
          <>
            <CashChart output={output} height={compact ? 170 : 180} narrow={compact} />
            <p className="hint chart-note">The cash the buying-dips account has not yet spent. The cash left after each single purchase is the last column under "Purchases".</p>
          </>
        )}
      </div>

      {/* The advice note sits directly under the chart area, not at the end of the page. */}
      {note}

      <div className="stack-group">
        <h3 className="group-title">Look closer</h3>
      <div className="stack">
        <Disclosure summary="Compare all figures">
          <TableBox label="Compare all figures table">
          <table className="data" data-testid="sim-table">
            <caption>
              <span>Results at the end of the data ({output.endDay}), in RMB</span>
            </caption>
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
                    <td key={s.key} data-testid={`${s.key}:${row.label}`} className={lossClass(row.value(sim[s.key]))}>
                      <Unit text={row.value(sim[s.key])} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </TableBox>
        </Disclosure>

        <Disclosure summary="Tier signals">
          <SignalsTable output={output} />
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
                  <TableBox tall label={`${s.name} purchases table`} testId={`purchases-table-${s.key}`}>
                    <table className="data">
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Spent (RMB)</th>
                          <th scope="col">Rate (RMB per US dollar)</th>
                          <th scope="col">Index level ({levelName})</th>
                          <th scope="col">Cash left after this purchase (RMB)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {purchases.map((p, i) => (
                          <tr key={`${p.date}-${p.rmb}-${p.indexLevel}-${i}`}>
                            <td>{p.date}</td>
                            <td>
                              <Unit text={formatRmb(p.rmb)} />
                            </td>
                            <td>{p.rate.toFixed(4)}</td>
                            <td>{p.indexLevel.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td>
                              <Unit text={formatRmb(p.cashAfterRmb)} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableBox>
                )}
              </details>
            )
          })}
        </Disclosure>

        <LazyDisclosure summary="The same period with other dip plans" testId="plans-disclosure">
          {() => <OtherPlansTable output={output} note={note} />}
        </LazyDisclosure>

        <LazyDisclosure summary="Other start dates" testId="windows-disclosure">
          {() => <OtherStartDates output={output} note={note} selected={legends.windows} onLegendChange={(s) => onLegends('windows', s)} />}
        </LazyDisclosure>

      </div>
      </div>

      <div className="stack-group">
        <h3 className="group-title">About these results</h3>
      <div className="stack">
        <Disclosure summary="In words">
          <div data-testid="sim-sentences">
            {STRATEGIES.map((s) => (
              <p key={s.key} data-testid={`sentence-${s.key}`}>
                {sentence(s.key, sim[s.key], output)}
              </p>
            ))}
          </div>
        </Disclosure>

        <LimitsDisclosure />

        <HowItWorks first={first} last={last} plan={output.dipPlan} />
      </div>
      </div>
    </div>
  )
}

/** Every signal of the dip plan as a table: the text version of the falls chart. It scrolls inside its own box, which the keyboard can reach. */
function SignalsTable({ output }: { output: SimOutput }) {
  const signals = output.dips.signals
  if (signals.length === 0) return <p data-testid="signals-none">No tier was reached in this period, so there are no signals.</p>
  const number = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (
    <TableBox tall label="Tier signals table" testId="signals-table">
      <table className="data">
        <caption className="sr-only">Every day a tier was reached, on the price-only index</caption>
        <thead>
          <tr>
            <th scope="col">Signal date</th>
            <th scope="col">Tier (fall)</th>
            <th scope="col">The high so far</th>
            <th scope="col">The close</th>
            <th scope="col">The fall</th>
            <th scope="col" className="text">What happened</th>
            <th scope="col">Bought on</th>
            <th scope="col">Spent (RMB)</th>
          </tr>
        </thead>
        <tbody>
          {signals.map((x, i) => (
            <tr key={`${x.signalDate}-${x.tier}-${i}`}>
              <td>{x.signalDate}</td>
              <td>
                {x.tier} ({pctText(x.tierFall)})
              </td>
              <td>{number(x.high)}</td>
              <td>{number(x.close)}</td>
              <td>{(x.fall * 100).toFixed(1)}%</td>
              <td className="text">{OUTCOME_TEXT[x.outcome]}</td>
              <td>{x.purchaseDate ?? 'none'}</td>
              <td>
                <Unit text={formatRmb(x.rmb)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  )
}
