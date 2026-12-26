import { PALETTES, useScheme } from '../ui/theme.ts'
import { useMemo, type ReactNode } from 'react'
import { lossClass, Unit } from '../ui/Money.tsx'
import { TableBox } from '../ui/TableBox.tsx'
import { EChart, type LegendSelection } from '../charts/EChart.tsx'
import { formatPct, formatPctSigned, formatRmb } from '../format.ts'
import { LINE_DASHES, LINE_PATTERN_NAMES } from './chartOption.ts'
import { LIMITS_LINE, SIGNAL_TIMING_LIMIT } from './limits.ts'
import { STRATEGIES, otherPlans, windowCaption, windowCountSentence, windowsView, type SimOutput, type WindowsView } from './model.ts'
import { windowsLabel, windowsOption } from './windowsChartOption.ts'

/** Table of the nine plans on the one period shown above. It is made only when the disclosure is open (see `LazyDisclosure`). */
/** What must stand wherever results are shown: the advice note and the limits that apply to a comparison of final values with dip signals. */
function BlockLimits({ note }: { note: ReactNode }) {
  return (
    <div data-testid="block-limits">
      <p className="limits-line" data-testid="block-limits-line">
        {LIMITS_LINE}
      </p>
      <p className="hint" data-testid="block-timing-limit">
        {SIGNAL_TIMING_LIMIT}
      </p>
      {note}
    </div>
  )
}

