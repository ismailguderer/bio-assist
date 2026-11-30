import { useMemo } from 'react'
import { CopyButton, Msg, useToolLink, shareQuery, fmt } from './shared'
import { parseRecords, wrap, qualityStats, unknownRuns, maskLowQuality } from './seq'

/** Past this many characters the tools stop instead of freezing the tab. */
export const MAX_CHARS = 1_000_000
/** Records shown at once. */
export const MAX_RECORDS = 50
/** Longest text that still travels in a link to another tool. */
const LINK_CHARS = 3000

/**
 * FASTQ, FASTA or bare sequence -> { records, hidden, total, tooLong }.
 * `gaps` for nucleotide tools: 'n' turns - and . into N (every position stays), 'remove' drops them; null leaves the
 * sequence alone (protein). Each record then carries `unknown` (stretches of N and gaps, found before any change)
 * and, for FASTQ, `quality` (read length, mean Q, share of bases at Q10 or better).
 * `minQ` (FASTQ only) turns bases below that quality into N before anything else; the record then has `masked`.
 */
export function useRecords(text, gaps = null, minQ = null) {
  return useMemo(() => {
    const all = parseRecords(text)
    const total = all.reduce((n, r) => n + r.seq.length, 0)
    // statistics only for the records that are shown
    const records = all.slice(0, MAX_RECORDS).map((r) => {
      const out = { ...r, quality: qualityStats(r.qual), originalLength: r.seq.length }
      let seq = r.seq
      if (minQ && r.qual) {
        const m = maskLowQuality(seq, r.qual, minQ)
        seq = m.seq
        out.masked = m.masked
        out.maskQ = minQ
      }
      if (gaps) {
        out.unknown = unknownRuns(seq)
        out.seq = gaps === 'remove' ? seq.replace(/[-.]/g, '') : seq.replace(/[-.]/g, 'N')
      } else out.seq = seq
      return out
    })
    return { records, hidden: Math.max(0, all.length - MAX_RECORDS), total, tooLong: total > MAX_CHARS }
  }, [text, gaps, minQ])
}

const FIELD_LABELS = {
  runid: 'Run', read: 'Read number', rn: 'Read number', ch: 'Channel', start_time: 'Start time', st: 'Start time',
  flow_cell_id: 'Flow cell', sample_id: 'Sample', barcode: 'Barcode', BC: 'Barcode', parent_read_id: 'Parent read',
  protocol_group_id: 'Protocol group', basecall_model_version_id: 'Basecall model', model_version_id: 'Basecall model',
  qs: 'Mean Q (basecaller)', du: 'Duration (s)', ns: 'Samples', mx: 'Mux', fn: 'Source file',
}

const pctOf = (n, total) => (total ? `${fmt((n / total) * 100, 2)}%` : '0%')

/**
 * What the pasted record says about itself: header fields (Guppy and Dorado write run, channel, flow cell, model...),
 * FASTQ quality, and unknown bases. Renders nothing when there is nothing to say.
 */
export function ReadInfo({ r }) {
  const q = r.quality
  const u = r.unknown
  const fields = r.fields ?? []
  const parts = []
  if (q) parts.push(`${q.length.toLocaleString('en-US')} bases · mean Q ${fmt(q.meanQ, 3)} · ${fmt(q.ge10 * 100, 3)}% of bases at Q10 or better · lowest Q ${q.min}`)
  if (r.maskQ) {
    parts.push(r.masked
      ? `${r.masked.toLocaleString('en-US')} bases below Q${r.maskQ} were masked as N (${pctOf(r.masked, r.originalLength)} of the read).`
      : `No bases below Q${r.maskQ}.`)
  }
  if (u && u.total > 0) {
    const where = u.runs.slice(0, 5).map((x) => (x.len === 1 ? `${x.start}` : `${x.start}–${x.end}`)).join(', ')
    parts.push(
      `Unknown bases: ${[u.n && `${u.n.toLocaleString('en-US')} N`, u.gaps && `${u.gaps.toLocaleString('en-US')} gap character${u.gaps > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} `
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
      {tooLong && <Msg kind="error">That is more than {MAX_CHARS.toLocaleString('en-US')} characters. Paste a shorter sequence.</Msg>}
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
      <div className="seq-label">{label}{note && <span className="seq-note"> {note}</span>}</div>
      <pre className="seq-box" tabIndex={0} aria-label={typeof label === 'string' ? label : undefined}>
        {parts.map((p, i) => (
          <span key={i}>{p}{i < parts.length - 1 && <span className="seq-stop">*</span>}</span>
        ))}
        {!seq && '—'}
      </pre>
      <div className="seq-actions">
        {copy !== null && <CopyButton text={copy ?? seq} label="Copy" />}
        {children}
      </div>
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
