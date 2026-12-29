import { useMemo } from 'react'
import { TextAreaField, SegField, MultiSegField, NumField, Msg, Toolbar, ClearButton, ShareButton, CopyButton, usePersist, parseNum, fmt } from '../shared'
import { dec, group } from '../decimal'
import { detectType, invalidChars, complement, reverse, reverseComplement, toRna, toDna, gcContent, gcWindows, baseCounts, TYPE_NAME } from '../seq'
import { SeqFigure } from '../seqfigure'
import { useRecords, useOpenEntry, Entry, RecordNotices, ReadInfo, QualityPlot, SeqBlock, OpenIn, applyCase, fasta } from '../seqparts'

/** Outputs read 5′→3′, so they can be translated; those that are DNA can also be checked as an oligo. */
const TRANSLATABLE = new Set(['rc', 'rna', 'mrna', 'cdna', 'dna'])
const OLIGO = new Set(['rc', 'cdna', 'dna'])

const INITIAL = { text: '', type: 'auto', gaps: 'n', minQ: '', phred: 'auto', show: 'rc', width: '60', letters: 'upper', gcw: '50' }
const CHOICES = { type: ['auto', 'dna', 'rna'], gaps: ['n', 'keep', 'remove'], phred: ['auto', '33', '64'], width: ['0', '60', '80'], letters: ['upper', 'lower'], gcw: ['off', '50', '100', '200'] }

/** The buttons that switch outputs on and off, in the order they appear; ids match OUTPUTS below. */
const CHIPS = [
  { id: 'comp', label: 'Complement' },
  { id: 'rev', label: 'Reverse' },
  { id: 'rc', label: 'Reverse complement' },
  { id: 'rna', label: 'RNA (T→U)' },
  { id: 'mrna', label: 'mRNA from template' },
  { id: 'cdna', label: 'cDNA' },
  { id: 'dna', label: 'DNA copy (U→T)' },
]

/** What to show for DNA and RNA. `fn(seq)` gives the result in the same case as the input. */
const OUTPUTS = {
  dna: [
    { id: 'comp', label: 'Complement', note: '(written 3′→5′)', fn: (s) => complement(s) },
    { id: 'rev', label: 'Reverse', note: '(same bases, backwards)', fn: reverse },
    { id: 'rc', label: 'Reverse complement', note: '(5′→3′)', fn: (s) => reverseComplement(s) },
    { id: 'rna', label: 'RNA transcript, coding strand', note: '(T→U)', fn: toRna },
    { id: 'mrna', label: 'mRNA if this is the template strand', note: '(reverse complement, as RNA)', fn: (s) => reverseComplement(s, true) },
  ],
  rna: [
    { id: 'comp', label: 'Complement', note: '(written 3′→5′)', fn: (s) => complement(s, true) },
    { id: 'rev', label: 'Reverse', note: '(same bases, backwards)', fn: reverse },
    { id: 'rc', label: 'Reverse complement', note: '(5′→3′)', fn: (s) => reverseComplement(s, true) },
    { id: 'cdna', label: 'cDNA, first strand', note: '(reverse transcription, 5′→3′)', fn: (s) => reverseComplement(toDna(s)) },
    { id: 'dna', label: 'DNA copy of the RNA', note: '(U→T)', fn: toDna },
  ],
}

/** G+C share in a sliding window, with the whole-sequence value as a dashed line. */
function GcChart({ seq, win, gc, keep, name }) {
  // with gaps removed, window positions are mapped back to the pasted sequence
  const points = useMemo(() => gcWindows(seq, win).map((p) => (keep ? { ...p, from: keep[p.from - 1] + 1, to: keep[p.to - 1] + 1, x: (keep[p.from - 1] + keep[p.to - 1]) / 2 + 1 } : p)), [seq, win, keep])
  if (!points.length) return null
  const one = (v) => dec(Math.round(v * 10) / 10)
  const chart = {
    points, yMax: 100, yStep: 25, yLabel: 'GC content (%)', xLabel: `Position (bp), centre of the ${win}-base window`,
    label: `GC content along the sequence, ${win}-base window`,
    ref: gc === null ? null : { y: gc * 100, label: `Dashed line: whole sequence, ${one(gc * 100)}%` },
  }
  return (
    <SeqFigure title={`GC content along the sequence (${win}-base window)`} chart={chart} name={name} kind="gc-content"
      read={(p) => `Bases ${group(p.from)}–${group(p.to)}: ${p.y === null ? 'not counted' : `${one(p.y)}%`}`}
      note="A window with fewer than half of its bases countable (N, gaps) is left blank. Long sequences are sampled at regular steps." />
  )
}

