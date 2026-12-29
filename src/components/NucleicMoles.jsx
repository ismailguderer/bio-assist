import { NumField, SegField, Msg, Result, SolveHint, Toolbar, ClearButton, ShareButton, usePersist, parseNum, readInputs, fmt, calcPlaceholder } from '../shared'
import { DNA_MASS, MOLES, toBase, fromBase } from '../units'
import { NUCLEIC, AVOGADRO } from '../data'

const INITIAL = { molecule: 'dsDNA', per: 'total', length: '', mass: '', massUnit: 'ng', moles: '', molesUnit: 'pmol', copies: '' }
const CHOICES = { molecule: Object.keys(NUCLEIC), per: ['total', 'conc'], massUnit: Object.keys(DNA_MASS), molesUnit: Object.keys(MOLES) }

export default function NucleicMoles() {
  const [s, set, reset] = usePersist('nucleic', INITIAL, CHOICES, undefined, ['per'])
  const m = NUCLEIC[s.molecule]
  const length = parseNum(s.length)
  const amount = readInputs(s, ['mass', 'moles', 'copies'], 1)

  let res = null
  if (length > 0 && amount.status === 'solve') {
    const mw = m.mw(length)
    const v = amount.values
    // base: g and mol; moles = mass ÷ MW, copies = moles × Avogadro
    const mol = v.mass !== null ? toBase(v.mass, DNA_MASS, s.massUnit) / mw
      : v.moles !== null ? toBase(v.moles, MOLES, s.molesUnit)
      : v.copies / AVOGADRO
    res = {
      missing: amount.missing,
      mw,
      mass: fromBase(mol * mw, DNA_MASS, s.massUnit),
      moles: fromBase(mol, MOLES, s.molesUnit),
      copies: mol * AVOGADRO,
    }
  }
  const ph = (k) => calcPlaceholder(res?.missing.includes(k), res?.[k])
  // as a concentration, every amount is per microlitre
  const conc = s.per === 'conc'
  const per = conc ? '/µL' : ''
  const units = (table) => Object.keys(table).map((u) => u + per)
  const bare = (u) => u.slice(0, u.length - per.length)

  return (
    <div className="split">
      <div>
      <SegField label="Molecule" value={s.molecule} options={Object.keys(NUCLEIC)} onChange={(molecule) => set({ molecule })} />
      <NumField label={`Length (${m.unit})`} value={s.length} onChange={(v) => set({ length: v })} />
      <SegField label="Calculate" value={s.per} options={[{ value: 'total', label: 'Amount' }, { value: 'conc', label: 'Concentration' }]} onChange={(v) => set({ per: v })} />
      <NumField label={conc ? 'Concentration' : 'Mass'} value={s.mass} onChange={(v) => set({ mass: v })}
        units={units(DNA_MASS)} unit={s.massUnit + per} onUnit={(u) => set({ massUnit: bare(u) })} placeholder={ph('mass')} />
      <NumField label={conc ? 'Molarity' : 'Moles'} value={s.moles} onChange={(v) => set({ moles: v })}
        units={units(MOLES)} unit={s.molesUnit + per} onUnit={(u) => set({ molesUnit: bare(u) })} placeholder={ph('moles')} />
      <NumField label={`Copies${per}`} value={s.copies} onChange={(v) => set({ copies: v })} placeholder={ph('copies')} />
      </div>

      <div className="answer">
      {length === null && <Msg example>Enter the length first.</Msg>}
      {length !== null && !(length > 0) && <Msg kind="error">Length must be a number greater than zero.</Msg>}
      {length > 0 && <SolveHint input={amount} need={1} total={3} />}
      {res && (
        <Result>
          <dl className="result-rows">
            {[
              ['mass', conc ? 'Concentration' : 'Mass', `${fmt(res.mass)} ${s.massUnit}${per}`],
              ['moles', conc ? 'Molarity' : 'Moles', `${fmt(res.moles)} ${s.molesUnit}${per}`],
              ['copies', 'Copies', `${fmt(res.copies, 3)}${per}`],
              ['mw', 'Molecular Weight',`${fmt(res.mw / 1000)} kDa`],
            ].map(([key, label, value]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd className={key === res.missing[0] ? 'result-value' : undefined}>{value}</dd>
                {key === 'mw' && <dd className="mol-note">(average for {s.molecule} of this length)</dd>}
              </div>
            ))}
          </dl>
        </Result>
      )}
      <Toolbar><ShareButton toolKey="nucleic" state={s} /><ClearButton onClick={reset} /></Toolbar>
      </div>
    </div>
  )
}