export function OtherPlansTable({ output, note = null }: { output: SimOutput; note?: ReactNode }) {
  const rows = useMemo(() => otherPlans(output), [output])
  return (
    <div data-testid="plans-block">
      <TableBox label="Plans table">
        <table className="data" data-testid="plans-table">
          <caption>
            <span>What each plan did in this one past period. Results depend on the period shown.</span>
          </caption>
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col">Final value</th>
              <th scope="col">Yearly rate</th>
              <th scope="col">Deepest fall</th>
              <th scope="col">Average share held as cash</th>
              <th scope="col">Cash left</th>
              <th scope="col">Purchases</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, row }) => (
              <tr key={key} data-testid={`plan-${key}`}>
                <th scope="row">{label}</th>
                {row.result ? (
                  <>
                    <td>
                      <Unit text={formatRmb(row.result.finalValue)} />
                    </td>
                    <td className={row.result.yearlyRate === null ? undefined : lossClass(formatPctSigned(row.result.yearlyRate))}>{row.result.yearlyRate === null ? 'n/a' : formatPctSigned(row.result.yearlyRate)}</td>
                    <td>{formatPct(row.result.deepestFall)}</td>
                    <td>{formatPct(row.result.averageCashShare)}</td>
                    <td>
                      <Unit text={formatRmb(row.result.cashLeft)} />
                    </td>
                    <td>{row.result.purchases.filter((p) => p.rmb > 0).length}</td>
                  </>
                ) : (
                  <td colSpan={6} className="plan-message">
                    Not run: {row.message}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableBox>
      <p className="hint">
        All rows use the amount, start date and index above, and the high as set. Equal tiers: falls of 5, 10, 15, 20 and 30%, 20% of the dip money each. Growing tiers:
        the same falls, shares of 10, 15, 20, 25 and 30%. The preset dip plans start with 0% invested, except the final preset, which starts with 50%. The rows are always in this
        order. Limits: no taxes, fees or inflation, waiting cash earns nothing, reference exchange rates, a hypothetical index investment.
      </p>
      <BlockLimits note={note} />
    </div>
  )
}

/** "Other start dates": the screen's settings run over five-year windows. Made only when the disclosure is open. */
export function OtherStartDates({ output, note = null, selected, onLegendChange }: { output: SimOutput; note?: ReactNode; selected?: LegendSelection; onLegendChange?: (s: LegendSelection) => void }) {
  const result = useMemo(() => windowsView(output), [output])
  if (!result.ok) {
    return (
      <p data-testid="windows-message" role="status">
        {result.message}
      </p>
    )
  }
  return <WindowsBody view={result.view} output={output} note={note} selected={selected} onLegendChange={onLegendChange} />
}

function WindowsBody({ view, output, note, selected, onLegendChange }: { view: WindowsView; output: SimOutput; note: ReactNode; selected?: LegendSelection; onLegendChange?: (s: LegendSelection) => void }) {
  const scheme = useScheme()
  const option = useMemo(() => windowsOption(view, scheme, selected), [view, scheme, selected])
  const s = view.summary
  const spreadRows = [
    { key: 'lumpSum' as const, below: null },
    { key: 'dollarCostAveraging' as const, below: s.dollarCostAveragingBelowLumpSum },
    { key: 'buyDips' as const, below: s.buyDipsBelowLumpSum },
  ]
  return (
    <div data-testid="windows-block">
      <p className="explain" data-testid="windows-intro">
        The settings on this screen (amount, index, monthly buying and the dip plan) run again over {view.years}-year windows. One window starts on the first trading day in the data of each
        calendar month for which {view.years} years fit in the data (the first is {view.rows[0].span.startDate}), {s.count === 1 ? '1 window' : `${s.count} windows`} here. All three strategies use the same start and the same end in each window.
      </p>
      <p className="hint" data-testid="windows-caption">
        {windowCaption(view)}
      </p>
      <TableBox label="Summary table">
        <table className="data" data-testid="windows-summary">
          <caption>
            <span>
              Final value in RMB over {s.count === 1 ? '1 window' : `${s.count} windows`} of {view.years} years
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col">&nbsp;</th>
              <th scope="col">Lowest</th>
              <th scope="col">Middle (median)</th>
              <th scope="col">Highest</th>
              <th scope="col">Windows ending below lump sum</th>
            </tr>
          </thead>
          <tbody>
            {spreadRows.map((r, i) => (
              <tr key={r.key} data-testid={`windows-${r.key}`}>
                <th scope="row">{STRATEGIES[i].name}</th>
                <td>
                  <Unit text={formatRmb(s[r.key].lowest)} />
                </td>
                <td>
                  <Unit text={formatRmb(s[r.key].median)} />
                </td>
                <td>
                  <Unit text={formatRmb(s[r.key].highest)} />
                </td>
                <td>{r.below === null ? '—' : `${r.below} of ${s.count}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableBox>
      <p data-testid="windows-count">{windowCountSentence(view)}</p>

      <h4 className="chart-title">Final value by start date</h4>
      <EChart option={option} height={300} testId="windows-chart" label={windowsLabel(view)} onLegendChange={onLegendChange} />
      <p className="hint chart-note">
        Each point is one window, placed at its start date. The lines use the same patterns as the main chart:{' '}
        {STRATEGIES.map((st, i) => (
          <span key={st.key}>
            {i > 0 ? ', ' : ''}
            <svg className="swatch" width="28" height="8" viewBox="0 0 28 8" aria-hidden="true" focusable="false">
              <line x1="1" y1="4" x2="27" y2="4" stroke={PALETTES[scheme].lines[i]} strokeWidth="2" strokeDasharray={LINE_DASHES[i]} />
            </svg>{' '}
            {st.name.toLowerCase()} ({LINE_PATTERN_NAMES[i]})
          </span>
        ))}
        .
      </p>

      <TableBox tall label="Every window table" testId="windows-table">
        <table className="data">
          <caption className="sr-only">Every window: start, end and final value of each strategy, in RMB</caption>
          <thead>
            <tr>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              {STRATEGIES.map((st) => (
                <th key={st.key} scope="col">
                  {st.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.span.startDate}>
                <td>{r.span.startDate}</td>
                <td>{r.span.endDate}</td>
                {STRATEGIES.map((st) => (
                  <td key={st.key}>
                    <Unit text={formatRmb(r[st.key].finalValue)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableBox>

      <ul className="hint windows-notes">
        <li>
          Each window is run on the data cut off at its last day: the high so far starts again at the window's first day (it never looks before it, whichever high is chosen), and a dip signal on the window's last day buys nothing.
        </li>
        <li>
          Same limits as above: no taxes, fees or inflation, waiting cash earns nothing, reference exchange rates, a hypothetical index investment. The dip plan
          ({output.dipPlan === 'simple' ? 'Simple' : 'Tiers'}) is tested only on the period of data in this page; a short history contains few large falls.
        </li>
        <li>These are past results for the windows listed. Each row of the table is one start date.</li>
      </ul>
      <BlockLimits note={note} />
    </div>
  )
}
