import { useState, useId } from 'react'
import { linkQuery } from '../links'
import { NumField, SelectField, TextField, Units, Msg, Toolbar, CopyButton, ClearButton, ShareButton, usePersist, useNumberText, parseNum, fmt, fmtVol, tsv, MIN_PIPETTE_UL } from '../shared'
import { MIX_TEMPLATES } from '../data'
import { share } from '../bench'
import { dec } from '../decimal'

const KINDS = [
  { value: 'conc', label: 'Stock → Final' },
  { value: 'fixed', label: 'Fixed µL per rxn' },
  { value: 'tube', label: 'Added per tube' },
  { value: 'fill', label: 'Water (fills up)' },
]
const CONC_UNITS = ['×', 'µM', 'mM', 'nM', 'U/µL', 'ng/µL', '%']

const fromTemplate = (t) => ({ rxnVol: t.rxnVol, components: t.components.map((c) => ({ ...c })) })

const INITIAL = {
  template: 'pcr', n: '8', extra: '10', saveName: '',
  ...fromTemplate(MIX_TEMPLATES.pcr),
  loadedTemplate: 'pcr',
  saved: {},
}

const templates = (s) => [...Object.keys(MIX_TEMPLATES), ...Object.keys(s.saved ?? {})]
const CHOICES = { template: templates, loadedTemplate: templates }

function templateFor(s, key) {
  if (MIX_TEMPLATES[key]) return MIX_TEMPLATES[key]
  if (s.saved[key]) return s.saved[key]
  return null
}

/** A link may name a template without its components (from the qPCR plate): load that template's recipe. */
function withTemplate(s) {
  const t = s.loadedTemplate !== s.template && templateFor(s, s.template)
  return t ? { ...s, ...fromTemplate(t), loadedTemplate: s.template } : s
}

/** A component without the inputs its type does not use, for a link. */
function usedInputs({ stock, final, unit, vol, ...c }) {
  if (c.kind === 'conc') return { ...c, stock, final, unit }
  return c.kind === 'fill' ? c : { ...c, vol }
}

/** Volume per reaction of each component, the water fill, and any errors. */
function compute(s) {
  const n = parseNum(s.n)
  const extra = parseNum(s.extra)
  const rv = parseNum(s.rxnVol)
  if (n === null || extra === null || rv === null) return { error: 'Fill in reactions, extra %, and reaction volume.' }
  if (!Number.isInteger(n) || n < 1) return { error: 'Number of reactions must be a whole number of at least 1.' }
  if (Number.isNaN(extra) || extra < 0) return { error: 'Extra % must be zero or more.' }
  if (!(rv > 0)) return { error: 'Reaction volume must be greater than zero.' }
  if (s.components.filter((c) => c.kind === 'fill').length > 1) return { error: 'Only one component can be the water fill.' }

  const rows = []
  for (const c of s.components) {
    const label = c.name.trim() || 'Unnamed component'
    if (c.kind === 'conc') {
      const stock = parseNum(c.stock)
      const final = parseNum(c.final)
      if (!(stock > 0) || !(final > 0)) return { error: `${label}: enter stock and final concentrations greater than zero.` }
      if (final >= stock) return { error: `${label}: the final concentration must be lower than the stock.` }
      rows.push({ ...c, label, perRxn: (final / stock) * rv })
    } else if (c.kind === 'fixed' || c.kind === 'tube') {
      const vol = parseNum(c.vol)
      if (vol === null || Number.isNaN(vol) || vol < 0) return { error: `${label}: enter a volume of zero or more.` }
      rows.push({ ...c, label, perRxn: vol })
    } else {
      rows.push({ ...c, label, perRxn: 0 })
    }
  }
  const used = rows.filter((r) => r.kind !== 'fill').reduce((sum, r) => sum + r.perRxn, 0)
  const fill = rows.find((r) => r.kind === 'fill')
  if (fill) fill.perRxn = Math.abs(rv - used) < 1e-9 ? 0 : rv - used
  const total = n * (1 + extra / 100)
  const mix = rows.filter((r) => r.kind !== 'tube')
  const tube = rows.filter((r) => r.kind === 'tube')
  return {
    n, total, rv, mix, tube,
    aliquot: mix.reduce((sum, r) => sum + r.perRxn, 0),
    overfull: fill ? fill.perRxn < 0 : used > rv + 1e-9,
    sumOff: !fill && Math.abs(used - rv) > 1e-9,
  }
}

