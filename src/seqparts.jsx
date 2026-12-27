import { useMemo } from 'react'
import { CopyButton, Msg, useToolLink, shareQuery, fmt } from './shared'
import { parseRecords, wrap, qualityStats, qualitySeries, unknownRuns, maskLowQuality, phredOffset } from './seq'
import { Plot, LineChart } from './charts'
import { dec, group } from './decimal'

/** Past this many characters the tools stop instead of freezing the tab. */
export const MAX_CHARS = 1_000_000
/** Records shown at once. */
export const MAX_RECORDS = 50
/** With this many records or fewer every plot starts open; with more, none do, so a long list is not one chart after another. */
export const OPEN_PLOTS = 10
/** Longest text that still travels in a link to another tool. */
const LINK_CHARS = 3000

/**
 * FASTQ, FASTA or bare sequence -> { records, hidden, total, tooLong }.
 * `gaps` for nucleotide tools: 'n' turns - and . into N (every position stays), 'remove' drops them, 'keep' leaves them as pasted; null leaves the
 * sequence alone (protein). Each record then carries `unknown` (stretches of N and gaps, found before any change)
 * and, for FASTQ, `quality` (read length, mean Q, share of bases at Q10 or better).
 * `minQ` (FASTQ only) turns bases below that quality into N before anything else; the record then has `masked`.
 * `phred` is '33', '64' or 'auto' (judged from the file, which can misread short reads of uniformly high quality).
 */
export function useRecords(text, gaps = null, minQ = null, phred = 'auto') {
  return useMemo(() => {
    const all = parseRecords(text)
    // one encoding for the whole file
    const offset = phred === '33' ? 33 : phred === '64' ? 64 : phredOffset(all.map((r) => r.qual))
    const total = all.reduce((n, r) => n + r.seq.length, 0)
    // statistics only for the records that are shown
    const records = all.slice(0, MAX_RECORDS).map((r) => {
      const out = { ...r, quality: qualityStats(r.qual, offset), originalLength: r.seq.length, phredForced: phred !== 'auto' }
      // a character outside the encoding (below the offset, or above Q93) makes the string unreadable: say so, and do not
      // mask on it, since every base would look like Q0
      if (r.qual && !out.quality && !r.qualError) out.qualError = `Some quality characters are outside the Phred+${offset} range. Try the other encoding.`
      let seq = r.seq
      const unmasked = r.seq
      if (minQ && r.qual && out.quality) {
        const m = maskLowQuality(seq, r.qual, minQ, offset)
        seq = m.seq
        out.masked = m.masked
        out.maskQ = minQ
      }
      out.typeSeq = seq // with gaps as written: the type is judged on this, so gaps never look like N
      if (gaps) {
        // masked bases keep their place, so only the Ns and gaps that were pasted can move a frame
        out.unknown = unknownRuns(unmasked)
        out.seq = gaps === 'remove' ? seq.replace(/[-.]/g, '') : gaps === 'keep' ? seq : seq.replace(/[-.]/g, 'N')
        if (gaps === 'remove' && out.seq.length !== seq.length) {
          // where each kept base sits in the pasted record, for positions reported back to the user
          out.keep = []
          for (let k = 0; k < seq.length; k++) if (seq[k] !== '-' && seq[k] !== '.') out.keep.push(k)
        }
      } else out.seq = seq
      return out
    })
    return { records, hidden: Math.max(0, all.length - MAX_RECORDS), total, tooLong: total > MAX_CHARS }
  }, [text, gaps, minQ, phred])
}

const FIELD_LABELS = {
  runid: 'Run', read: 'Read number', rn: 'Read number', ch: 'Channel', start_time: 'Start time', st: 'Start time',
  flow_cell_id: 'Flow cell', sample_id: 'Sample', barcode: 'Barcode', BC: 'Barcode', parent_read_id: 'Parent read',
  protocol_group_id: 'Protocol group', basecall_model_version_id: 'Basecall model', model_version_id: 'Basecall model',
  qs: 'Mean Q (basecaller)', du: 'Duration (s)', ns: 'Samples', mx: 'Mux', fn: 'Source file',
}

const pctOf = (n, total) => (total ? `${fmt((n / total) * 100, 2)}%` : '0%')

/** Quality along one read. A long read is shown as the mean and lowest Q of each stretch. */
function QualityChart({ r }) {
  const data = useMemo(() => qualitySeries(r.qual, r.quality.offset), [r.qual, r.quality.offset])
  if (!data) return null
  const { points, binSize } = data
  const binned = binSize > 1
  const series = binned
    ? [
      { name: 'Mean Q', cls: 's1', points: points.map((p) => ({ x: p.x, y: p.mean, from: p.from, to: p.to })) },
      { name: 'Lowest Q', cls: 's2', points: points.map((p) => ({ x: p.x, y: p.min })) },
    ]
    : [{ name: 'Q', cls: 's1', points: points.map((p) => ({ x: p.x, y: p.min, from: p.from, to: p.to })) }]
  const top = Math.max(40, Math.ceil(Math.max(...points.map((p) => (binned ? p.mean : p.min)), r.maskQ ?? 0) / 10) * 10)
  return (
    <>
      <LineChart
        label={`Quality along this read, ${r.quality.length} bases${binned ? `, ${binSize} bases per point` : ''}`}
        series={series}
        yDomain={[0, top]}
        xLabel="Position (bases)"
        yLabel="Phred Q"
        fmtY={(v) => String(Math.round(v))}
        fmtRead={(v) => dec(Math.round(v * 10) / 10)}
        hlines={r.maskQ ? [{ y: r.maskQ, label: `masked below Q${r.maskQ}` }] : []}
        describeX={(p) => (p.from === p.to ? `Base ${p.from}` : `Bases ${group(p.from)}–${group(p.to)}`)}
      />
      <div className="field-hint">
        Quality of this read, base by base.{binned ? ` Each point covers ${group(binSize)} bases: the mean is taken over error rates, the lowest is the worst base.` : ''}
      </div>
    </>
  )
}

