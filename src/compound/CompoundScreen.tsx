import { useMemo, useState, type ReactNode } from 'react'
import { EChart, type LegendSelection } from '../charts/EChart.tsx'
import { formatRmb, formatRmbSigned } from '../format.ts'
import { Card } from '../ui/Card.tsx'
import { lossClass, Money, Unit } from '../ui/Money.tsx'
import { TableBox } from '../ui/TableBox.tsx'
import { Disclosure } from '../ui/Disclosure.tsx'
import { SettingsPanel } from '../ui/SettingsPanel.tsx'
import { useCompact } from '../ui/useCompact.ts'
import { useScheme } from '../ui/theme.ts'
import { COMPOUND_DEFAULTS, compoundOption, runCompound, yearRows, type CompoundInputs } from './model.ts'

export const COMPOUND_LIMITS = [
  'The yearly rate is divided by 12 and applied every month; the addition is made at the end of each month.',
  'The rate is the same every month. Real investments do not grow evenly.',
  'No taxes, no fees and no inflation are taken into account.',
  'This is arithmetic on the numbers you typed. It is not a forecast and not advice.',
]

export const COMPOUND_CHART_LABEL =
  'Line chart of the money paid in, the balance and the interest (a loss when it is below zero) month by month over the years. The table below lists the end of each year and of the final part-year, not every month.'

/** The complete list of limits on one line, kept in sight directly under the cards. The full sentences are in "Learn more: how to read this". */
export const COMPOUND_LIMITS_LINE = 'Same rate every month · no taxes, fees or inflation · arithmetic on the numbers typed, not a forecast.'

export function CompoundScreen({ noteSlot = null }: { noteSlot?: ReactNode }) {
  const [input, setInput] = useState<CompoundInputs>(COMPOUND_DEFAULTS)
  const set = (key: keyof CompoundInputs, value: string) => setInput((cur) => ({ ...cur, [key]: value }))
  const result = useMemo(() => runCompound(input), [input])
  const scheme = useScheme()
  // Lines the reader hid in the chart's key stay hidden when the chart is drawn again (new numbers, or the device changes its look).
  const [legend, setLegend] = useState<LegendSelection>({})
  const option = useMemo(() => (result.ok ? compoundOption(result.output, scheme, legend) : null), [result, scheme, legend])
  const compact = useCompact()
  const yearly = result.ok ? yearRows(result.output) : []

  const limitsLine = (
    <p className="limits-line" data-testid="compound-limits-line">
      {COMPOUND_LIMITS_LINE}
    </p>
  )
  const howToRead = (
    <Disclosure summary="Learn more: how to read this">
      <p className="explain">Interest is paid on the interest you already earned. Type four numbers to see how an amount grows. All money is in RMB.</p>
      <div data-testid="compound-limits">
        <ul>
          {COMPOUND_LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </Disclosure>
  )

  return (
    <section className="compound screen-stack" aria-label="Compound interest">
      <SettingsPanel brief={`${input.start.trim()} RMB start · ${input.monthly.trim()} a month · ${input.ratePercent.trim()}% · ${input.years.trim()} years`}>
        <form className="inputs" onSubmit={(e) => e.preventDefault()} aria-label="Compound interest settings">
          <div className="field-row">
            <label>
              Start amount (RMB)
              <input type="text" inputMode="decimal" value={input.start} onChange={(e) => set('start', e.target.value)} />
            </label>
            <label>
              Monthly addition (RMB)
              <input type="text" inputMode="decimal" value={input.monthly} onChange={(e) => set('monthly', e.target.value)} />
            </label>
            <label>
              Yearly rate (%, can be negative)
              <input type="text" inputMode="decimal" value={input.ratePercent} onChange={(e) => set('ratePercent', e.target.value)} />
            </label>
            <label>
              Years
              <input type="text" inputMode="decimal" value={input.years} onChange={(e) => set('years', e.target.value)} />
            </label>
          </div>
        </form>
      </SettingsPanel>

      {result.ok && option ? (
          <div data-testid="compound-results">
            <h3 className="result-title" data-testid="compound-heading">
              After {result.output.years} year{result.output.years === 1 ? '' : 's'} at {+(result.output.yearlyRate * 100).toFixed(6)}% a year
            </h3>
            <div className="cards" data-testid="compound-cards">
              <Card label="Final balance" value={<span data-testid="compound-final"><Money text={formatRmb(result.output.result.finalBalance)} /></span>} />
              <Card label="Money paid in" value={<span data-testid="compound-paid"><Money text={formatRmb(result.output.result.paidIn)} /></span>} />
              <Card
                label="Interest earned (negative = lost)"
                value={<span data-testid="compound-interest"><Money text={formatRmbSigned(result.output.result.interest)} /></span>}
              />
            </div>
            {limitsLine}
            <h3 className="chart-title">Money paid in, balance and interest over the years</h3>
            <EChart option={option} height={compact ? 300 : 360} testId="compound-chart" label={COMPOUND_CHART_LABEL} onLegendChange={setLegend} />
            {/* The screen's own note sits directly under its chart. */}
            {noteSlot}
            <div className="stack">
              <Disclosure
                summary="Year by year"
                openOnly={
                  <div data-testid="compound-years-block">
                    <p className="limits-line" data-testid="compound-years-limits">
                      {COMPOUND_LIMITS_LINE}
                    </p>
                    {noteSlot}
                  </div>
                }
              >
                <TableBox tall label="Year by year table">
                  <table className="data" data-testid="compound-years">
                    <thead>
                      <tr>
                        <th scope="col">Year</th>
                        <th scope="col">Paid in</th>
                        <th scope="col">Interest</th>
                        <th scope="col">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yearly.map(({ label, row }) => (
                        <tr key={row.month}>
                          <td>{label}</td>
                          <td>
                            <Unit text={formatRmb(row.paidIn)} />
                          </td>
                          <td className={lossClass(formatRmbSigned(row.interest))}>
                            <Unit text={formatRmbSigned(row.interest)} />
                          </td>
                          <td>
                            <Unit text={formatRmb(row.balance)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableBox>
              </Disclosure>
              {howToRead}
            </div>
          </div>
        ) : (
          !result.ok && (
            <>
              <p className="problem" role="alert" data-testid="compound-message">
                {result.message}
              </p>
              {limitsLine}
              {noteSlot}
              <div className="stack">{howToRead}</div>
            </>
          )
        )}
    </section>
  )
}
