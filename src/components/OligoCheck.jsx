import { TextField, NumField, SegField, Msg, Doi, Result, Toolbar, ClearButton, ShareButton, usePersist, useToolLink, parseNum, fmt } from '../shared'
import {
  toDna, gcContent, reverseComplement, tmNearestNeighbour, tmBasic, oligoMass, longestRun,
  longestComplementary, longestHairpin,
} from '../seq'
import { SeqBlock } from '../seqparts'

/** Magnesium and dNTPs (mM) each mode starts with: a standard PCR buffer, or none. */
const DEFAULTS = { template: { mg: '1.5', dntp: '0.8' }, oligo: { mg: '0', dntp: '0' } }
const INITIAL = { fwd: '', rev: '', na: '50', conc: '250', ...DEFAULTS.template, binds: 'template' }
const CHOICES = { binds: ['template', 'oligo'] }
/** Shorter oligos fall outside what the nearest-neighbour model describes. */
const MIN_TM_LENGTH = 8
/** Longest oligo checked; anything longer is not a primer. */
const MAX_OLIGO = 200

const primerBlastUrl = (fwd, rev) => `https://www.ncbi.nlm.nih.gov/tools/primer-blast/index.cgi?PRIMER_LEFT_INPUT=${encodeURIComponent(fwd)}${rev ? `&PRIMER_RIGHT_INPUT=${encodeURIComponent(rev)}` : ''}`

const clean = (text) => toDna(text.replace(/[^A-Za-z]/g, '').toUpperCase())

/** One verdict row: ok true/false, or null when there is nothing to judge. */
const row = (label, value, ok, note) => ({ label, value, ok, note })

function analyse(seq, na, conc, mg, dntp, binds) {
  const gc = gcContent(seq)
  const tail = seq.slice(-5)
  const tailGc = [...tail].filter((c) => 'GC'.includes(c)).length
  const run = longestRun(seq)
  const hairpin = longestHairpin(seq)
  const dimer = longestComplementary(seq, seq)
  const long = seq.length >= MIN_TM_LENGTH
  const tm = long && na && conc ? tmNearestNeighbour(seq, { naMm: na, oligoNm: conc, mgMm: mg, dntpMm: dntp, target: binds }) : null
  return {
    seq, gc, tm, tmBasic: long ? tmBasic(seq) : null, mass: oligoMass(seq), long,
    // anything but A, C, G, T (IUPAC codes and stray letters alike) leaves Tm and mass undefined
    bad: [...new Set([...seq].filter((c) => !'ACGT'.includes(c)))],
    checks: [
      row('Length', `${seq.length} nt`, seq.length >= 18 && seq.length <= 30, seq.length < 18 ? 'Short primers bind less specifically; 18 to 30 nt is usual for PCR.' : seq.length > 30 ? 'Long for a PCR primer; 18 to 30 nt is usual.' : ''),
      row('GC content', gc === null ? '—' : `${fmt(gc * 100, 3)}%`, gc === null ? null : gc >= 0.4 && gc <= 0.6, gc !== null && (gc < 0.4 ? 'Low GC: weak binding, low Tm.' : gc > 0.6 ? 'High GC: stable, but prone to mispriming.' : '')),
      row('Last 5 bases (3′ end)', `${tail}, ${tailGc} G/C`, tailGc <= 3, tailGc > 3 ? 'Too many G/C at the 3′ end encourage mispriming.' : ''),
      row('3′ GC clamp', `ends in ${seq.slice(-1)}`, 'GC'.includes(seq.slice(-1)), 'GC'.includes(seq.slice(-1)) ? '' : 'A G or C at the 3′ end helps the polymerase hold on.'),
      row('Longest single-base run', `${run}`, run < 4, run >= 4 ? 'Runs of 4 or more can slip.' : ''),
      row('Hairpin stem', `${hairpin} bp`, hairpin < 4, hairpin >= 4 ? 'The primer can fold back on itself.' : ''),
      row('Self-dimer stretch', `${dimer} bp`, dimer < 5, dimer >= 5 ? 'Two copies can pair with each other.' : ''),
    ],
  }
}

