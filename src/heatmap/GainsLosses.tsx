import type { PeriodKey } from '../../scripts/periods.ts'
import type { SnapshotCompany } from '../../scripts/types.ts'
import { signedPercent } from './colors.ts'
import { largestMoves } from './model.ts'

const colourOf = (change: number | null): string | undefined => (change === null ? undefined : change > 0 ? 'var(--gain)' : change < 0 ? 'var(--loss)' : undefined)

function MoveList({ title, items, period, onPick }: { title: string; items: SnapshotCompany[]; period: PeriodKey; onPick: (c: SnapshotCompany) => void }) {
  return (
    <section className="gl-block" aria-label={title}>
      <p className="gl-title">{title}</p>
      <ul className="gl-list">
        {items.length === 0 && <li className="gl-none">none</li>}
        {items.map((c) => (
          <li key={c.ticker}>
            <button type="button" className="gl-row" onClick={() => onPick(c)}>
              <span className="gl-ticker">{c.ticker}</span> <span className="gl-name">{c.name}</span>{' '}
              <span className="gl-change" style={{ color: colourOf(c.changes[period]) }}>
                {signedPercent(c.changes[period])}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Shown in the details area while nothing is picked: the companies with the largest gains and the largest falls of the selected period,
 * over the whole index. It only picks and orders changes that already exist (see `largestMoves`), and says what happened in a stated period.
 */
export function GainsLosses({
  companies,
  period,
  periodWords,
  count,
  members,
  onPick,
  onBrowse,
}: {
  companies: SnapshotCompany[]
  period: PeriodKey
  periodWords: string
  count: number
  /** The "today's members only" line, on 5Y and 10Y. */
  members: string | null
  onPick: (c: SnapshotCompany) => void
  onBrowse: () => void
}) {
  const { gains, losses, noData } = largestMoves(companies, period, count)
  return (
    // The list changes with the period; it is not announced as a whole each time (the details above it are).
    <div className="gains-losses" aria-live="off" data-testid="gains-losses">
      <MoveList title={`Largest gains · ${periodWords}`} items={gains} period={period} onPick={onPick} />
      <MoveList title={`Largest losses · ${periodWords}`} items={losses} period={period} onPick={onPick} />
      {noData > 0 && (
        <p className="gl-foot" data-testid="gl-nodata">
          {noData} {noData === 1 ? 'company has' : 'companies have'} no data for this period and {noData === 1 ? 'is' : 'are'} left out.
        </p>
      )}
      {members && (
        <p className="gl-foot" data-testid="gl-members">
          {members}
        </p>
      )}
      <button type="button" className="gl-browse" onClick={onBrowse} data-testid="gl-browse">
        Browse all {companies.length} companies <span aria-hidden="true">›</span>
      </button>
    </div>
  )
}
