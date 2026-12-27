// Small drawings of the bench. The numbers beside them say the same.
import { fmt, fmtInt } from './shared'

/** The ligated plasmid: the thick arc is the insert, its length the insert's share of the base pairs. */
export function Plasmid({ vector, insert }) {
  const r = 40, around = 2 * Math.PI * r
  const arc = Math.max(3, around * (insert / (vector + insert)))
  const total = vector + insert
  return (
    <svg className="aside ring" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="glass" cx="50" cy="50" r={r} />
      <circle className="arc" cx="50" cy="50" r={r} strokeDasharray={`${arc} ${around}`} transform={`rotate(${-90 - (arc / around) * 180} 50 50)`} />
      <text x="50" y="49">{total < 1e6 ? fmtInt(total) : fmt(total, 3)}</text>
      <text x="50" y="63" className="unit-text">bp</text>
    </svg>
  )
}

/** Style for a table row whose bottom rule shows its share of the whole. */
export const share = (part, whole) => ({ '--share': `${whole > 0 ? Math.max(0, Math.min(1, part / whole)) * 100 : 0}%` })
