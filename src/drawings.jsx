import { useId } from 'react'
import { useWidth } from './charts'
import { fmt, fmtVol } from './shared'

/* Drawings of what stands on the bench. They repeat numbers the tools already print, so screen readers skip them. */

const TOP = 24, FLOOR = 144
const HEIGHT = FLOOR - TOP
const share = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0)

/**
 * A straight-walled vessel, so heights are true shares of the volume.
 * `parts`: shares from the bottom up, [{ f, tone: 'stock' | 'rest' }].
 */
export function Vessel({ parts = [] }) {
  const clip = `v${useId().replace(/\W/g, '')}`
  let level = 0
  return (
    <svg className="vessel" viewBox="0 0 64 150" width="64" height="150" aria-hidden="true" focusable="false">
      <clipPath id={clip}><path d={`M8 8V${FLOOR - 8}Q8 ${FLOOR} 16 ${FLOOR}H48Q56 ${FLOOR} 56 ${FLOOR - 8}V8Z`} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        {parts.map((p, i) => {
          const f = Math.min(share(p.f), 1 - level)
          // a share too small to see still gets a visible line
          const h = f > 0 ? Math.max(f * HEIGHT, 1.5) : 0
          level += f
          return <rect key={i} className={`v-${p.tone}`} x="8" width="48" style={{ y: `${FLOOR - level * HEIGHT - (h - f * HEIGHT)}px`, height: `${h}px` }} />
        })}
      </g>
      {[0, 1, 2, 3].map((q) => <path key={q} className="v-mark" d={`M${q % 2 ? 49 : 45} ${TOP + (q * HEIGHT) / 4}H56`} />)}
      <path className="v-wall" d={`M4 8H60M8 8V${FLOOR - 8}Q8 ${FLOOR} 16 ${FLOOR}H48Q56 ${FLOOR} 56 ${FLOOR - 8}V8`} />
    </svg>
  )
}

/** Stock and diluent in one vessel; `f` is the stock's share, null while nothing is calculated. */
export function Mixed({ f }) {
  return <Vessel parts={f === null ? [] : [{ f, tone: 'stock' }, { f: 1 - f, tone: 'rest' }]} />
}

const SLOT = 66          // narrowest place for a tube and its concentration
const RACK_TOP = 40
const TUBE = 'M-13 0V44Q-13 48 -11 52L-4 74Q-3 78 0 78Q3 78 4 74L11 52Q13 48 13 44V0'

/** A dilution series: stock and tubes, paler with each step. Tubes that do not fit give way to a gap before the last one. */
export function Series({ stock, tubes, transfer, hot, onHot }) {
  const [ref, width] = useWidth()
  const clip = `s${useId().replace(/\W/g, '')}`
  const all = [{ conc: stock, n: 0 }, ...tubes.map((t) => ({ conc: t.conc, n: t.tube }))]
  const longest = Math.max(...all.map((t) => fmt(t.conc).length))
  const room = Math.max(4, Math.floor(width / Math.max(SLOT, longest * 7.2)))
  const shown = all.length <= room ? all : [...all.slice(0, room - 2), { gap: true, n: -1 }, all[all.length - 1]]
  const slot = Math.min(150, width / shown.length)
  const cx = (i) => width / 2 + slot * (i + 0.5 - shown.length / 2)
  const last = tubes.length
  return (
    <div ref={ref} className="series" aria-hidden="true">
      {width > 0 && (
        <svg width={width} height="162" viewBox={`0 0 ${width} 162`} focusable="false">
          <clipPath id={clip}><path d={`${TUBE}Z`} /></clipPath>
          {shown.map((t, i) => i > 0 && (
            <g key={`a${t.n}`} className={`s-move${hot === t.n ? ' hot' : ''}`}>
              <path d={`M${cx(i - 1) + 5} ${RACK_TOP - 9}Q${(cx(i - 1) + cx(i)) / 2} ${RACK_TOP - 29} ${cx(i) - 5} ${RACK_TOP - 9}`} />
              <path d={`M${cx(i) - 11.5} ${RACK_TOP - 10}L${cx(i) - 5} ${RACK_TOP - 9}L${cx(i) - 6.5} ${RACK_TOP - 15.5}`} />
            </g>
          ))}
          <text className="s-vol" x={(cx(0) + cx(1)) / 2} y="13">{fmtVol(transfer)} µL</text>
          {shown.map((t, i) => (t.gap
            ? <text key="gap" className="s-gap" x={cx(i)} y={RACK_TOP + 44}>…</text>
            : (
              <g key={t.n} className={`s-tube${hot === t.n ? ' hot' : ''}`} onPointerEnter={() => onHot(t.n)} onPointerLeave={() => onHot(null)}>
                <rect className="s-hit" x={cx(i) - slot / 2} y={RACK_TOP - 8} width={slot} height="130" />
                <g transform={`translate(${cx(i)} ${RACK_TOP})`}>
                  {/* the last tube passes nothing on, so it stands a little fuller */}
                  <g clipPath={`url(#${clip})`}><rect className="s-liquid" x="-13" width="26" y={t.n === 0 ? 10 : t.n === last ? 21 : 26} height="70" style={{ opacity: t.n === 0 ? 1 : 0.08 + 0.72 * (1 - t.n / (last + 1)) }} /></g>
                  <path className="s-wall" d={`M-16 0H16${TUBE}`} />
                </g>
                <text className="s-conc" x={cx(i)} y={RACK_TOP + 98}>{fmt(t.conc)}</text>
                <text className="s-name" x={cx(i)} y={RACK_TOP + 115}>{t.n === 0 ? 'stock' : `tube ${t.n}`}</text>
              </g>
            )))}
        </svg>
      )}
    </div>
  )
}