export default function SequenceTools() {
  const [s, set, reset] = usePersist('seqtools', INITIAL, CHOICES)
  const qNum = parseNum(s.minQ)
  const gcWin = s.gcw === 'off' ? 0 : Number(s.gcw)
  const qBad = s.minQ.trim() !== '' && (qNum === null || Number.isNaN(qNum) || qNum <= 0 || qNum > 93)
  const isFastq = /^\s*@/.test(s.text)
  const { records, hidden, total, tooLong } = useRecords(s.text, s.gaps, isFastq && !qBad && qNum > 0 ? qNum : null, s.phred)
  const width = Number(s.width)
  const shown = new Set(s.show.split(',').filter(Boolean))
  const toggle = (id) => set({ show: CHIPS.map((c) => c.id).filter((x) => (x === id ? !shown.has(x) : shown.has(x))).join(',') })

  const rows = tooLong ? [] : records.map((r) => {
    // a name with no sequence is empty whatever type is forced
    const type = !r.seq ? 'empty' : s.type === 'auto' ? detectType(r.typeSeq) : s.type
    return { ...r, type, bad: type === 'protein' || type === 'empty' ? [] : invalidChars(r.seq, type) }
  })

  /** FASTA of every shown output of every record, the output named in each header. Built on click. */
  const copyAll = () => fasta(
    rows.flatMap((x, idx) => (OUTPUTS[x.type] ?? []).filter((d) => shown.has(d.id)).map((d) => (
      { name: `${x.name || `Sequence ${idx + 1}`} (${d.label.toLowerCase()})`, seq: applyCase(d.fn(x.seq), s.letters) }
    ))),
    width,
  )
  // only the buttons that mean something for the pasted types (a DNA record has no cDNA form)
  const present = new Set(rows.map((r) => r.type))
  const chips = CHIPS.filter((c) => (present.has('dna') || present.has('rna') ? ['dna', 'rna'].some((t) => present.has(t) && OUTPUTS[t].some((o) => o.id === c.id)) : OUTPUTS.dna.some((o) => o.id === c.id)))

  const entryOf = useOpenEntry(rows.length)

  return (
    <div>
      <TextAreaField
        label="Sequence (DNA or RNA)"
        files
        value={s.text}
        onChange={(v) => set({ text: v })}
        placeholder={'ATGAGTGAACTAGCTATGAAA\nor FASTA (>name) or FASTQ (@name, bases, +, qualities)'}
        hint="Paste FASTQ, FASTA or a bare sequence, one or many. FASTQ headers and qualities are shown in a summary; the results below are bases only. Spaces, line breaks and position numbers are ignored."
      />
      {/* desktop: settings on the left, the forms to show on the right */}
      <div className="seq-cols">
      <div className="seq-options">
      <SegField label="Type" value={s.type} options={[{ value: 'auto', label: 'Auto' }, { value: 'dna', label: 'DNA' }, { value: 'rna', label: 'RNA' }]} onChange={(v) => set({ type: v })} />
      {isFastq && (
        <>
          <SegField label="Quality Encoding (FASTQ)" value={s.phred} options={[{ value: 'auto', label: 'Auto' }, { value: '33', label: 'Phred+33' }, { value: '64', label: 'Phred+64' }]} onChange={(v) => set({ phred: v })} />
          <NumField
            label="Mask Bases Below Q (FASTQ)"
            value={s.minQ}
            onChange={(v) => set({ minQ: v })}
            presets={[7, 10, 15, 20]}
            hint="Bases with a quality below this become N before anything else. Leave empty to keep every base."
          />
          {qBad && <Msg kind="error">The quality threshold must be a number from 1 to 93.</Msg>}
        </>
      )}
      <SegField label="Gaps (- and .)" value={s.gaps} options={[{ value: 'n', label: 'As N' }, { value: 'keep', label: 'Keep' }, { value: 'remove', label: 'Remove' }]} onChange={(v) => set({ gaps: v })} />
      <SegField label="GC Plot Window (bases)" value={s.gcw} options={[{ value: 'off', label: 'Off' }, { value: '50', label: '50' }, { value: '100', label: '100' }, { value: '200', label: '200' }]} onChange={(v) => set({ gcw: v })} />
      <SegField label="Line Width" value={s.width} options={[{ value: '0', label: 'One line' }, { value: '60', label: '60' }, { value: '80', label: '80' }]} onChange={(v) => set({ width: v })} />
      <SegField label="Letters" value={s.letters} options={[{ value: 'upper', label: 'UPPER' }, { value: 'lower', label: 'lower' }]} onChange={(v) => set({ letters: v })} />
      </div>

      <MultiSegField
        splitActions
        label="Show"
        values={[...shown]}
        options={chips.map((c) => ({ value: c.id, label: c.label })).sort((a, b) => a.label.localeCompare(b.label, 'en'))}
        onToggle={toggle}
        actions={[
          { label: 'All', onClick: () => set({ show: chips.map((c) => c.id).join(',') }) },
          { label: 'None', onClick: () => set({ show: '' }) },
        ]}
      />
      </div>

      {rows.length === 0 && !tooLong && <Msg example>Paste a sequence, then switch on the forms you want above.</Msg>}
      <RecordNotices hidden={hidden} tooLong={tooLong} />

      {rows.length > 1 && rows.some((x) => OUTPUTS[x.type]?.some((d) => shown.has(d.id))) && (
        <Toolbar><CopyButton label="Copy All as FASTA" text={copyAll} /></Toolbar>
      )}

      {rows.map((r, i) => {
        const entry = { ...entryOf(i), name: r.name }
        if (r.type === 'empty') {
          return (
            <Entry key={i} {...entry}>
              <Msg>This entry has a name but no sequence.</Msg>
            </Entry>
          )
        }
        if (r.type === 'protein') {
          const prot = r.typeSeq.replace(/[-.]/g, '') // a protein's gaps are not Ns
          return (
            <Entry key={i} {...entry} meta={`${prot.length} letters`}>
              <ReadInfo r={{ ...r, unknown: null }} />
              <Msg kind="warn">This looks like a protein. Use Protein Properties for mass and charge, or Translate &amp; ORFs to back-translate it. To force DNA or RNA, choose a type above.</Msg>
              <Toolbar>
                <OpenIn toolId="protein" label="Open in Protein Properties" text={prot} extra={{ notation: 'one' }} />
              </Toolbar>
            </Entry>
          )
        }
        const gc = gcContent(r.seq)
        const counts = baseCounts(r.seq)
        const odd = r.type === 'rna' ? counts.T : counts.U // T in RNA and U in DNA are in none of the four counts
        const bases = r.type === 'rna' ? ['A', 'C', 'G', 'U'] : ['A', 'C', 'G', 'T']
        const defs = OUTPUTS[r.type].filter((d) => shown.has(d.id))
        const openIn = (
          <>
            {r.type === 'dna' && <OpenIn toolId="oligo" label="Check as Oligo" text={r.seq} field="fwd" maxLength={120} extra={{ rev: ' ' }} />}
            <OpenIn toolId="translate" label="Open in Translate & ORFs" text={r.seq} extra={{ mode: 'translate' }} />
          </>
        )
        return (
          <Entry key={i} {...entry} meta={<>{TYPE_NAME[r.type]} · {group(r.seq.length)} {r.type === 'rna' ? 'nt' : 'bp'}{gc !== null && ` · GC ${fmt(gc * 100, 3)}%`}<span className="seq-bases">{bases.map((b) => <span key={b}>{b} {group(counts[b])}</span>)}{counts.other + odd > 0 && <span>other {group(counts.other + odd)}</span>}</span></>}>
            <ReadInfo r={r} />
            {r.bad.length > 0 && <Msg kind="warn">Not valid in {TYPE_NAME[r.type]}: {r.bad.join(' ')}. They are passed through unchanged.</Msg>}
            {defs.length === 0 && <Toolbar>{openIn}</Toolbar>}
            {defs.length === 0 && <Msg>Switch on a form above to see it.</Msg>}
            {defs.map((d) => {
              const out = applyCase(d.fn(r.seq), s.letters)
              return (
                <SeqBlock key={d.id} label={d.label} note={d.note} seq={out} width={width} copy={out}>
                  {OLIGO.has(d.id) && !(r.type === 'rna' && d.id === 'rc') && <OpenIn toolId="oligo" label="Check as Oligo" text={out} field="fwd" maxLength={120} extra={{ rev: ' ' }} />}
                  {TRANSLATABLE.has(d.id) && <OpenIn toolId="translate" label="Open in Translate & ORFs" text={out} extra={{ mode: 'translate' }} />}
                </SeqBlock>
              )
            })}
            {gcWin > 0 && r.seq.length >= 2 * gcWin && (
              <GcChart seq={r.seq} win={gcWin} gc={gc} keep={r.keep} name={r.name || 'sequence'} />
            )}
            <QualityPlot r={r} name={r.name || 'sequence'} />
          </Entry>
        )
      })}

      <Toolbar>
        <ShareButton toolKey="seqtools" state={s} />
        <ClearButton onClick={reset} label="Reset" />
      </Toolbar>
    </div>
  )
}
