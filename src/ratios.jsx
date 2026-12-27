import { useWidth } from './charts'
import { fmt } from './shared'
import { dec } from './decimal'

/**
 * A purity ratio on a short scale. `ok` is the range the tool accepts without a warning ([from, to], `to` null when
 * there is no upper limit); without it the molecule is unknown and only the reading is drawn.
 */
export function Ratio({ name, value, ok, from = 0, to = 2.6 }) {
  const [ref, width] = useWidth()
  const x = (v) => 7 + ((Math.min(to, Math.max(from, v)) - from) / (to - from)) * (width - 14)
  const bad = ok && (value < ok[0] || (ok[1] !== null && value > ok[1]))
  const limits = ok ? [ok[0], ok[1]].filter((v) => v !== null) : []
  return (
    <div ref={ref} aria-hidden="true">
      {width > 0 && (
        <svg className="ratio" viewBox={`0 0 ${width} 40`} width={width} height="40" focusable="false">
          <text className="r-name" x="0" y="11">{name}</text>
          <rect className="r-track" x="0" y="19" width={width} height="6" rx="3" />
          {ok && <rect className="r-ok" x={x(ok[0])} y="19" width={(ok[1] === null ? width : x(ok[1])) - x(ok[0])} height="6" rx="3" />}
          {limits.map((v) => <text key={v} x={x(v)} y="39" textAnchor="middle">{dec(fmt(v, 2))}</text>)}
          <circle className={bad ? 'r-mark out' : 'r-mark'} cx={x(value)} cy="22" r="6.5" />
        </svg>
      )}
    </div>
  )
}