/** The quality plot of a FASTQ record, for the end of a record's results. Nothing for FASTA or a record with no quality. */
export function QualityPlot({ r, open = false }) {
  if (!r.qual || !r.quality) return null
  return <Plot title="Quality along the read" defaultOpen={open}><QualityChart r={r} /></Plot>
}

/**
 * What the pasted record says about itself: header fields (run, channel, flow cell, model... as basecallers write them),
 * FASTQ quality, and unknown bases. Renders nothing when there is nothing to say.
 */
export function ReadInfo({ r }) {
  const q = r.quality
  const u = r.unknown
  const fields = r.fields ?? []
  const parts = []
  if (q) {
    parts.push(`${group(q.length)} bases · mean Q ${fmt(q.meanQ, 3)} (from error rates) · ${fmt(q.ge10 * 100, 3)}% of bases at Q10 or better · lowest Q ${q.min}`)
    if (q.offset === 64) parts.push(r.phredForced ? 'Qualities read as Phred+64.' : 'Qualities read as Phred+64 because no character is below @. If they are Phred+33, choose +33 under Quality Encoding.')
  }
  if (r.maskQ) {
    parts.push(r.masked
      ? `${group(r.masked)} bases below Q${r.maskQ} were masked as N (${pctOf(r.masked, r.originalLength)} of the read).`
      : `No bases below Q${r.maskQ}.`)
  }
  if (u && u.total > 0) {
    const where = u.runs.slice(0, 5).map((x) => (x.len === 1 ? `${x.start}` : `${x.start}–${x.end}`)).join(', ')
    parts.push(
      `Unknown bases: ${[u.n && `${group(u.n)} N`, u.gaps && `${group(u.gaps)} gap character${u.gaps > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} `
      + `(${pctOf(u.total, r.originalLength)} of the read), longest stretch ${u.longest}. At ${where}${u.runs.length > 5 ? ', …' : ''}.`,
    )
  }
  if (!parts.length && !fields.length && !(r.format === 'fastq' && r.description) && !r.qualError) return null
  return (
    <div className="seq-info">
      {r.qualError && <Msg kind="warn">{r.qualError} The quality line is ignored.</Msg>}
      {parts.map((p) => <p key={p}>{p}</p>)}
      {r.format === 'fastq' && r.description && <p>{r.description}</p>}
      {fields.length > 0 && (
        <dl className="seq-fields">
          {fields.map((f, i) => (
            <div key={`${f.key}-${i}`}>
              <dt>{FIELD_LABELS[f.key] ?? f.key}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** Messages shared by every sequence tool for the "too much" cases. */
export function RecordNotices({ hidden, tooLong }) {
  return (
    <>
      {tooLong && <Msg kind="error">That is more than {group(MAX_CHARS)} characters. Paste a shorter sequence.</Msg>}
      {hidden > 0 && <Msg kind="warn">Showing the first {MAX_RECORDS} sequences; {hidden} more are not shown.</Msg>}
    </>
  )
}

export const applyCase = (seq, letters) => (letters === 'lower' ? seq.toLowerCase() : seq.toUpperCase())

/** FASTA text for [{ name, seq }]; a lone unnamed record is written without a header. `tag` is appended to each name. */
export function fasta(records, width, tag = '') {
  const multi = records.length > 1
  return records.map((r, i) => {
    const name = r.name || (multi ? `Sequence ${i + 1}` : '')
    return (name ? `>${name}${tag ? ` ${tag}` : ''}\n` : '') + wrap(r.seq, width)
  }).join('\n')
}

/** Label, sequence in a scrollable box, and a copy button. `stops` marks * in warning colour. */
export function SeqBlock({ label, note, seq, width = 0, copy, stops = false, children }) {
  const shown = wrap(seq, width)
  const parts = stops ? shown.split('*') : [shown]
  return (
    <div className="seq-block">
      {/* the buttons share the label's line */}
      <div className="seq-top">
        <div className="seq-label">{label}{note && <span className="seq-note"> {note}</span>}</div>
        <div className="seq-actions">
          {children}
          {copy !== null && <CopyButton text={copy ?? seq} label="Copy" />}
        </div>
      </div>
      <pre className="seq-box" tabIndex={0} aria-label={typeof label === 'string' ? label : undefined}>
        {parts.map((p, i) => (
          <span key={i}>{p}{i < parts.length - 1 && <span className="seq-stop">*</span>}</span>
        ))}
        {!seq && '—'}
      </pre>
    </div>
  )
}

/** Link to another tool with this text already filled in; hidden when the text is too long for a link. */
export function OpenIn({ toolId, label, text, field = 'text', maxLength = LINK_CHARS, extra = {} }) {
  const hrefFor = useToolLink()
  if (!text || text.length > maxLength) return null
  const href = hrefFor(toolId, shareQuery(toolId, { [field]: text, ...extra }))
  return <a className="btn" href={href}>{label}</a>
}

/** "name · 1,234 nt" style heading of a record. */
export function RecordHead({ index, name, children }) {
  return (
    <h3 className="ba-sub seq-head">
      <span>{name || `Sequence ${index + 1}`}</span>
      <span className="seq-meta">{children}</span>
    </h3>
  )
}
