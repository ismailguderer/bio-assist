import { useLayoutEffect, useRef, useState } from 'react'
import { niceTicks, linePath, nearestIndex, placeLabels } from './chartmath'
import { dec, group } from './decimal'

/** Width of the element in pixels, kept current. The charts draw at that width so text keeps its size on a phone. */
export function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const set = () => setW(Math.round(el.getBoundingClientRect().width))
    set()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** A collapsible plot. Its content is built only while open, so many records do not each draw a chart. */
export function Plot({ title, defaultOpen = false, children }) {
  // the reader's own choice wins; until then the default decides, so it can change when the number of records does
  const [choice, setChoice] = useState(null)
  const open = choice ?? defaultOpen
  return (
    <details className="seq-details" open={open} onToggle={(e) => { if (e.currentTarget.open !== open) setChoice(e.currentTarget.open) }}>
      <summary>{title}</summary>
      {open && children}
    </details>
  )
}

const M = { l: 46, r: 14, t: 14, b: 38 }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * One or two lines over a shared x axis, with a crosshair that follows the pointer or the arrow keys and a readout
 * under the plot. `series`: [{ name, cls: 's1' | 's2', points: [{ x, y }] }]; every series shares the x values of the
 * first. `yDomain` fixes the y range; `hlines` and `vlines` mark reference values.
 */
