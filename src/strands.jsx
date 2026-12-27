// Drawings of sequences: the oligo and what it pairs with, an ORF codon by codon. The text beside them says the same.
import { useWidth } from './charts'
import { reverse, reverseComplement } from './seq'
import { hairpinAt, dimerAt } from './pairing'
import { fmtInt } from './shared'

const CELL = 12.5      // width of a drawn base
const GAP = 24         // between two paired strands
const END = 20         // room for 5′ and 3′
/** Longer oligos are not drawn. */
export const MAX_DRAWN = 60

/** The oligo, base by base; `lit` is a function of the position. */
export function Bases({ seq, lit }) {
  return (
    <div className="bases" aria-hidden="true">
      <span className="end">5′</span>
      {[...seq].map((c, i) => <span key={i} className={`${'GC'.includes(c) ? 'gc' : 'at'}${lit?.(i) ? ' lit' : ''}`}>{c}</span>)}
      <span className="end">3′</span>
    </div>
  )
}

/** A stretch of bases as letters, or as a plain line where letters would be too tight. */
function Stretch({ text, x, y, pitch }) {
  if (!text) return null
  if (pitch < 6.6) return <path className="o-line" d={`M${x} ${y}h${text.length * pitch}`} />
  return [...text].map((c, m) => <text key={m} className="o-free" style={pitch < 8 ? { fontSize: 11 } : undefined} x={x + (m + 0.5) * pitch} y={y + 4}>{c}</text>)
}

function Paired({ top, bottom, x, y, pitch }) {
  return [...top].map((c, m) => {
    const cx = x + (m + 0.5) * pitch
    return (
      <g key={m}>
        <path className="o-bond" d={`M${cx} ${y + 8}v${GAP - 16}`} />
        <text className="o-pair" x={cx} y={y + 4}>{c}</text>
        <text className="o-pair" x={cx} y={y + GAP + 4}>{bottom[m]}</text>
      </g>
    )
  })
}

/** Two oligos side by side, antiparallel, held by their longest matching stretch. */
export function Dimer({ a, b }) {
  const [ref, width] = useWidth()
  const { len, i, j } = dimerAt(a, b)
  const r = reverse(b)
  const left = Math.max(i, j), right = Math.max(a.length - i, r.length - j) - len
  const room = width - 2 * END
  const pitch = Math.min(CELL, room / len)
  const tail = Math.min(pitch, Math.max(1.5, (room - len * pitch) / Math.max(1, left + right)))
  const x = END + left * tail, y = 12
  const far = x + len * pitch
  const row = (s, from, yy, first, last) => (
    <>
      <text className="o-end" x={x - from * tail - 10} y={yy + 4}>{first}</text>
      <Stretch text={s.slice(0, from)} x={x - from * tail} y={yy} pitch={tail} />
      <Stretch text={s.slice(from + len)} x={far} y={yy} pitch={tail} />
      <text className="o-end" x={far + (s.length - from - len) * tail + 10} y={yy + 4}>{last}</text>
    </>
  )
  return (
    <div ref={ref} className="pairing" aria-hidden="true">
      {width > 0 && (
        <svg width={width} height={GAP + 24} viewBox={`0 0 ${width} ${GAP + 24}`} focusable="false">
          <rect className="o-zone" x={x} y="0" width={len * pitch} height={GAP + 24} rx="4" />
          {row(a, i, y, '5′', '3′')}
          {row(r, j, y + GAP, '3′', '5′')}
          <Paired top={a.slice(i, i + len)} bottom={r.slice(j, j + len)} x={x} y={y} pitch={pitch} />
        </svg>
      )}
    </div>
  )
}

