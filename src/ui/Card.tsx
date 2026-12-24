import type { ReactNode } from 'react'

/** One headline figure: a small label, the figure, and an optional line under it. It only shows what it is given. */
export function Card({ label, value, detail, className = '' }: { label: ReactNode; value: ReactNode; detail?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`.trim()}>
      <div className="card-label">{label}</div>
      <div className="card-value">{value}</div>
      {detail !== undefined && <div className="card-detail">{detail}</div>}
    </div>
  )
}
