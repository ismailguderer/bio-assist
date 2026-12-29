import { useMemo } from 'react'
import { TextAreaField, SegField, NumField, Msg, Doi, Result, Toolbar, ClearButton, ShareButton, CopyButton, usePersist, parseNum, fmt, fmtInt } from '../shared'
import { dec, group } from '../decimal'
import { parseRecords, looksNucleic, looksThreeLetter, markTermini, writtenTermini, setTermini, readProtein, readReadings, writeReadings, proteinProps, netCharge, missingCharge, hydropathySeries, chargeCurve, toThreeLetter, AMINO, THREE } from '../seq'
import { SeqFigure } from '../seqfigure'
import { Plot } from '../charts'
import { usePrinting, useRecords, useOpenEntry, Entry, RecordNotices, SeqBlock, OpenIn, fasta } from '../seqparts'

const INITIAL = { text: '', notation: 'one', ph: '7.4', cystines: 'no', nterm: 'free', cterm: 'free', a280: '', win: '9' }
const CHOICES = { notation: ['one', 'three'], cystines: ['no', 'yes'], nterm: ['free', 'acetyl'], cterm: ['free', 'amide'], win: ['7', '9', '19'] }

function Composition({ counts, length, printing }) {
  const half = AMINO.length / 2
  return (
    <Plot title="Composition" force={printing}>
      <div className="table-scroll">
      <table className="table seq-composition">
        <thead>
          <tr><th>Residue</th><th>Count</th><th>%</th><th>Residue</th><th>Count</th><th>%</th></tr>
        </thead>
        <tbody>
          {[...AMINO.slice(0, half)].map((a, i) => {
            const b = AMINO[i + half]
            return (
              <tr key={a}>
                <td>{a} <span className="seq-note">{THREE[a]}</span></td><td>{counts[a]}</td><td>{fmt((counts[a] / length) * 100, 3)}</td>
                <td>{b} <span className="seq-note">{THREE[b]}</span></td><td>{counts[b]}</td><td>{fmt((counts[b] / length) * 100, 3)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </Plot>
  )
}

/** A round axis around the values and zero, with at most eight steps. */
function axis(values) {
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values)
  const step = [2.5, 5, 10, 20, 25, 50, 100, 250, 500, 1000].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 8) ?? 5000
  const yMin = Math.floor(lo / step) * step
  return { yMin, yMax: Math.max(yMin + step, Math.ceil(hi / step) * step), yStep: step, format: dec }
}

/** Kyte–Doolittle hydropathy in a sliding window. */
function HydropathyChart({ seq, win, name }) {
  const points = useMemo(() => hydropathySeries(seq, win), [seq, win])
  if (!points.length) return <Msg>A window of {win} needs at least {win} amino acids.</Msg>
  const half = (win - 1) / 2
  const sampled = points.length > 1 && points[1].x - points[0].x > 1
  const chart = {
    points, ...axis([...points.map((p) => p.y), ...(win === 19 ? [1.6] : [])]), yLabel: 'Kyte–Doolittle', xLabel: `Residue (centre of the ${win}-residue window)`,
    label: `Kyte-Doolittle hydropathy along the protein, window of ${win}`,
    ref: win === 19 ? { y: 1.6, label: `Dashed line: ${dec('1.6')}` } : null,
  }
  return (
    <>
      <SeqFigure title="Hydropathy along the sequence" chart={chart} name={name} kind="hydropathy"
        read={(p) => `Residues ${p.x - half}–${p.x + half}: ${dec(p.y.toFixed(2))}`}
        note="Positive is hydrophobic, negative is hydrophilic." />
      <div className="field-hint">
        Each point is the mean <Doi doi="10.1016/0022-2836(82)90515-0">Kyte–Doolittle</Doi> value of {win} residues, placed at the centre of the window; positions count the 20 amino acids only. Over a window of 19, a stretch above 1.6 suggests a membrane-spanning helix.{sampled && ' A long sequence is sampled at regular steps.'}
      </div>
    </>
  )
}

/** Net charge against pH, with the pI and the chosen pH marked. */
function ChargeChart({ counts, ends, pI, ph, name }) {
  const points = useMemo(() => chargeCurve(counts, ends), [counts, ends])
  const marked = [pI !== null && `blue: pI ${dec(pI.toFixed(2))}`, ph !== null && `grey: pH ${fmt(ph)}`].filter(Boolean)
  const chart = {
    points, ...axis(points.map((p) => p.y)), xMarks: [0, 2, 4, 6, 8, 10, 12, 14], yLabel: 'Net charge', xLabel: 'pH',
    label: `Net charge of the protein from pH 0 to 14, ${pI === null ? 'no isoelectric point in this range' : `isoelectric point ${dec(pI.toFixed(2))}`}`,
    vrefs: [...(pI === null ? [] : [{ x: pI, color: 'accent' }]), ...(ph === null ? [] : [{ x: ph, color: 'muted' }])],
    note: marked.length ? `Dashed lines, ${marked.join(' · ')}` : '',
  }
  return (
    <SeqFigure title="Net charge against pH" chart={chart} name={name} kind="net-charge"
      read={(p) => `pH ${dec(p.x.toFixed(1))}: ${dec(p.y.toFixed(2))}`}
      note={<span className="screen-only">Point at the line to read the charge at a pH.</span>} />
  )
}

/** Concentration of one protein from its absorbance. */
function FromA280({ value, onChange, mass, ext, cystines }) {
  const a280 = parseNum(value)
  const given = value.trim() !== ''
  const ok = a280 !== null && !Number.isNaN(a280) && a280 > 0
  return (
    <div className={given ? 'second' : 'second unfilled'}>
      <h3 className="ba-sub">Concentration from A₂₈₀</h3>
      <NumField label="Absorbance at 280 nm (1 cm path)" value={value} onChange={onChange} />
      {given && !ok && <Msg kind="error">Enter an absorbance greater than zero.</Msg>}
      {given && ext === 0 && <Msg kind="warn">This protein has no ε₂₈₀, so the reading cannot be converted.</Msg>}
      {ok && ext > 0 && (
        <Result>
          <div className="result-label">CONCENTRATION</div>
          <div className="result-value">{fmt((a280 / ext) * mass, 4)} mg/mL</div>
          <div className="result-sub">{fmt((a280 / ext) * 1e6, 4)} µM · ε₂₈₀ {fmtInt(ext)} M⁻¹cm⁻¹, {cystines === 'yes' ? 'disulfides' : 'reduced'}</div>
        </Result>
      )}
    </div>
  )
}

export default function ProteinProps() {
  const [s, set, reset] = usePersist('protein', INITIAL, CHOICES, undefined, ['a280'])
  const { records, hidden, tooLong } = useRecords(markTermini(s.text))
  const ph = parseNum(s.ph)
  const phOk = ph !== null && !Number.isNaN(ph) && ph >= 0 && ph <= 14
  const three = s.notation === 'three'
  const mods = { acetyl: s.nterm === 'acetyl', amide: s.cterm === 'amide' }

  const rows = tooLong ? [] : records.map((r) => {
    const protein = readProtein(r.seq, three, mods)
    const { used } = protein
    const codes = !three && looksThreeLetter(protein.typed)
    const nucleic = !three && !codes && !protein.written && looksNucleic(protein.typed)
    const modText = [used.acetyl && 'Ac-', used.amide && '-NH₂'].filter(Boolean).join(' and ')
    return { ...r, ...protein, codes, nucleic, modText, props: proteinProps(protein.seq, used) }
  })
  const readings = readReadings(s.a280, rows)
  const setReading = (i, v) => set({ a280: writeReadings(rows, rows.map((r, k) => (k === i ? v : readings[k]))) })
  // pressed button: on, free, or neither when records differ
  const pressed = (end, on) => {
    const values = new Set(rows.length ? rows.map((r) => r.used[end]) : [mods[end]])
    return values.size > 1 ? '' : values.has(true) ? on : 'free'
  }
  // typed end groups move the buttons
  const typeText = (text) => {
    const before = writtenTermini(s.text), after = writtenTermini(text)
    const patch = { text }
    if (rows.length && s.a280 && !s.a280.startsWith('{')) patch.a280 = writeReadings(rows, readings)
    if (before.acetyl !== undefined || after.acetyl !== undefined) patch.nterm = after.acetyl ? 'acetyl' : 'free'
    if (before.amide !== undefined || after.amide !== undefined) patch.cterm = after.amide ? 'amide' : 'free'
    set(patch)
  }
  // buttons write the end groups into the sequence
  const clickEnd = (patch) => {
    const next = { nterm: pressed('acetyl', 'acetyl'), cterm: pressed('amide', 'amide'), ...patch }
    const want = {
      acetyl: 'nterm' in patch ? next.nterm === 'acetyl' : next.nterm === 'acetyl' || undefined,
      amide: 'cterm' in patch ? next.cterm === 'amide' : next.cterm === 'amide' || undefined,
    }
    const nterm = next.nterm || s.nterm, cterm = next.cterm || s.cterm, text = setTermini(s.text, want)
    // the records keep their order, so each reading goes with its protein
    const after = parseRecords(markTermini(text)).slice(0, rows.length)
      .map((r) => ({ name: r.name, ...readProtein(r.seq, three, { acetyl: nterm === 'acetyl', amide: cterm === 'amide' }) }))
    set({ nterm, cterm, text, ...(rows.length && { a280: writeReadings(after, readings) }) })
  }
  // writes ends chosen before the sequence was typed
  const writePending = () => {
    const text = setTermini(s.text, { acetyl: mods.acetyl || undefined, amide: mods.amide || undefined })
    if (text !== s.text) set({ text })
  }
  const extOf = (p) => (s.cystines === 'yes' ? p.extOxidised : p.extReduced)

  const printing = usePrinting()
  const entryOf = useOpenEntry(rows.length)
  const converted = rows.filter((r) => r.props)
  const copyAll = () => fasta(converted.map((r) => ({ name: `${r.name || `Sequence ${rows.indexOf(r) + 1}`} (${three ? 'one' : 'three'}-letter code)`, seq: three ? r.seq : toThreeLetter(r.seq) })), 0)

  return (
    <div>
      <SegField label="Input Letters" value={s.notation} options={[{ value: 'one', label: 'One-letter (M)' }, { value: 'three', label: 'Three-letter (Met)' }]} onChange={(v) => set({ notation: v })} />
      <TextAreaField
        label="Protein Sequence"
        files
        value={s.text}
        onChange={typeText}
        onBlur={writePending}
        placeholder={three ? 'Met-Ser-Glu-Leu-Ala-Met' : 'MSELAMKLVV\nor FASTA: >name followed by the sequence'}
        hint="One or many sequences. Stop codons (*) and unknown letters are ignored."
      />
      <div className="grid-2 of-3 ends">
        <SegField label="N-terminus" value={pressed('acetyl', 'acetyl')} options={[{ value: 'free', label: 'Free' }, { value: 'acetyl', label: 'Acetyl (Ac-)' }]} onChange={(v) => clickEnd({ nterm: v })} />
        <SegField label="C-terminus" value={pressed('amide', 'amide')} options={[{ value: 'free', label: 'Free' }, { value: 'amide', label: 'Amide (-NH₂)' }]} onChange={(v) => clickEnd({ cterm: v })} />
        <SegField label="Cysteines (for ε₂₈₀)" value={s.cystines} options={[{ value: 'no', label: 'Reduced' }, { value: 'yes', label: 'Disulfides' }]} onChange={(v) => set({ cystines: v })} />
      </div>
      <div className="grid-2">
        <NumField label="Net Charge at pH" value={s.ph} onChange={(v) => set({ ph: v })} presets={[5, 7, 7.4, 8]} />
        <SegField label="Hydropathy Plot Window (residues)" value={s.win} options={[{ value: '7', label: '7' }, { value: '9', label: '9' }, { value: '19', label: '19' }]} onChange={(v) => set({ win: v })} />
      </div>
      {s.ph.trim() !== '' && !phOk && <Msg kind="error">pH must be a number from 0 to 14.</Msg>}

      {rows.length === 0 && !tooLong && <Msg example>Paste a protein to get its mass, isoelectric point, charge and extinction coefficient.</Msg>}
      <RecordNotices hidden={hidden} tooLong={tooLong} />

      {converted.length > 1 && (
        <Toolbar><CopyButton label="Copy All as FASTA" text={copyAll} /></Toolbar>
      )}
      {rows.map((r, i) => {
        const p = r.props
        return (
          <Entry key={i} {...entryOf(i)} name={r.name} meta={`${group(p ? p.length : 0)} aa`}>
            {r.error && <Msg kind="error">{r.error}</Msg>}
            {r.bad.length > 0 && <Msg kind="warn">Not a three-letter amino acid code: {r.bad.join(' ')}.</Msg>}
            {r.codes && <Msg kind="warn">This looks like three-letter code, but it is read as one-letter code. <button type="button" className="text-btn" onClick={() => set({ notation: 'three' })}>Switch to Three-letter</button></Msg>}
            {r.nucleic && <Msg kind="warn">This looks like DNA or RNA. Use Translate &amp; ORFs to get the protein first.</Msg>}
            {!p && !r.bad.length && !r.error && <Msg kind="error">No amino acids found in this sequence.</Msg>}
            {p && (
              <>
                <Result>
                  <div className="result-label">MOLECULAR WEIGHT</div>
                  <div className="result-value">{fmt(p.mass, 6)} Da</div>
                  <div className="result-sub">{fmt(p.mass / 1000, 4)} kDa{r.modText && ` · with ${r.modText}`}</div>
                  {p.skipped > 0 && <div className="result-note">{p.skipped} character{p.skipped > 1 ? 's' : ''} ignored (stop codons, X or unknown letters).</div>}
                </Result>
                <table className="table seq-props">
                  <tbody>
                    <tr><th scope="row">Isoelectric point (pI)</th><td>{p.pI !== null ? dec(p.pI.toFixed(2)) : missingCharge(p.counts, p.ends) ? 'none' : netCharge(p.counts, 14, p.ends) > 0 ? 'above 14' : 'below 0'}</td></tr>
                    {phOk && <tr><th scope="row">Net charge at pH {fmt(ph)}</th><td>{dec(netCharge(p.counts, ph, p.ends).toFixed(2))}</td></tr>}
                    <tr><th scope="row">ε₂₈₀, cysteines reduced</th><td>{fmtInt(p.extReduced)} M⁻¹cm⁻¹</td></tr>
                    <tr><th scope="row">ε₂₈₀, cysteines as disulfides</th><td>{fmtInt(p.extOxidised)} M⁻¹cm⁻¹{p.cysteines < 2 && ' (same: fewer than 2 Cys)'}</td></tr>
                    <tr><th scope="row">A₂₈₀ of 1 mg/mL</th><td>{extOf(p) > 0 ? fmt(extOf(p) / p.mass, 3) : '—'}</td></tr>
                    <tr><th scope="row">GRAVY (hydropathy)</th><td>{fmt(p.gravy, 3)}</td></tr>
                    <tr><th scope="row">Cysteines / Trp / Tyr</th><td>{p.counts.C} / {p.counts.W} / {p.counts.Y}</td></tr>
                  </tbody>
                </table>
                {missingCharge(p.counts, p.ends) === 'both' ? <Msg>No charged group is left, so the net charge is zero at every pH.</Msg>
                  : missingCharge(p.counts, p.ends) && <Msg>No {missingCharge(p.counts, p.ends) === 'positive' ? 'positive' : 'acidic'} group is left, so the net charge never reaches zero.</Msg>}
                {p.extReduced === 0 && p.extOxidised === 0 && <Msg kind="warn">No Trp, Tyr or cystines: this protein barely absorbs at 280 nm. Use A₂₀₅ or a colorimetric assay instead.</Msg>}
                <Composition counts={p.counts} length={p.length} printing={printing} />
                <SeqBlock
                  label={three ? 'One-letter code' : 'Three-letter code'}
                  seq={three ? r.seq : toThreeLetter(r.seq)}
                  width={0}
                >
                  {!three && <OpenIn toolId="translate" label="Back-translate to DNA" text={r.seq} extra={{ mode: 'back' }} />}
                </SeqBlock>
              </>
            )}
            {p && (
              <>
                <HydropathyChart seq={r.seq} win={Number(s.win)} name={r.name || 'protein'} />
                <ChargeChart counts={p.counts} ends={p.ends} pI={p.pI} ph={phOk ? ph : null} name={r.name || 'protein'} />
                <FromA280 value={readings[i] ?? ''} onChange={(v) => setReading(i, v)} mass={p.mass} ext={extOf(p)} cystines={s.cystines} />
              </>
            )}
          </Entry>
        )
      })}

      <div className="field-hint protein-refs">pI and charge use the pK values of Bjellqvist et al. (<Doi doi="10.1002/elps.11501401163">1993</Doi>, <Doi doi="10.1002/elps.1150150171">1994</Doi>), set for 8–9.8 M urea: C-terminus 3.55, Asp 4.05, Glu 4.45, His 5.98, Cys 9.0, Tyr 10.0, Lys 10.0, Arg 12.0. The N-terminus is 7.5, except Ala 7.59, Met 7.0, Ser 6.93, Pro 8.36, Thr 6.82, Val 7.44 and Glu 7.7. The side chain of a last-residue Asp is 4.55, of a last-residue Glu 4.75; the tool assumes that behind an amide both keep the internal value. Results can differ from other tools by a few tenths. Mass is the average mass of the chain, with no modifications other than the ends chosen above. ε₂₈₀ follows <Doi doi="10.1002/pro.5560041120">Pace et al. 1995</Doi>.</div>
      <Toolbar>
        <ShareButton toolKey="protein" state={{ ...s, a280: writeReadings(rows, readings) }} />
        <ClearButton onClick={reset} label="Reset" />
      </Toolbar>
    </div>
  )
}
