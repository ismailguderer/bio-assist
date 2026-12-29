import { useMemo, useState } from 'react'
import { TextAreaField, SegField, SelectField, NumField, Msg, Ref, Toolbar, ClearButton, ShareButton, CopyButton, usePersist, parseNum, fmtInt } from '../shared'
import { detectType, looksNucleic, looksThreeLetter, fromThreeLetter, markTermini, readTermini, invalidChars, sixFrames, findOrfs, backTranslate, CODE_TABLES, codeTable, parseCustomCode, formatCode, frameRisks } from '../seq'
import { OrfFigure } from '../orffigure'
import { Codons } from '../strands'
import { useRecords, useOpenEntry, Entry, RecordNotices, ReadInfo, QualityPlot, SeqBlock, OpenIn, fasta } from '../seqparts'

const INITIAL = { text: '', mode: 'translate', type: 'auto', gaps: 'n', minQ: '', phred: 'auto', table: '1', custom: '', frames: '1', stop: 'show', minAa: '30', start: 'atg', width: '60' }
const CHOICES = {
  mode: ['translate', 'back'],
  type: ['auto', 'dna', 'rna'],
  gaps: ['n', 'keep', 'remove'],
  phred: ['auto', '33', '64'],
  table: [...CODE_TABLES.map((t) => t.id), 'custom'],
  frames: ['1', '3', '6'],
  stop: ['show', 'cut'],
  start: ['atg', 'table', 'any'],
  width: ['0', '60', '80'],
}
const ORF_ROWS = 100

/** Residues to back-translate; * stays, as a stop gets TRR. */
const residues = (seq) => (looksThreeLetter(seq) ? fromThreeLetter(seq).seq : seq.replace(/[-.]/g, ''))