function ComponentRow({ c, label, onChange, onRemove }) {
  const id = useId()
  const stock = useNumberText(c.stock ?? '', (v) => onChange({ stock: v }))
  const final = useNumberText(c.final ?? '', (v) => onChange({ final: v }))
  const vol = useNumberText(c.vol ?? '', (v) => onChange({ vol: v }))
  const notes = (c.kind === 'conc' ? [stock.note, final.note] : c.kind === 'fill' ? [] : [vol.note]).filter(Boolean)
  return (
    <div className="mm-row" role="group" aria-label={label}>
      <div className="mm-head">
        <input className="input" aria-label="Component name" value={c.name} onChange={(e) => onChange({ name: e.target.value })} />
        <select className="select" aria-label={`${c.name || 'Component'} type`} value={c.kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        <button type="button" className="btn btn-icon" aria-label={`Remove ${c.name || 'component'}`} onClick={onRemove}>×</button>
      </div>
      {c.kind === 'conc' && (
        <div className="mm-body">
          <label htmlFor={`${id}s`}>Stock</label>
          <input id={`${id}s`} className="input" inputMode="decimal" value={stock.text} onChange={stock.onChange} />
          <label htmlFor={`${id}f`}>Final</label>
          <input id={`${id}f`} className="input" inputMode="decimal" value={final.text} onChange={final.onChange} />
          <select className="select" aria-label={`${c.name || 'Component'} unit`} value={c.unit ?? '×'} onChange={(e) => onChange({ unit: e.target.value })}>
            {CONC_UNITS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </div>
      )}
      {(c.kind === 'fixed' || c.kind === 'tube') && (
        <div className="mm-body">
          <label htmlFor={`${id}v`}><Units>Volume (µL)</Units></label>
          <input id={`${id}v`} className="input" inputMode="decimal" value={vol.text} onChange={vol.onChange} />
        </div>
      )}
      {c.kind === 'fill' && <div className="mm-note">Fills each reaction up to the reaction volume.</div>}
      {notes.map((n, i) => <div key={i} className="field-hint input-note" role="status">{n}</div>)}
    </div>
  )
}

export default function MasterMix() {
  // read before usePersist takes the link out of the address: the qPCR plate sends a count but no recipe
  const [fromPlate] = useState(() => {
    const q = new URLSearchParams(linkQuery(location))
    return q.get('tool') === 'mastermix' && q.has('n') && !q.has('components')
  })
  const [s, set] = usePersist('mastermix', INITIAL, CHOICES, withTemplate)
  const builtIn = MIX_TEMPLATES[s.template]
  const edited = fromPlate && builtIn && JSON.stringify(fromTemplate(builtIn)) !== JSON.stringify({ rxnVol: s.rxnVol, components: s.components })

  const r = compute(s)
  const setComponent = (i, patch) => set({ components: s.components.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const loadTemplate = (key) => set({ template: key, ...fromTemplate(templateFor(s, key)), loadedTemplate: key })
  const saveTemplate = () => {
    const name = s.saveName.trim()
    const key = `saved:${name}`
    set({ saved: { ...s.saved, [key]: { name, rxnVol: s.rxnVol, components: s.components } }, template: key, loadedTemplate: key, saveName: '' })
  }
  // restores the template's recipe and the default run size
  const resetAll = () => {
    const key = templateFor(s, s.template) ? s.template : 'pcr'
    set({ template: key, ...fromTemplate(templateFor(s, key)), loadedTemplate: key, n: INITIAL.n, extra: INITIAL.extra, saveName: '' })
  }
  const removeSaved = () => {
    const { [s.template]: _, ...rest } = s.saved
    set({ saved: rest })
    loadTemplate('pcr')
  }
  const options = [
    ...Object.entries(MIX_TEMPLATES).map(([value, t]) => ({ value, label: t.name })),
    ...Object.entries(s.saved).map(([value, t]) => ({ value, label: `★ ${t.name}` })),
  ]
  // a saved template exists only in this browser, so the link carries its components under a built-in name
  const shareTemplate = MIX_TEMPLATES[s.template] ? s.template : 'pcr'
  const ready = r.mix && !r.overfull
  // mix components are pipetted once, as the total for all reactions
  const tiny = ready ? r.mix.filter((c) => c.perRxn * r.total > 1e-9 && c.perRxn * r.total < MIN_PIPETTE_UL) : []
  const times = ready && fmt(r.total, Math.max(4, String(Math.floor(r.total)).length + 1))
  const text = ready && tsv([
    ['Component', 'Per rxn (µL)', `×${times} (µL)`],
    ...r.mix.map((c) => [c.label, fmtVol(c.perRxn), fmtVol(c.perRxn * r.total)]),
    ['Master mix total', fmtVol(r.aliquot), fmtVol(r.aliquot * r.total)],
    ...r.tube.map((c) => [`${c.label} (per tube)`, fmtVol(c.perRxn), '']),
  ])

  return (
    <div className="mm-cols">
      <div className="mm-in">
      <SelectField label="Template" value={s.template} onChange={loadTemplate} options={options} />
      {edited && <Msg kind="warn">This is your edited recipe, not the built-in one. <button type="button" className="text-btn" onClick={() => set(fromTemplate(builtIn))}>Use the Built-in Recipe</button></Msg>}
      <div className="grid-3 mm-settings">
        <NumField label="# Reactions" value={s.n} onChange={(n) => set({ n })} />
        <NumField label="Extra %" value={s.extra} onChange={(extra) => set({ extra })} presets={[0, 10]} presetSuffix="%" />
        <NumField label="Rxn Vol (µL)" value={s.rxnVol} onChange={(rxnVol) => set({ rxnVol })} />
      </div>

      <div className="field-label" style={{ marginTop: 8 }}>Components</div>
      {s.components.map((c, i) => (
        <ComponentRow key={i} c={c} label={c.name.trim() || `Component ${i + 1}`} onChange={(patch) => setComponent(i, patch)}
          onRemove={() => set({ components: s.components.filter((_, j) => j !== i) })} />
      ))}
      <Toolbar>
        <button type="button" className="btn" onClick={() => set({ components: [...s.components, { name: '', kind: 'fixed', vol: '1' }] })}>Add Component</button>
      </Toolbar>
      </div>

      <div className="mm-out">
      {r.error && <Msg kind="error">{r.error}</Msg>}
      {r.overfull && <Msg kind="error">The components exceed the reaction volume. Lower some volumes or raise the reaction volume.</Msg>}
      {ready && (
        <div data-answer={`MASTER MIX, ×${times}|${fmtVol(r.aliquot * r.total)} µL`} style={{ marginTop: 16, overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Master Mix</th><th className="num"><Units>Per rxn (µL)</Units></th><th className="num">×{times} <Units>(µL)</Units></th></tr></thead>
            <tbody>
              {r.mix.map((c, i) => (
                <tr key={i} className="share" style={share(c.perRxn, r.aliquot)}><td>{c.label}</td><td className="num">{fmtVol(c.perRxn)}</td><td className="num highlight">{fmtVol(c.perRxn * r.total)}</td></tr>
              ))}
              <tr><td className="total">Total</td><td className="num total">{fmtVol(r.aliquot)}</td><td className="num total">{fmtVol(r.aliquot * r.total)}</td></tr>
            </tbody>
          </table>
          <ol className="steps">
            <li>Combine the components above into one master mix.</li>
            <li>Pipette <strong>{fmtVol(r.aliquot)} µL</strong> master mix into each of {r.n} tubes.</li>
            {r.tube.map((c, i) => <li key={i}>Add <strong>{fmtVol(c.perRxn)} µL</strong> {c.label} to each tube.</li>)}
          </ol>
          {r.sumOff && <Msg kind="warn">Without a water fill, the components add up to {fmtVol(r.aliquot + r.tube.reduce((x, c) => x + c.perRxn, 0))} µL, not {fmtVol(r.rv)} µL.</Msg>}
          {tiny.length > 0 && (
            <Msg kind="warn">Below {dec(MIN_PIPETTE_UL)} µL in the master mix: {tiny.map((c) => c.label).join(', ')}. Dilute that stock first, or make mix for more reactions.</Msg>
          )}
          {r.tube.some((c) => c.perRxn > 0 && c.perRxn < MIN_PIPETTE_UL) && (
            <Msg kind="warn">Below {dec(MIN_PIPETTE_UL)} µL, pipetting is inaccurate. Dilute the sample and add a larger volume instead.</Msg>
          )}
        </div>
      )}

      <div className="row save-row" style={{ marginTop: 24 }}>
        <TextField label="Save as Template" value={s.saveName} onChange={(saveName) => set({ saveName })} placeholder="e.g. My qPCR" />
        <button type="button" className="btn" disabled={!s.saveName.trim()} onClick={saveTemplate}>{s.saved[`saved:${s.saveName.trim()}`] ? 'Replace' : 'Save'}</button>
      </div>
      <Toolbar>
        {ready && <CopyButton text={text} />}
        <ShareButton toolKey="mastermix" state={{ ...s, template: shareTemplate, loadedTemplate: shareTemplate, saveName: '', components: s.components.map(usedInputs) }} />
        {s.saved[s.template] && <button type="button" className="btn" onClick={removeSaved}>Delete Template</button>}
        <ClearButton onClick={resetAll} label="Reset" />
      </Toolbar>
      </div>
    </div>
  )
}