function Verdict({ ok, note }) {
  if (ok === null) return <td />
  return <td><span className={ok ? 'seq-ok' : 'seq-warn'}>{ok ? 'OK' : 'Check'}</span>{note && <span className="seq-note"> {note}</span>}</td>
}

function Oligo({ title, a }) {
  const tmOk = a.tm !== null && a.tm >= 52 && a.tm <= 65
  return (
    <div className="seq-rec">
      <h3 className="ba-sub">{title}</h3>
      {a.bad.length > 0 && <Msg kind="warn">Tm and mass need A, C, G and T only. This primer also has: {a.bad.join(' ')}.</Msg>}
      {!a.long && <Msg kind="warn">Tm needs at least {MIN_TM_LENGTH} bases.</Msg>}
      {a.seq.length > 60 && <Msg kind="warn">Long for an oligo: melting-temperature models are built for primers up to about 60 nt.</Msg>}
      {a.tm !== null && (
        <Result>
          <div className="result-label">MELTING TEMPERATURE</div>
          <div className="result-value">{fmt(a.tm, 3)} °C</div>
          <div className="result-sub">nearest-neighbour · basic estimate {a.tmBasic === null ? '—' : `${fmt(a.tmBasic, 3)} °C`}{a.mass !== null && ` · ${fmt(a.mass, 5)} Da`}</div>
          {!tmOk && <div className="result-note">PCR primers usually sit between 52 and 65 °C.</div>}
        </Result>
      )}
      <table className="table seq-checks">
        <tbody>
          {a.checks.map((c) => (
            <tr key={c.label}>
              <th scope="row">{c.label}</th>
              <td>{c.value}</td>
              <Verdict ok={c.ok} note={c.note} />
            </tr>
          ))}
        </tbody>
      </table>
      <SeqBlock label="Reverse complement" note="(5′→3′)" seq={reverseComplement(a.seq)} />
    </div>
  )
}