function Orfs({ seq, table, minAa, start, keep, total, unknown, name }) {
  const orfs = useMemo(() => findOrfs(seq, table, { minAa, start }), [seq, table, minAa, start])
  const hot = useState(null)
  // undefined: nothing chosen yet, so the longest ORF is read out; null: closed by the user
  const [choice, setChoice] = useState(undefined)
  const picked = choice === null ? null : orfs.includes(choice) ? choice : orfs[0]
  const pick = (o) => setChoice(o === picked ? null : o)
  if (!orfs.length) return <Msg>No open reading frames of {minAa} amino acids or more{start === 'atg' ? ' that start with ATG' : ''}. Try a lower minimum or another start rule.</Msg>
  const shown = orfs.slice(0, ORF_ROWS)
  // with gaps removed the ORFs are found on the shorter sequence; report them where they sit in the pasted one
  const at = (p) => (keep ? keep[p - 1] + 1 : p)
  return (
    <div>
      <OrfFigure label={`Map of ${shown.length} open reading frames in six frames`} total={total} orfs={shown} at={at} unknown={unknown} picked={picked} onPick={pick} shared={hot} name={name} />
      {picked && <Codons orf={picked} seq={seq} at={at} hasStart={start !== 'any'} />}
      <div className="table-scroll">
      <table className="table orf-table">
        <thead>
          <tr><th>Frame</th><th>Position</th><th>Length</th><th>Protein</th><th /></tr>
        </thead>
        <tbody>
          {shown.map((o, i) => (
            <tr key={i} className={hot[0] === o ? 'hot' : undefined} onClick={(e) => { if (!e.target.closest('button')) pick(o) }} onPointerEnter={() => hot[1](o)} onPointerLeave={() => hot[1](null)}>
              <td><button type="button" className="orf-pick" aria-pressed={picked === o} aria-label={`Codons of frame ${o.frame}, ${o.aa} aa`} onClick={() => pick(o)}>{o.frame}</button></td>
              <td>{o.strand === '+' ? `${fmtInt(at(o.start))}–${fmtInt(at(o.end))}` : `complement(${fmtInt(at(o.start))}–${fmtInt(at(o.end))})`}</td>
              <td>{o.aa} aa{!o.stop && ' (no stop)'}</td>
              <td className="seq-peek">{o.protein.slice(0, 12)}{o.protein.length > 12 && '…'}</td>
              <td><CopyButton text={o.protein} label="Copy" /></td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {orfs.length > ORF_ROWS && <Msg kind="warn">Showing the {ORF_ROWS} longest of {orfs.length} reading frames. Raise the minimum length to narrow them.</Msg>}
    </div>
  )
}

export default function Translate() {
  const [s, set, reset] = usePersist('translate', INITIAL, CHOICES)
  // gaps only matter for nucleotides; a protein's - and . are left alone
  const qNum = parseNum(s.minQ)
  const qBad = s.minQ.trim() !== '' && (qNum === null || Number.isNaN(qNum) || qNum <= 0 || qNum > 93)
  const isFastq = /^\s*@/.test(s.text) && s.mode !== 'back'
  const { records, hidden, tooLong } = useRecords(s.mode === 'back' ? markTermini(s.text) : s.text, s.mode === 'back' ? null : s.gaps, isFastq && !qBad && qNum > 0 ? qNum : null, s.phred)
  const width = Number(s.width)
  const minAa = parseNum(s.minAa)
  const minOk = minAa !== null && !Number.isNaN(minAa) && minAa >= 1
  // a code typed by the user, or one of the built-in NCBI tables
  const custom = useMemo(() => parseCustomCode(s.custom), [s.custom])
  const isCustom = s.table === 'custom'
  const t = isCustom ? (custom.table ?? codeTable('1')) : codeTable(s.table)
  const blocked = isCustom && !custom.table
  const back = s.mode === 'back'
  // a name with no sequence is empty whatever type is forced
  const typeOf = (r) => (!r.seq ? 'empty' : s.type === 'auto' ? detectType(r.typeSeq) : s.type)
  const nucleic = (r) => ['dna', 'rna'].includes(typeOf(r))
  // translating a long sequence takes a moment: redo it only when the text, the type or the code changes
  const allFrames = useMemo(
    () => (back || tooLong ? [] : records.map((r) => (nucleic(r) ? sixFrames(r.seq, t) : []))),
    [records, t, s.type, back, tooLong],
  )
  const cut = (p) => (s.stop === 'cut' ? p.split('*')[0] : p)
  const translatable = tooLong || back ? [] : records.map((r, idx) => ({ r, idx })).filter(({ r }) => nucleic(r))
  const wanted = s.frames === '1' ? ['+1'] : s.frames === '3' ? ['+1', '+2', '+3'] : ['+1', '+2', '+3', '-1', '-2', '-3']
  const framesOf = (i) => allFrames[i].filter((f) => wanted.includes(f.frame)).map((f) => ({ ...f, protein: cut(f.protein) }))
  /** FASTA of every shown frame of every translated record, the frame named in each header. Built on click. */
  const copyAll = () => fasta(
    translatable.flatMap(({ r, idx }) => framesOf(idx).map((f) => ({ name: `${r.name || `Sequence ${idx + 1}`} (frame ${f.frame})`, seq: f.protein }))),
    width,
  )
  const entryOf = useOpenEntry(records.length)
  const reversed = back && !tooLong ? records.map((r, idx) => ({ r, idx })).filter(({ r }) => r.seq) : []
  const copyBack = () => fasta(reversed.map(({ r, idx }) => ({
    name: `${r.name || `Sequence ${idx + 1}`} (back-translation)`, seq: backTranslate(residues(readTermini(r.seq).seq), t).dna,
  })), width)

  return (
    <div>
      <SegField label="Direction" value={s.mode} options={[{ value: 'translate', label: 'DNA → Protein' }, { value: 'back', label: 'Protein → DNA' }]} onChange={(v) => set({ mode: v })} />
      <TextAreaField
        label={back ? 'Protein Sequence' : 'DNA or RNA Sequence'}
        files
        value={s.text}
        onChange={(v) => set({ text: v })}
        placeholder={back ? 'MSELAMKLVV' : 'ATGAGTGAACTAGCTATGAAA\nor FASTA (>name) or FASTQ (@name, bases, +, qualities)'}
        hint="One or many sequences as FASTQ, FASTA or bare text. FASTQ headers and qualities appear in a summary."
      />
      <SelectField
        label="Genetic Code"
        value={s.table}
        onChange={(v) => set({ table: v })}
        options={[...CODE_TABLES.map((c) => ({ value: c.id, label: `NCBI table ${c.id}: ${c.name}` })), { value: 'custom', label: 'Custom…' }]}
        hint={<>
          All tables are from NCBI's <Ref href="https://www.ncbi.nlm.nih.gov/Taxonomy/Utils/wprintgc.cgi">The Genetic Codes</Ref> (last updated by NCBI September 2024, checked November 2026).
          {!isCustom && !Object.values(t.codons).includes('*') && ' In this code the usual stop codons can also code for an amino acid, and the table gives that amino acid, so no stop is marked.'}
        </>}
      />
      {isCustom && (
        <div className="seq-custom">
          <SelectField label="Fill From" value="" onChange={(v) => v && set({ custom: formatCode(v) })} options={[{ value: '', label: 'Choose a code to start from…' }, ...CODE_TABLES.map((c) => ({ value: c.id, label: `NCBI table ${c.id}: ${c.name}` }))]} />
          <TextAreaField
            label="Custom Code"
            value={s.custom}
            onChange={(v) => set({ custom: v })}
            rows={10}
            placeholder={'L: CTT CTC CTA CTG TTA TTG\nM: ATG\n*: TAA TAG\nU: TGA\nstart: ATG'}
            hint="One line per amino acid, or * for stop, then the codons that mean it. Every one of the 64 codons needs exactly one line. Add a start: line for start codons (default ATG). U is read as T; # starts a comment."
          />
          {!s.custom.trim() && <Msg>Pick a code above to start from, then change the lines you need.</Msg>}
          {s.custom.trim() && custom.errors.length > 0 && <Msg kind="error">{custom.errors.map((e) => <div key={e}>{e}</div>)}</Msg>}
          {custom.table && <div className="field-hint">Custom code: {custom.assigned} codons, {custom.symbols} symbols, start {custom.table.starts.join(' ')}.</div>}
        </div>
      )}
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
      {/* desktop: the button settings in two columns */}
      <div className="seq-cols seq-options">
      <div>
      {!back && (
        <SegField label="Type" value={s.type} options={[{ value: 'auto', label: 'Auto' }, { value: 'dna', label: 'DNA' }, { value: 'rna', label: 'RNA' }]} onChange={(v) => set({ type: v })} />
      )}
      {!back && (
        <SegField label="Gaps (- and .)" value={s.gaps} options={[{ value: 'n', label: 'As N' }, { value: 'keep', label: 'Keep' }, { value: 'remove', label: 'Remove' }]} onChange={(v) => set({ gaps: v })} />
      )}
      </div>
      <div>
      {!back && (
        <>
        <SegField label="Frames" value={s.frames} options={[{ value: '1', label: '+1' }, { value: '3', label: '+1 to +3' }, { value: '6', label: 'All 6' }]} onChange={(v) => set({ frames: v })} />
        <SegField label="Stop Codons" value={s.stop} options={[{ value: 'show', label: 'Show *' }, { value: 'cut', label: 'Cut at first' }]} onChange={(v) => set({ stop: v })} />
        </>
      )}
      <SegField label="Line Width" value={s.width} options={[{ value: '0', label: 'One line' }, { value: '60', label: '60' }, { value: '80', label: '80' }]} onChange={(v) => set({ width: v })} />
      </div>
      </div>

      {records.length === 0 && !tooLong && <Msg example>{back ? 'Paste a protein to get an ambiguous-code DNA that encodes it.' : 'Paste DNA or RNA to translate it and list its open reading frames.'}</Msg>}
      <RecordNotices hidden={hidden} tooLong={tooLong} />

      {blocked && records.length > 0 && <Msg kind="warn">Fix the custom code above to see results.</Msg>}
      {!blocked && translatable.length > 1 && (
        <Toolbar><CopyButton label="Copy All as FASTA" text={copyAll} /></Toolbar>
      )}
      {!blocked && reversed.length > 1 && (
        <Toolbar><CopyButton label="Copy All as FASTA" text={copyBack} /></Toolbar>
      )}
      {!tooLong && !blocked && records.map((r, i) => {
        const entry = { ...entryOf(i), name: r.name }
        if (!r.seq) {
          return (
            <Entry key={i} {...entry}>
              <Msg>This entry has a name but no sequence.</Msg>
            </Entry>
          )
        }
        const type = typeOf(r)
        if (!back && type === 'protein') {
          return (
            <Entry key={i} {...entry} meta={`${r.typeSeq.replace(/[-.]/g, '').length} letters`}>
              <ReadInfo r={{ ...r, unknown: null }} />
              <Msg kind="warn">This looks like a protein, not DNA or RNA. Switch the direction to Protein → DNA to back-translate it, or set the type above to DNA or RNA to translate it anyway.</Msg>
            </Entry>
          )
        }
        if (back) {
          const ends = readTermini(r.seq)
          const clean = residues(ends.seq)
          const bt = backTranslate(clean, t)
          const split = bt.overinclusive.filter((a) => a !== '*')
          // letters with no codon (X, B, Z, J, U, O) and anything that is not a letter code both become NNN
          const noCodon = [...new Set([...invalidChars(clean, 'protein'), ...bt.unknown])]
          return (
            <Entry key={i} {...entry} meta={`${clean.length} aa → ${clean.length * 3} nt`}>
              <ReadInfo r={r} />
              {looksThreeLetter(ends.seq) && <Msg>Read as three-letter code.</Msg>}
              {looksNucleic(clean) && <Msg kind="warn">This looks like DNA or RNA. Switch the direction to DNA → Protein to translate it.</Msg>}
              {(ends.acetyl || ends.amide) && <Msg>Left out {[ends.acetyl && 'Ac-', ends.amide && '-NH₂'].filter(Boolean).join(' and ')}: end groups have no codons.</Msg>}
              {noCodon.length > 0 && <Msg kind="warn">No codon for: {noCodon.join(' ')}. Each becomes NNN.</Msg>}
              <SeqBlock label="Back-translation" note="(IUPAC ambiguity codes, 5′→3′)" seq={bt.dna} width={width}>
                <OpenIn toolId="oligo" label="Check as Oligo" text={bt.dna} field="fwd" maxLength={120} extra={{ rev: ' ' }} />
              </SeqBlock>
              <div className="field-hint">
                Each position lists every base that any codon for that amino acid uses there, so N stands for A, C, G or T.
                {split.length > 0 && ` ${split.join(', ')} ${split.length > 1 ? 'need two codon boxes, so their consensus also covers' : 'needs two codon boxes, so its consensus also covers'} codons of other amino acids.`}
                {bt.overinclusive.includes('*') && ' No single IUPAC codon covers exactly the stop codons, so the consensus for * also matches codons that code for an amino acid.'}
              </div>
            </Entry>
          )
        }
        // translation reads U as T, so both are fine here; only other letters turn a codon into X
        const bad = [...new Set([...r.seq.toUpperCase()].filter((c) => !'ACGTURYKMSWBDHVN-.'.includes(c)))]
        const bothTU = /T/i.test(r.seq) && /U/i.test(r.seq)
        const risks = frameRisks(r.unknown?.runs ?? [], s.gaps)
        const nRisks = risks.filter((x) => x.cause === 'n'), gapRisks = risks.filter((x) => x.cause === 'gap')
        const place = (x) => `${x.len > 1 ? `${x.start}–${x.end}` : x.start} (${x.count})`
        const list = (xs) => `${xs.slice(0, 4).map(place).join(', ')}${xs.length > 4 ? ', …' : ''}`
        const frames = framesOf(i)
        return (
          <Entry key={i} {...entry} meta={`${fmtInt(r.seq.length)} nt · code ${t.id}`}>
            <ReadInfo r={r} />
            {bad.length > 0 && <Msg kind="warn">Not valid in DNA or RNA: {bad.join(' ')}. Codons that contain them become X.</Msg>}
            {bothTU && <Msg kind="warn">This sequence has both T and U. U is read as T.</Msg>}
            {nRisks.length > 0 && (
              <Msg kind="warn">
                The reading frame may shift after {list(nRisks)}: a stretch of unknown bases whose length is not a multiple of 3. If it stands for a different number of bases than the Ns written, every codon after it is read out of frame.
              </Msg>
            )}
            {gapRisks.length > 0 && (
              <Msg kind="warn">
                Removing gap characters moves the reading frame after {list(gapRisks)}: the read gets shorter by a number of bases that is not a multiple of 3.
              </Msg>
            )}
            {frames.map((f) => (
              <SeqBlock key={f.frame} label={`Frame ${f.frame}`} note={`(${f.protein.replace(/\*/g, '').length} aa)`} seq={f.protein} width={width} stops />
            ))}

            <h3 className="ba-sub">Open Reading Frames</h3>
            <div className="grid-2">
              <NumField label="Minimum Length (aa)" value={s.minAa} onChange={(v) => set({ minAa: v })} presets={[30, 50, 100, 300]} />
              <SegField label="Starts at" value={s.start} options={[{ value: 'atg', label: 'ATG' }, { value: 'table', label: 'Code starts' }, { value: 'any', label: 'Stop to stop' }]} onChange={(v) => set({ start: v })} />
            </div>
            {!minOk ? <Msg kind="error">Minimum length must be a number of 1 or more.</Msg> : <Orfs seq={r.seq} table={t} minAa={minAa} start={s.start} keep={r.keep} total={r.typeSeq.length} unknown={r.unknown?.runs ?? []} name={r.name || 'sequence'} />}
            <div className="field-hint">Both strands. Positions are 1-based on the sequence you pasted; “complement” frames read the other strand. Length counts amino acids, not the stop. Code starts: {t.starts.join(', ')}.</div>
            <QualityPlot r={r} />
          </Entry>
        )
      })}

      <Toolbar>
        <ShareButton toolKey="translate" state={isCustom ? s : { ...s, custom: '' }} />
        <ClearButton onClick={reset} label="Reset" />
      </Toolbar>
    </div>
  )
}
