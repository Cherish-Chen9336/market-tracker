import { useMemo, useState } from 'react'
import { EChart } from '../charts/EChart.tsx'
import { formatRmb, formatRmbSigned } from '../format.ts'
import { COMPOUND_DEFAULTS, compoundOption, runCompound, type CompoundInputs } from './model.ts'

export const COMPOUND_LIMITS = [
  'The yearly rate is divided by 12 and applied every month; the addition is made at the end of each month.',
  'The rate is the same every month. Real investments do not grow evenly.',
  'No taxes, no fees and no inflation are taken into account.',
  'This is arithmetic on the numbers you typed. It is not a forecast and not advice.',
]

export function CompoundScreen() {
  const [input, setInput] = useState<CompoundInputs>(COMPOUND_DEFAULTS)
  const set = (key: keyof CompoundInputs, value: string) => setInput((cur) => ({ ...cur, [key]: value }))
  const result = useMemo(() => runCompound(input), [input])
  const option = useMemo(() => (result.ok ? compoundOption(result.output) : null), [result])
  const compact = typeof window !== 'undefined' && window.innerWidth < 700
  const yearly = result.ok ? result.output.result.rows.filter((r) => r.month > 0 && r.month % 12 === 0) : []

  return (
    <section className="compound" aria-label="Compound interest">
      <p className="explain">Interest is paid on the interest you already earned. Type four numbers to see how an amount grows. All money is in RMB.</p>
      <form className="inputs" onSubmit={(e) => e.preventDefault()} aria-label="Compound interest settings">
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
      </form>

      {result.ok && option ? (
        <div data-testid="compound-results">
          <table className="results" data-testid="compound-table">
            <caption>
              After {result.output.years} year{result.output.years === 1 ? '' : 's'} at {+(result.output.yearlyRate * 100).toFixed(6)}% a year
            </caption>
            <tbody>
              <tr>
                <th scope="row">Final balance</th>
                <td data-testid="compound-final">{formatRmb(result.output.result.finalBalance)}</td>
              </tr>
              <tr>
                <th scope="row">Money paid in</th>
                <td data-testid="compound-paid">{formatRmb(result.output.result.paidIn)}</td>
              </tr>
              <tr>
                <th scope="row">Interest earned (negative = lost)</th>
                <td data-testid="compound-interest">{formatRmbSigned(result.output.result.interest)}</td>
              </tr>
            </tbody>
          </table>
          <EChart
            option={option}
            height={compact ? 300 : 360}
            testId="compound-chart"
            label="Chart of the balance over the years, split into money paid in and interest earned. The same numbers are in the table below."
          />
          <details>
            <summary>Year by year</summary>
            <div className="scroll">
              <table data-testid="compound-years">
                <thead>
                  <tr>
                    <th scope="col">Year</th>
                    <th scope="col">Paid in</th>
                    <th scope="col">Interest</th>
                    <th scope="col">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {yearly.map((r) => (
                    <tr key={r.month}>
                      <td>{r.month / 12}</td>
                      <td>{formatRmb(r.paidIn)}</td>
                      <td>{formatRmbSigned(r.interest)}</td>
                      <td>{formatRmb(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      ) : (
        !result.ok && (
          <p className="problem" role="alert" data-testid="compound-message">
            {result.message}
          </p>
        )
      )}

      <div className="limits" data-testid="compound-limits">
        <h3>How to read this</h3>
        <ul>
          {COMPOUND_LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}