// large squares of the counting grid in the order they are counted: corners, centre, sides
const ORDER = [0, 2, 6, 8, 4, 1, 3, 5, 7]

/** The nine large squares of a hemocytometer, the counted ones tinted. */
export function CountingGrid({ squares }) {
  const n = squares > 0 ? Math.min(9, Math.round(squares)) : 0
  const S = 36
  const lines = []
  for (let k = 0; k < 9; k++) {
    const x = (k % 3) * S, y = Math.floor(k / 3) * S
    const corner = k % 2 === 0 && k !== 4
    const cuts = corner ? 4 : k === 4 ? 5 : 0
    for (let c = 1; c < cuts; c++) lines.push(`M${x + (c * S) / cuts} ${y}v${S}M${x} ${y + (c * S) / cuts}h${S}`)
  }
  return (
    <svg className="count-grid" viewBox="-1 -1 110 110" width="110" height="110" aria-hidden="true" focusable="false">
      {ORDER.slice(0, n).map((k) => <rect key={k} className="g-on" x={(k % 3) * S} y={Math.floor(k / 3) * S} width={S} height={S} />)}
      <path className="g-fine" d={lines.join('')} />
      <path className="g-line" d="M0 0H108V108H0ZM36 0V108M72 0V108M0 36H108M0 72H108" />
    </svg>
  )
}

const FORMATS = { 6: [2, 3], 12: [3, 4], 24: [4, 6], 48: [6, 8], 96: [8, 12] }

/** The chosen plate with the wells to seed filled in. Clicking a well seeds the plate up to there. */
export function SeedPlate({ size, wells, onPick }) {
  const [rows, cols] = FORMATS[size]
  const W = 240, H = 160
  const pitch = Math.min((W - 24) / cols, (H - 20) / rows)
  const x0 = (W - pitch * cols) / 2, y0 = (H - pitch * rows) / 2
  const used = wells >= 1 ? Math.min(size, Math.ceil(wells)) : 0
  // press and sweep: the plate fills up to the well under the pointer (found by position, as touch keeps its first target)
  const sweep = (e) => {
    const n = Number(document.elementFromPoint(e.clientX, e.clientY)?.dataset.n)
    if (e.buttons & 1 && n && n !== used) onPick(n)
  }
  return (
    <svg onPointerDown={(e) => { e.preventDefault(); sweep(e) }} onPointerMove={sweep} className="seed-plate" viewBox={`-1 -1 ${W + 2} ${H + 2}`} aria-hidden="true" focusable="false">
      <path className="p-edge" d={`M10 0H${W - 6}Q${W} 0 ${W} 6V${H - 6}Q${W} ${H} ${W - 6} ${H}H10L0 ${H - 10}V10Z`} />
      {Array.from({ length: size }, (_, k) => (
        <circle key={k} className={k < used ? 'p-well on' : 'p-well'} cx={x0 + pitch * ((k % cols) + 0.5)} cy={y0 + pitch * (Math.floor(k / cols) + 0.5)} r={pitch * 0.41}
          data-n={k + 1} onClick={() => onPick(k + 1)} />
      ))}
    </svg>
  )
}