export default function OligoCheck() {
  const [s, set, reset] = usePersist('oligo', INITIAL, CHOICES)
  const hrefFor = useToolLink()
  const na = parseNum(s.na), conc = parseNum(s.conc)
  const naOk = na !== null && !Number.isNaN(na) && na > 0
  const concOk = conc !== null && !Number.isNaN(conc) && conc > 0
  const mg = parseNum(s.mg), dntp = parseNum(s.dntp)
  const mgOk = mg === null || (!Number.isNaN(mg) && mg >= 0)
  const dntpOk = dntp === null || (!Number.isNaN(dntp) && dntp >= 0)
  const fwd = clean(s.fwd), rev = clean(s.rev)
  // hairpin and dimer scans grow with the square of the length; an oligo is short anyway
  const A = fwd && fwd.length <= MAX_OLIGO ? analyse(fwd, naOk ? na : 0, concOk ? conc : 0, mgOk ? mg ?? 0 : 0, dntpOk ? dntp ?? 0 : 0, s.binds) : null
  const B = rev && rev.length <= MAX_OLIGO ? analyse(rev, naOk ? na : 0, concOk ? conc : 0, mgOk ? mg ?? 0 : 0, dntpOk ? dntp ?? 0 : 0, s.binds) : null
  const pair = A && B ? { dTm: A.tm !== null && B.tm !== null ? Math.abs(A.tm - B.tm) : null, cross: longestComplementary(fwd, rev) } : null

  return (
    <div>
      <TextField label="Primer (5′→3′)" value={s.fwd} onChange={(v) => set({ fwd: v })} placeholder="e.g. AGCGGATAACAATTTCACACAGGA" />
      <TextField label="Second Primer, Optional (5′→3′)" value={s.rev} onChange={(v) => set({ rev: v })} placeholder="Reverse primer, written 5′→3′ as ordered" />
      <SegField label="Primer Binds To" value={s.binds} options={[{ value: 'template', label: 'A long template' }, { value: 'oligo', label: 'Its complementary oligo' }]} onChange={(v) => set({ binds: v, ...(s.mg === DEFAULTS[s.binds].mg && s.dntp === DEFAULTS[s.binds].dntp ? DEFAULTS[v] : {}) })} />
      <div className="grid-2">
        <NumField label="Sodium (mM)" value={s.na} onChange={(v) => set({ na: v })} presets={[50, 100]} />
        <NumField label={s.binds === 'oligo' ? 'Each Strand (nM)' : 'Primer Concentration (nM)'} value={s.conc} onChange={(v) => set({ conc: v })} presets={[250, 500]} />
      </div>
      <div className="grid-2">
        <NumField label="Magnesium (mM)" value={s.mg} onChange={(v) => set({ mg: v })} presets={[0, 1.5, 3]} />
        <NumField label="{dNTPs}, Total (mM)" value={s.dntp} onChange={(v) => set({ dntp: v })} presets={[0, 0.8]} />
      </div>
      {(!naOk || !concOk) && <Msg kind="error">Sodium and primer concentration must be numbers greater than zero.</Msg>}
      {(!mgOk || !dntpOk) && <Msg kind="error">Magnesium and dNTPs must be numbers, zero or more.</Msg>}
      {fwd.length > MAX_OLIGO && <Msg kind="error">The primer has {fwd.length} bases. Oligo Check handles up to {MAX_OLIGO}; use Sequence Tools for longer sequences.</Msg>}
      {rev.length > MAX_OLIGO && <Msg kind="error">The second primer has {rev.length} bases. Oligo Check handles up to {MAX_OLIGO}.</Msg>}
      {!fwd && !rev && naOk && concOk && <Msg>Paste a primer to get its melting temperature, GC content and a list of things to check.</Msg>}

      {A && <Oligo title={B ? 'Primer 1' : 'Primer'} a={A} />}
      {B && <Oligo title="Primer 2" a={B} />}
      {pair && (
        <div className="seq-rec">
          <h3 className="ba-sub">Primer Pair</h3>
          <table className="table seq-checks">
            <tbody>
              <tr>
                <th scope="row">Tm difference</th>
                <td>{pair.dTm === null ? '—' : `${fmt(pair.dTm, 3)} °C`}</td>
                <Verdict ok={pair.dTm === null ? null : pair.dTm <= 5} note={pair.dTm !== null && pair.dTm > 5 ? 'Within 5 °C lets both anneal at one temperature.' : ''} />
              </tr>
              <tr>
                <th scope="row">Cross-dimer stretch</th>
                <td>{pair.cross} bp</td>
                <Verdict ok={pair.cross < 5} note={pair.cross >= 5 ? 'The two primers can pair with each other.' : ''} />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {A && (
        <>
          <div className="field-hint"><strong>Melting temperature.</strong> Nearest-neighbour Tm uses the <Doi doi="10.1073/pnas.95.4.1460">SantaLucia 1998</Doi> parameters, the sodium correction of <Doi doi="10.1021/bi034621r">Owczarzy et al. 2004</Doi>, and, where Mg²⁺ outweighs the monovalent salt, the Mg²⁺ correction of <Doi doi="10.1021/bi702363u">Owczarzy et al. 2008</Doi> (dNTPs bind Mg²⁺ one to one). A long template assumes the primer far exceeds its target (PCR, sequencing); for a complementary oligo, enter the concentration of each strand.</div>
          <div className="field-hint"><strong>Basic estimate.</strong> 2 °C per A or T plus 4 °C per G or C below 14 bases (Thein &amp; Wallace 1986), and from 14 bases a GC-content formula; both assume about 50 mM sodium and do not adjust for salt.</div>
          <div className="field-hint"><strong>Hairpins and dimers.</strong> The checks count the longest run of Watson–Crick pairs (4 bp or more for a hairpin stem, 5 bp or more for a dimer), not a free-energy value.</div>
          <div className="field-hint"><strong>Primer-BLAST.</strong> Opens in a new tab with your primers filled in, which sends them to NCBI. Pick the organism and database there.</div>
        </>
      )}
      <Toolbar>
        {A && <a className="btn" href={hrefFor('primers')}>Resuspend a New Primer</a>}
        {A && <a className="btn" href={primerBlastUrl(fwd, B ? rev : '')} target="_blank" rel="noopener noreferrer">Check in NCBI Primer-BLAST ↗</a>}
        <ShareButton toolKey="oligo" state={s} />
        <ClearButton onClick={reset} label="Reset" />
      </Toolbar>
    </div>
  )
}