/** The oligo folded back on itself at its longest stem, with the loop at the right. */
export function Hairpin({ seq }) {
  const [ref, width] = useWidth()
  const { len, i, j } = hairpinAt(seq)
  const loop = seq.slice(i + len, j - len + 1)
  const after = reverse(seq.slice(j + 1))
  const letters = loop.length <= 18
  // the loop is a circle that opens onto the two strands
  const R = Math.max(GAP / 2 + 4, Math.min(42, ((loop.length + 1) * CELL + GAP) / (2 * Math.PI)))
  const beta = Math.asin(GAP / 2 / R)
  const tails = Math.max(i, after.length)
  const room = width - END - 2 * R - 12
  const pitch = Math.min(CELL, room / len)
  const tail = Math.min(pitch, Math.max(1.5, (room - len * pitch) / Math.max(1, tails)))
  const x = END + tails * tail, far = x + len * pitch
  const height = Math.max(GAP + 24, 2 * R + 20)
  const y = height / 2 - GAP / 2, mid = height / 2
  const cx = far + Math.sqrt(R * R - (GAP / 2) ** 2)
  return (
    <div ref={ref} className="pairing" aria-hidden="true">
      {width > 0 && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} focusable="false">
          <rect className="o-zone" x={x} y={y - 12} width={len * pitch} height={GAP + 24} rx="4" />
          <path className={letters ? 'o-line faint' : 'o-line'} d={`M${far} ${y}A${R} ${R} 0 1 1 ${far} ${y + GAP}`} />
          <text className="o-end" x={x - i * tail - 10} y={y + 4}>5′</text>
          <text className="o-end" x={x - after.length * tail - 10} y={y + GAP + 4}>3′</text>
          <Stretch text={seq.slice(0, i)} x={x - i * tail} y={y} pitch={tail} />
          <Stretch text={after} x={x - after.length * tail} y={y + GAP} pitch={tail} />
          <Paired top={seq.slice(i, i + len)} bottom={reverse(seq.slice(j - len + 1, j + 1))} x={x} y={y} pitch={pitch} />
          {letters && [...loop].map((c, m) => {
            const t = -Math.PI + beta + ((2 * Math.PI - 2 * beta) * (m + 1)) / (loop.length + 1)
            return <text key={m} className="o-free o-loop" x={cx + R * Math.cos(t)} y={mid + R * Math.sin(t) + 4}>{c}</text>
          })}
        </svg>
      )}
    </div>
  )
}

const MAX_CODONS = 400

/** One ORF read out: each amino acid over its codon, the start codon tinted (`hasStart`: not when reading stop to stop) and the stop in the warning colour. */
export function Codons({ orf, seq, at, hasStart }) {
  const rna = /U/i.test(seq) && !/T/i.test(seq)
  const part = seq.slice(orf.start - 1, orf.end)
  const read = (orf.strand === '+' ? part : reverseComplement(part, rna)).toUpperCase()
  const aas = orf.protein + (orf.stop ? '*' : '')
  const shown = aas.slice(0, MAX_CODONS)
  const [a, b] = orf.strand === '+' ? [orf.start, orf.end] : [orf.end, orf.start]
  return (
    <div className="codons-box">
      <p className="codons-head"><strong>Frame {orf.frame}</strong> <span>{fmtInt(at(a))} → {fmtInt(at(b))}</span> <span>{fmtInt(orf.aa)} aa{!orf.stop && ', no stop'}</span></p>
      <div className="codons" tabIndex={0} role="group" aria-label={`Codons of the open reading frame in frame ${orf.frame}`}>
        {[...shown].map((aa, n) => (
          <span key={n} className={`codon${n === 0 && hasStart ? ' first' : ''}${aa === '*' ? ' stop' : ''}`}>
            <b>{aa}</b><span>{read.slice(n * 3, n * 3 + 3)}</span>
            <i>{n === 0 || (n + 1) % 10 === 0 ? n + 1 : ''}</i>
          </span>
        ))}
      </div>
      {aas.length > MAX_CODONS && <p className="field-hint">The first {MAX_CODONS} of {fmtInt(aas.length)} codons.</p>}
    </div>
  )
}