export function LineChart({
  label, series, xDomain, yDomain, xLabel, yLabel, fmtX = (v) => group(v), fmtY = (v) => dec(Math.round(v * 10) / 10),
  fmtRead = fmtY, describeX, hlines = [], vlines = [], height = 200,
}) {
  const [ref, width] = useWidth()
  const [idx, setIdx] = useState(null)
  const [kb, setKb] = useState(false) // arrow keys in use: only then does the readout announce itself
  const base = series[0].points
  const xs = base.map((p) => p.x)
  const W = Math.max(width, 240)
  const iw = W - M.l - M.r
  const ih = height - M.t - M.b

  let [x0, x1] = xDomain ?? [xs[0], xs[xs.length - 1]]
  if (!(x1 > x0)) { x0 -= 1; x1 += 1 }
  let ymin = Infinity, ymax = -Infinity
  for (const s of series) for (const p of s.points) { const v = num(p.y); if (v !== null) { if (v < ymin) ymin = v; if (v > ymax) ymax = v } }
  for (const h of hlines) { if (h.y < ymin) ymin = h.y; if (h.y > ymax) ymax = h.y }
  const yAxis = yDomain
    ? { ...niceTicks(yDomain[0], yDomain[1], 4, true), lo: yDomain[0], hi: yDomain[1] }
    : niceTicks(ymin === Infinity ? 0 : ymin, ymax === -Infinity ? 1 : ymax, 4)
  const { lo: y0, hi: y1 } = yAxis
  const sx = (x) => M.l + ((x - x0) / (x1 - x0)) * iw
  const sy = (y) => M.t + (1 - (y - y0) / (y1 - y0)) * ih
  const xTicks = niceTicks(x0, x1, Math.max(2, Math.floor(iw / 60)), true, true).ticks
  const lastY = num(base[base.length - 1]?.y)
  const endHigh = lastY !== null && sy(lastY) < M.t + ih / 2 // the right end of the data is in the top half
  const spots = placeLabels(vlines.map((v) => ({ x: sx(v.x), label: v.label })), M.l, M.l + iw)

  const pick = (e) => {
    setKb(false)
    const r = e.currentTarget.getBoundingClientRect()
    setIdx(nearestIndex(xs, x0 + ((e.clientX - r.left) / r.width) * (x1 - x0)))
  }
  const key = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key]
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    setKb(true)
    setIdx((i) => (e.key === 'Home' ? 0 : e.key === 'End' ? xs.length - 1 : Math.min(xs.length - 1, Math.max(0, (i ?? 0) + step))))
  }

  const at = idx === null ? null : base[idx]
  return (
    <figure className="chart">
      <div ref={ref}>
        {width > 0 && (
          <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} tabIndex={0}
            onKeyDown={key} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setIdx((i) => i ?? 0) }} onBlur={() => setIdx(null)}>
            {yAxis.ticks.map((t) => (
              <g key={`y${t}`}>
                <line className="chart-grid" x1={M.l} x2={M.l + iw} y1={sy(t)} y2={sy(t)} />
                <text className="chart-tick" x={M.l - 6} y={sy(t) + 4} textAnchor="end">{fmtY(t)}</text>
              </g>
            ))}
            <line className="chart-axis" x1={M.l} x2={M.l + iw} y1={M.t + ih} y2={M.t + ih} />
            {xTicks.map((t) => (
              <text key={`x${t}`} className="chart-tick" x={sx(t)} y={M.t + ih + 16} textAnchor="middle">{fmtX(t)}</text>
            ))}
            {xLabel && <text className="chart-title" x={M.l + iw / 2} y={height - 4} textAnchor="middle">{xLabel}</text>}
            {yLabel && <text className="chart-title" transform={`translate(12 ${M.t + ih / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>}

            {hlines.map((h, k) => {
              // the label sits in the top right corner, or the bottom right when the data ends in the top half, so it stays off the line
              const labelled = hlines.slice(0, k).filter((o) => o.label).length
              return (
                <g key={`h${h.y}`}>
                  <line className="chart-ref" x1={M.l} x2={M.l + iw} y1={sy(h.y)} y2={sy(h.y)} />
                  {h.label && <text className="chart-reflabel chart-halo" x={M.l + iw - 4} y={endHigh ? M.t + ih - 6 - labelled * 13 : M.t + 11 + labelled * 13} textAnchor="end">{h.label}</text>}
                </g>
              )
            })}
            {vlines.map((v, k) => {
              const x = sx(v.x)
              const { left, row } = spots[k]
              return (
                <g key={`v${v.x}${v.label}`}>
                  <line className="chart-ref" x1={x} x2={x} y1={M.t} y2={M.t + ih} />
                  {v.label && <text className="chart-reflabel" x={x + (left ? -5 : 5)} y={M.t + 11 + row * 13} textAnchor={left ? 'end' : 'start'}>{v.label}</text>}
                </g>
              )
            })}

            {series.map((s) => (
              s.points.length === 1
                ? <circle key={s.name} className={`chart-dot ${s.cls}`} cx={sx(s.points[0].x)} cy={sy(s.points[0].y)} r={4} />
                : <path key={s.name} className={`chart-line ${s.cls}`} d={linePath(s.points.map((p) => [sx(p.x), num(p.y) === null ? null : sy(p.y)]))} />
            ))}

            {at && (
              <g>
                <line className="chart-cross" x1={sx(at.x)} x2={sx(at.x)} y1={M.t} y2={M.t + ih} />
                {series.map((s) => num(s.points[idx].y) !== null && (
                  <circle key={s.name} className={`chart-mark ${s.cls}`} cx={sx(s.points[idx].x)} cy={sy(s.points[idx].y)} r={5} />
                ))}
              </g>
            )}
            <rect className="chart-hit" x={M.l} y={M.t} width={iw} height={ih} onPointerMove={pick} onPointerDown={pick} onPointerLeave={(e) => { if (e.pointerType !== 'touch') setIdx(null) }} />
          </svg>
        )}
      </div>
      {series.length > 1 && (
        <ul className="chart-legend">
          {series.map((s) => <li key={s.name}><span className={`chart-key ${s.cls}`} aria-hidden="true" />{s.name}</li>)}
        </ul>
      )}
      <figcaption className="chart-readout" aria-live={kb ? 'polite' : 'off'}>
        {at ? (
          <>
            <span>{describeX ? describeX(at) : `${xLabel ?? 'x'} ${fmtX(at.x)}`}</span>
            {series.map((s) => (
              <span key={s.name}>
                <strong>{num(s.points[idx].y) === null ? 'no data' : fmtRead(s.points[idx].y)}</strong> <span className="chart-readname">{s.name}</span>
              </span>
            ))}
          </>
        ) : <span className="chart-readname">Hover or touch the chart to read values.</span>}
      </figcaption>
    </figure>
  )
}

const LANES = ['+1', '+2', '+3', '-1', '-2', '-3']
const LANE_H = 16, LANE_GAP = 4, GROUP_GAP = 10
const OM = { l: 34, r: 14, t: 8, b: 26 }

/**
 * The six reading frames as lanes along the sequence, each ORF a bar. `orfs` come from findOrfs and `at` turns their
 * coordinates into those of the pasted sequence (the same ones the table shows). `unknown`: runs of N and gaps, drawn
 * over the lane tracks and under the bars. Bars with a stop codon are solid, those that run off the end are outlined.
 */
export function OrfMap({ total, orfs, at = (p) => p, unknown = [], label, picked = null, onPick, shared }) {
  const [ref, width] = useWidth()
  const own = useState(null)
  const [hot, setHot] = shared ?? own // `shared`: the table beside the map lights the same ORF
  const [kb, setKb] = useState(false) // arrow keys in use: only then does the readout announce itself
  const W = Math.max(width, 240)
  const iw = W - OM.l - OM.r
  const laneY = (i) => OM.t + i * (LANE_H + LANE_GAP) + (i >= 3 ? GROUP_GAP - LANE_GAP : 0)
  const plotBottom = laneY(5) + LANE_H
  const height = plotBottom + OM.b
  const sx = (p) => OM.l + ((p - 1) / Math.max(1, total)) * iw
  const xTicks = niceTicks(1, total, Math.max(2, Math.floor(iw / 60)), true, true).ticks
  const cur = orfs.includes(hot) ? hot : null // the list may change under the pointer
  // the keyboard walks the bars from the left end of the sequence to the right, longer first where two start together
  const sorted = [...orfs].sort((p, q) => at(p.start) - at(q.start) || q.aa - p.aa)
  // a bar with a point at the end where reading stops
  const bar = (o) => {
    const x = sx(at(o.start)), w = Math.max(3, sx(at(o.end) + 1) - x), y = laneY(LANES.indexOf(o.frame)), t = Math.min(7, w * 0.6)
    return o.strand === '+'
      ? `M${x} ${y}H${x + w - t}L${x + w} ${y + LANE_H / 2}L${x + w - t} ${y + LANE_H}H${x}Z`
      : `M${x + w} ${y}H${x + t}L${x} ${y + LANE_H / 2}L${x + t} ${y + LANE_H}H${x + w}Z`
  }
  const key = (e) => {
    if (onPick && cur && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(cur); return }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || sorted.length === 0) return
    e.preventDefault()
    setKb(true)
    const i = sorted.indexOf(cur)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? sorted.length - 1
      : i < 0 ? 0 : Math.min(sorted.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)))
    setHot(sorted[next])
  }
  return (
    <figure className="chart">
      <div ref={ref}>
        {width > 0 && (
          <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${label}. The arrow keys step through them from left to right.`} tabIndex={0}
            onKeyDown={key} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHot((h) => h ?? sorted[0] ?? null) }} onBlur={() => setHot(null)}>
            {LANES.map((f, i) => (
              <g key={f}>
                <text className="chart-tick" x={OM.l - 6} y={laneY(i) + LANE_H / 2 + 4} textAnchor="end">{f}</text>
                <rect className="chart-lane" x={OM.l} y={laneY(i)} width={iw} height={LANE_H} />
              </g>
            ))}
            {unknown.map((r) => (
              <rect key={`u${r.start}`} className="chart-unknown" x={sx(r.start)} y={OM.t} width={Math.max(1.5, sx(r.end + 1) - sx(r.start))} height={plotBottom - OM.t} />
            ))}
            {orfs.map((o, i) => (
              <path key={i} className={`chart-orf${o.stop ? '' : ' open'}${cur === o ? ' hot' : ''}${picked === o ? ' picked' : ''}`} d={bar(o)} strokeLinejoin="round"
                onClick={onPick && (() => onPick(o))}
                onPointerEnter={() => { setKb(false); setHot(o) }} onPointerLeave={(e) => { if (e.pointerType !== 'touch') setHot(null) }} />
            ))}
            <line className="chart-axis" x1={OM.l} x2={OM.l + iw} y1={plotBottom + 4} y2={plotBottom + 4} />
            {xTicks.map((t) => (
              <text key={t} className="chart-tick" x={sx(t)} y={plotBottom + 18} textAnchor="middle">{group(t)}</text>
            ))}
          </svg>
        )}
      </div>
      <ul className="chart-legend">
        <li><span className="chart-key orf" aria-hidden="true" />ORF with a stop</li>
        <li><span className="chart-key orf open" aria-hidden="true" />ORF with no stop (runs off the end)</li>
        {unknown.length > 0 && <li><span className="chart-key unknown" aria-hidden="true" />Unknown bases (N, gaps)</li>}
      </ul>
      <figcaption className="chart-readout" aria-live={kb ? 'polite' : 'off'}>
        {cur ? (
          <>
            <span><strong>{cur.frame}</strong> {cur.strand === '+' ? `${group(at(cur.start))}–${group(at(cur.end))}` : `complement(${group(at(cur.start))}–${group(at(cur.end))})`}</span>
            <span><strong>{cur.aa}</strong> <span className="chart-readname">aa{!cur.stop && ', no stop'}</span></span>
          </>
        ) : <span className="chart-readname">Hover or touch a bar, or focus the map and use the arrow keys; the table {onPick ? 'below' : 'above'} lists every one.</span>}
      </figcaption>
    </figure>
  )
}
