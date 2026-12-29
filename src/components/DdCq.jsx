import { Fragment, useContext, useEffect, useRef, useState } from 'react'
import { TextAreaField, MultiSegField, Msg, Toolbar, CopyButton, ClearButton, ShareButton, usePersist, fmt, tsv, SegField, BenchContext } from '../shared'
import { usePrinting } from '../seqparts'
import { Plot } from '../charts'
import { dec } from '../decimal'
import {
  parseCq, summarise, relative, groups, guessControl, byGroup, withIds, isStandard, isBlank,
  formText, formEntries, addTechnical, addBiological, addSample, addTarget, addStandards, addNtc, lacking, renameEntry, fillCqs, newForm, splitNames, pasteCells, splitCqs, columnCqs, packForm, unpackForm, readableCq, progress,
  isWaiting, withWaiting, moveIds,
} from '../ddcq'
import { exampleData } from '../ddcqexample'
import { fileSvg, fileName, figureLegend, PAGE } from '../foldchart'
import { save, toPng, FigureMenu, DOWNLOAD, COPY } from '../figures'

const INITIAL = { mode: 'form', data: '', form: '', refs: '', controls: '', named: '', out: '', view: 'group', bars: 'sd' }
const CHOICES = { mode: ['paste', 'form'], view: ['group', 'sample'], bars: ['sd', 'sem'] }
const BLANK = { sample: '', target: '', cq: '' }
const HOUSEKEEPING = /^(gapdh|actb|(b-?|β-?)actin|18s( ?rrna)?|hprt1?|tbp|b2m|rpl\w+|ef1a?\w*|ubc|ppia|ywhaz|sdha|pgk1|gusb|hmbs)$/i
const SPREAD = 0.5   // replicate SD in cycles above which a sample is flagged

const list = (text) => text.split('\n').filter(Boolean)
const uniq = (a) => [...new Set(a)]
const f = (x, d = 2) => (x === null || x === undefined ? '—' : dec(x.toFixed(d).replace(/^-(?=0(\.0+)?$)/, '')))
const show = (fold) => (fold === null ? '—' : fmt(fold, 3))
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
const some = (items) => (items.length > 4 ? `${items.slice(0, 3).join(', ')} and ${items.length - 3} more` : items.join(', '))

async function saveCharts(figures, ext) {
  for (const { chart, name } of figures) {
    const svg = fileSvg(chart)
    save(ext === 'png' ? await toPng(svg) : new Blob([svg], { type: 'image/svg+xml' }), fileName(name, ext))
    await new Promise((done) => setTimeout(done, 300))   // browsers drop downloads that come all at once
  }
}
/** The chart of one gene, its file name and its figure legend. */
function figure({ target, results, groupOf, view, bars, controls, refs, out }) {
  const own = byGroup(results, groupOf)
  const single = view === 'sample'
  const chart = single
    ? {
        target, single, bars, refs, out, format: show,
        // one column per sample, those of a group side by side
        groups: own.flatMap(({ name }) => byGroup(results.filter((r) => groupOf[r.sample] === name), Object.fromEntries(results.map((r) => [r.sample, r.sample]))).map((g) => ({ ...g, group: name }))),
        controls: results.filter((r) => controls.includes(groupOf[r.sample])).map((r) => r.sample),
      }
    : { target, groups: own, bars, controls, refs, out, format: show }
  // the legend names the control group, not each of its samples
  return { target, own, chart, legend: figureLegend({ ...chart, controls }), name: single ? `${target}-by-sample` : target }
}

/** Fold change of one gene: the chart and the group values. */
function Gene({ target, own, chart, legend, open, onToggle }) {
  const head = useRef(null)
  const svg = open ? fileSvg(chart, PAGE) : ''
  // many columns scroll sideways before their names get too small to read: 13 px text on a drawing with 56 px text
  const wide = chart.single || chart.groups.length > 6
  const readable = wide ? Math.round(Number(svg.match(/width="(\d+)"/)?.[1] ?? 0) * 13 / 56) : 0
  // opened here rather than by the browser, so that only one gene is open; closing the one above moves this heading
  const toggle = (e) => { e.preventDefault(); onToggle(); requestAnimationFrame(() => head.current.scrollIntoView({ block: 'nearest' })) }
  return (
    <details className="seq-details ddcq-gene" open={open}>
      <summary ref={head} onClick={toggle}>{target}</summary>
      {open && (
        // a few short-named groups leave room for the values beside the chart
        <div className={`ddcq-result${!chart.single && own.length <= 6 && own.every((g) => g.name.length <= 10) ? ' ddcq-beside' : ''}`}>
          <div>
            {/* fileSvg escapes every name */}
            <div className="ddcq-chart" style={{ '--chart-min': `${readable}px` }} {...(wide && { tabIndex: 0, role: 'group', 'aria-label': `Chart of ${target}` })} dangerouslySetInnerHTML={{ __html: svg }} />
            <p className="field-hint ddcq-legend">{legend}</p>
          </div>
          <div className="table-scroll ddcq-values">
            <table className="table">
              <thead><tr><th>{target}</th><th className="num">n</th><th className="num">Range</th><th className="num">Fold</th></tr></thead>
              <tbody>{own.map((g) => (
                <tr key={g.name}>
                  <td>{g.name}</td>
                  <td className="num">{g.points.length === g.total ? g.total : `${g.points.length} of ${g.total}`}</td>
                  <td className="num">{g.points.length > 1 ? `${show(g.min)}–${show(g.max)}` : '—'}</td>
                  <td className="num highlight">{show(g.fold)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </details>
  )
}

const MOST_WELLS = 1536

/** Asks for the plan of a run and writes out its form, leaving only the Cq values to type. */
function NewForm({ swap, end, onCreate }) {
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState({ samples: '', biological: '3', targets: '', technical: '2' })
  const samples = splitNames(plan.samples), targets = splitNames(plan.targets)
  const biological = Number(plan.biological), technical = Number(plan.technical)
  const whole = (n) => Number.isInteger(n) && n > 0
  const wells = whole(biological) && whole(technical) ? samples.length * biological * targets.length * technical : 0
  const create = () => {
    onCreate(newForm({ samples, targets, biological, technical }))
    setOpen(false)
  }
  const field = (key, label, placeholder, number) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input className="input" autoComplete="off" spellCheck={false} inputMode={number ? 'numeric' : undefined} placeholder={placeholder} value={plan[key]}
        onChange={(e) => setPlan({ ...plan, [key]: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter' && key === 'technical' && wells > 0 && wells <= MOST_WELLS) create() }} />
    </label>
  )
  return (
    <div className="ddcq-new">
      <div className="ddcq-actions-top">
        <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>Create a New Form</button>
        {swap}
        {end}
      </div>
      {open && (
        <div className="ddcq-plan">
          <div className="ddcq-plan-grid">
            <div>
              {field('samples', 'Samples', 'WT, WT LPS, KO, KO LPS')}
              {field('targets', 'Genes', 'GAPDH, ACTB, IL6')}
            </div>
            <div>
              {field('biological', 'Biological Replicates', '3', true)}
              {field('technical', 'Technical Replicates', '2', true)}
            </div>
          </div>
          <p className="field-hint">
            {wells > MOST_WELLS ? `${wells} wells is more than the form holds (${MOST_WELLS}).`
              : wells ? `${plural(samples.length, 'sample')} × ${biological} × ${plural(targets.length, 'gene')} × ${technical} = ${plural(wells, 'well')}`
                : 'Separate names with commas.'}
          </p>
          <button type="button" className="btn btn-primary" disabled={!wells || wells > MOST_WELLS} onClick={create}>Create Form</button>
        </div>
      )}
    </div>
  )
}

/** One row per well. The buttons below add wells that are already named. */
function EntryForm({ entries, far, onChange, example }) {
  const box = useRef(null)
  const [active, setActive] = useState(null)   // the row the buttons act on
  const [focus, setFocus] = useState(null)   // the field to go to once it is there
  useEffect(() => {
    if (!focus) return
    box.current.querySelector(`[data-at="${focus}"]`)?.focus()
    setFocus(null)
  }, [focus])
  const at = active === null ? entries.length - 1 : Math.min(active, entries.length - 1)
  const row = entries[at]
  const named = entries.some((e) => e.sample.trim())   // nothing can be added before there is a sample
  const apply = ({ entries: next, focus: [i, key], moved }) => {
    onChange(next, moved)
    setActive(i)
    setFocus(`${i} ${key}`)
  }
  const remove = (i) => {
    onChange(entries.filter((_, j) => j !== i))
    setActive(null)
    setFocus(`${Math.max(0, i - 1)} cq`)
  }
  const edit = (i, key, value) => onChange(key === 'cq' ? entries.map((e, j) => (j === i ? { ...e, cq: value } : e)) : renameEntry(entries, i, key, value))
  const paste = (ev, i, key) => {
    const raw = ev.clipboardData.getData('text')
    const text = raw.trim()
    if (key === 'cq') {
      // rows of a spreadsheet go down the wells; the cells of one row are replicates in one well
      const values = columnCqs(raw)
      if ((!text.includes('\t') || text.includes('\n')) && values.length > 1) { ev.preventDefault(); onChange(fillCqs(entries, i, values)) }
      return
    }
    if (!/[\n\t]/.test(text)) return
    const filled = pasteCells(entries, i, key, raw)
    if (filled) { ev.preventDefault(); onChange(filled) }
  }
  const go = (i, k = 'cq') => { setActive(i); setFocus(`${i} ${k}`) }
  // Enter goes across a row and then down the Cq column; the arrows move along that column
  const keys = (ev, i, key) => {
    if (ev.nativeEvent.isComposing) return
    const step = key === 'cq' ? { ArrowUp: -1, ArrowDown: 1 }[ev.key] : undefined
    if (ev.key !== 'Enter' && !step) return
    ev.preventDefault()
    ev.stopPropagation()
    if (step) { if (entries[i + step]) go(i + step) }
    else if (key !== 'cq') go(i, key === 'sample' ? 'target' : 'cq')
    else if (ev.shiftKey) { if (i > 0) go(i - 1) }
    else if (i < entries.length - 1) go(i + 1)
    else if (entries[i].sample.trim() && entries[i].target.trim() && entries[i].cq.trim()) apply(addTechnical(entries, i))
  }
  const wells = progress(entries, active ?? -1)
  const noCq = () => {
    edit(at, 'cq', '-')
    if (at < entries.length - 1) go(at + 1)
  }
  const held = (e) => e.preventDefault()   // the field keeps the focus, and the phone its keypad
  const input = (e, i, key, label, placeholder) => {
    const wrong = key === 'cq' ? !splitCqs(e.cq).every(readableCq) : !e[key].trim() && e.cq.trim() !== ''
    const sd = key === 'cq' ? far[`${e.sample.trim()}\n${e.target.trim()}`] : undefined
    const note = sd ? `Replicates far apart, SD ${sd}` : undefined
    return (
      <input className={`input ddcq-${key}${sd ? ' ddcq-far' : ''}`} aria-description={note} title={note} enterKeyHint="next" data-at={`${i} ${key}`} aria-label={`${label}, row ${i + 1}`} aria-invalid={wrong || undefined} autoComplete="off" spellCheck={false}
        placeholder={i === 0 ? placeholder : ''} value={e[key]} inputMode={key === 'cq' ? 'decimal' : undefined} list={key === 'target' ? 'ddcq-targets' : undefined}
        onFocus={() => setActive(i)} onChange={(ev) => edit(i, key, ev.target.value)} onPaste={(ev) => paste(ev, i, key)}
        onKeyDown={(ev) => keys(ev, i, key)} />
    )
  }
  const add = (label, action, disabled) => <button type="button" className="btn" disabled={!named || disabled} onClick={() => apply(action())}>{label}</button>
  return (
    <div className="field" ref={box}>
      <div className="ddcq-row" aria-hidden="true">
        <span className="field-label">Sample</span><span className="field-label">Target</span><span className="field-label">Cq</span>
      </div>
      <datalist id="ddcq-targets">{uniq(entries.map((e) => e.target.trim()).filter(Boolean)).map((t) => <option key={t} value={t} />)}</datalist>
      <div className="ddcq-rows">
        {entries.map((e, i) => (
          <div className={`ddcq-row${i > 0 && e.sample !== entries[i - 1].sample ? ' ddcq-next' : ''}`} key={i}>
            {input(e, i, 'sample', 'Sample', 'WT_1')}
            {input(e, i, 'target', 'Target', 'GAPDH')}
            {input(e, i, 'cq', 'Cq', '18.10')}
            <button type="button" className="btn btn-icon" aria-label={`Remove row ${i + 1}`} disabled={entries.length === 1} onClick={() => remove(i)}>×</button>
          </div>
        ))}
      </div>
      {!named && <Msg>Fill in a sample name, target and Cq to start.{example && <>{' '}{example}</>}</Msg>}
      <div className="ddcq-keys" role="group" aria-label="Well entry">
        <button type="button" className="btn" disabled={active === null || row.cq.trim() !== ''} onMouseDown={held} onClick={noCq}>No Cq</button>
        <button type="button" className="btn" disabled={active === null || at >= entries.length - 1} onMouseDown={held} onClick={() => go(at + 1)}>Next Well</button>
      </div>
      {wells.done < wells.total && (
        <div className="ddcq-progress">
          <span>{wells.done} of {wells.total} Cq values entered</span>
          <button type="button" className="ddcq-go" onClick={() => go(wells.next)}>Next empty well</button>
        </div>
      )}
      <div className="ddcq-add">
        {add('Add Technical Replicate', () => addTechnical(entries, at), !row.sample.trim() || !row.target.trim())}
        {add('Add Biological Replicate', () => addBiological(entries, at), !row.sample.trim() || isStandard(row.sample.trim()) || isBlank(row.sample.trim()))}
        {add('Add New Sample', () => addSample(entries, at))}
        {add('Add New Target', () => addTarget(entries), !entries.some((e) => e.sample.trim() && e.target.trim()))}
        {add('Add Standards', () => addStandards(entries), !lacking(entries, isStandard).length)}
        {add('Add NTC', () => addNtc(entries), !lacking(entries, isBlank).length)}
      </div>
      <div className="field-hint">Number replicates WT_1, WT_2. No Cq: -</div>
    </div>
  )
}
function GroupInput({ sample, value, onChange }) {
  const [draft, setDraft] = useState(null)
  const commit = () => { if (draft !== null) { onChange(draft.trim()); setDraft(null) } }
  return (
    <input className="input" aria-label={`Group of ${sample}`} autoComplete="off" spellCheck={false} size={8} value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit() }} />
  )
}

/** The wells a warning names, each a way to its cell in the table of wells. */
function WellLinks({ items, onGo }) {
  const shown = items.length > 4 ? items.slice(0, 3) : items
  return <>
    {shown.map((x, i) => (
      <Fragment key={i}>{i > 0 && ', '}<button type="button" className="ddcq-go" onClick={() => onGo(x)}>{x.sample} {x.target}</button> ({x.note})</Fragment>
    ))}
    {items.length > shown.length && ` and ${items.length - shown.length} more`}
  </>
}

/** Every well as it was read: samples down, targets across. A click leaves a well out or takes it back. */
function Wells({ rows, wells, out, onOut, samples, groupOf, onGroup }) {
  const targets = uniq(rows.map((r) => r.target))
  const others = uniq(rows.map((r) => r.sample)).filter((x) => !samples.includes(x))
  const byCell = {}
  for (const r of rows) (byCell[`${r.sample}\n${r.target}`] ??= []).push(r)
  const cell = (sample, target) => {
    const own = byCell[`${sample}\n${target}`] ?? []
    const none = own.filter((r) => r.cq === null).length
    const { sd } = wells[`${sample}\n${target}`] ?? {}
    return (
      <td key={target} tabIndex={-1} data-cell={`${sample}\n${target}`}>
        <div className="ddcq-wells">
          {own.filter((r) => r.cq !== null).map((r) => (
            <button key={r.id} type="button" aria-pressed={!out.includes(r.id)} aria-label={`${sample} ${target} Cq ${f(r.cq)}`} title={out.includes(r.id) ? 'Take back' : 'Leave out'} onClick={() => onOut(r.id)}>{f(r.cq)}</button>
          ))}
          {none > 0 && <span className="ddcq-none">no Cq{none > 1 && ` × ${none}`}</span>}
          {sd > SPREAD && <span className="ddcq-sd">SD {f(sd)}</span>}
        </div>
      </td>
    )
  }
  return (
    <div className="table-scroll">
      <table className="table ddcq-read">
        <thead><tr><th>Sample</th><th>Group</th>{targets.map((t) => <th key={t}>{t}</th>)}</tr></thead>
        <tbody>
          {samples.map((x) => (
            <tr key={x}><td>{x}</td><td><GroupInput sample={x} value={groupOf[x]} onChange={(g) => onGroup(x, g)} /></td>{targets.map((t) => cell(x, t))}</tr>
          ))}
          {others.map((x) => (
            <tr key={x}><td>{x}</td><td className="ddcq-none">{isStandard(x) ? 'Standard' : 'Negative control'}</td>{targets.map((t) => cell(x, t))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DdCq() {
  const printing = usePrinting()
  const [s, set, reset] = usePersist('ddcq', INITIAL, CHOICES)
  const [chosenGene, setChosenGene] = useState()   // undefined: the first one; null: all closed
  const table = useRef(null)
  const bench = useContext(BenchContext)
  const [other, setOther] = useState(null)   // the version not on screen, after a new form replaced a filled one
  const swap = () => {
    const { state, held, put } = bench.tool.current
    put(other.state, other.held)
    setOther({ state, held, old: !other.old })
  }
  const { rows: read, skipped, all, omitted, missing } = parseCq(s.data)
  const rows = withIds(read)
  const out = list(s.out).filter((id) => rows.some((r) => r.id === id))
  const data = summarise(rows, out)
  const toForm = (list) => list.map(({ sample, target, cq }) => ({ sample, target, cq: cq === null ? '-' : typeof cq === 'number' ? dec(String(cq)) : cq }))
  // the form's own rows stand while they still say what the text says; otherwise they are read from the text
  const stored = unpackForm(s.form)
  const current = stored.length > 0 && (formText(stored) === s.data || JSON.stringify(parseCq(formText(stored)).all) === JSON.stringify(all))
  const entries = current ? stored : all.length ? toForm(all) : [BLANK]
  // wells still waiting for a Cq are only in the form
  const waiting = current ? entries.filter(isWaiting) : []

  // a choice made by hand is never replaced by a guess; '\n': everything deselected by hand
  const picked = (text, all, guess) => (text ? list(text).filter((x) => all.includes(x)) : guess)
  const { samples } = data
  const named = Object.fromEntries(list(s.named).map((l) => l.split('\t')))
  const groupOf = groups(samples, named)
  const names = uniq(samples.map((x) => groupOf[x]))
  const refs = picked(s.refs, data.targets, data.targets.filter((t) => HOUSEKEEPING.test(t)))
  const controls = picked(s.controls, names, [guessControl(names)].filter(Boolean))
  const toggle = (key, now, value) => set({ [key]: (now.includes(value) ? now.filter((x) => x !== value) : [...now, value]).join('\n') || '\n' })
  const namedText = (named) => Object.entries(named).filter(([, g]) => g).map((e) => e.join('\t')).join('\n')
  // the control group stays the control under its new name
  const follow = (old, now, sample) => controls.includes(old) && !Object.values(now).includes(old)
    && { controls: uniq(controls.map((c) => (c === old ? now[sample] : c))).join('\n') }
  const rename = (sample, group) => {
    const next = { ...named, [sample]: group }
    set({ named: namedText(next), ...follow(groupOf[sample], groups(samples, next), sample) })
  }
  const editForm = (next, moved) => {
    const patch = { form: packForm(next), data: formText(next), out: moveIds(list(s.out), entries, next).join('\n') }
    if (!moved) return set(patch)
    const { [moved.from]: group, ...others } = named
    const names = group ? { ...others, [moved.to]: group, [moved.next]: group } : named
    const now = groups(samples.map((x) => (x === moved.from ? moved.to : x)), names)
    set({ ...patch, named: namedText(names), ...(s.controls && follow(groupOf[moved.from], now, moved.to)) })
  }
  // the text holds only wells with a Cq, so the waiting ones are kept beside it
  const editText = (data) => set({ data, form: data.trim() && waiting.length ? packForm(withWaiting(toForm(parseCq(data).all), waiting)) : '' })

  const results = samples.length ? relative(data, refs, samples.filter((x) => controls.includes(groupOf[x]))) : []
  const genes = uniq(results.filter((r) => r.log2 !== null).map((r) => r.target))

  const figures = genes.map((t) => figure({ target: t, results: results.filter((r) => r.target === t), groupOf, view: s.view, bars: s.bars, controls, refs,
    out: rows.filter((r) => out.includes(r.id) && (r.target === t || refs.includes(r.target))).length }))

  const openGene = chosenGene === null || genes.includes(chosenGene) ? chosenGene : genes[0]

  const wells = Object.entries(data.wells).map(([key, w]) => { const [sample, target] = key.split('\n'); return { key, sample, target, ...w } })
  const spread = wells.filter((w) => w.sd > SPREAD).map((w) => ({ ...w, note: `SD ${f(w.sd)}` }))
  const undetermined = wells.filter((w) => w.missing).map((w) => ({ ...w, note: `${w.missing} of ${w.n + w.missing}` }))
  const far = Object.fromEntries(spread.map((w) => [w.key, f(w.sd)]))
  // opens the table of wells and waits for the cell to be drawn
  const goTo = ({ sample, target }, tries = 20) => {
    const details = table.current.querySelector('details')
    details.open = true
    const cell = [...details.querySelectorAll('[data-cell]')].find((x) => x.dataset.cell === `${sample}\n${target}`)
    if (cell) { cell.focus({ preventScroll: true }); cell.scrollIntoView({ block: 'center', inline: 'nearest' }) }
    else if (tries) requestAnimationFrame(() => goTo({ sample, target }, tries - 1))
  }
  const unreferenced = uniq(results.map((r) => r.sample)).filter((x) => refs.some((r) => (data.wells[`${x}\n${r}`]?.mean ?? null) === null))
  const uncontrolled = refs.length && controls.length ? uniq(results.map((r) => r.target)).filter((t) => !genes.includes(t)) : []
  const curves = Object.entries(data.curves)
  const off = curves.filter(([, c]) => c.efficiency < 0.9 || c.efficiency > 1.1).map(([t]) => t)
  const assumed = uniq([...refs, ...genes]).filter((t) => !data.curves[t])

  const standards = uniq(rows.map((r) => r.sample).filter(isStandard)).length
  const blanks = rows.filter((r) => isBlank(r.sample)).length
  const understood = [
    plural(rows.length, 'well'), plural(samples.length, 'sample'), plural(uniq(rows.map((r) => r.target)).length, 'target'),
    standards && plural(standards, 'standard'), blanks && plural(blanks, 'negative control'), omitted && `${omitted} omitted in the file`, out.length && `${out.length} left out`,
  ].filter(Boolean).join(' · ')

  const text = tsv([['Sample', 'Group', 'Target', 'n', 'Mean Cq', 'SD', 'ΔCq', 'ΔΔCq', 'Fold change'],
    ...results.map((r) => [r.sample, groupOf[r.sample], r.target, r.n, f(r.mean), f(r.sd), f(r.dcq), f(r.ddcq), show(r.fold)])])

  const warnings = [
    data.ntc.length > 0 && ['ntc', <>Signal in a negative control: <WellLinks items={data.ntc.map((r) => ({ ...r, note: `Cq ${f(r.cq)}` }))} onGo={goTo} />.</>],
    spread.length > 0 && ['spread', <>Replicates far apart: <WellLinks items={spread} onGo={goTo} />.</>],
    undetermined.length > 0 && ['none', <>No Cq, left out of the mean: <WellLinks items={undetermined} onGo={goTo} />.</>],
    unreferenced.length > 0 && ['ref', `No reference value, so no result: ${some(unreferenced)}.`],
    uncontrolled.length > 0 && ['control', `No value in the control group, so no result: ${some(uncontrolled)}.`],
    data.unfit.length > 0 && ['unfit', `No standard curve for ${some(data.unfit)}: it needs three quantities and a falling line.`],
    off.length > 0 && ['off', `Efficiency outside 90–110 %: ${some(off)}.`],
  ].filter(Boolean)
  const efficiencies = curves.map(([, c]) => c.efficiency * 100)
  const span = uniq([f(Math.min(...efficiencies), 1), f(Math.max(...efficiencies), 1)]).join('–')

  const hasInput = Boolean(s.data.trim()) || entries.some((e) => e.sample.trim() || e.target.trim() || e.cq.trim())
  // only what belongs to the data in the link: names and wells of an earlier run stay here
  const kept = (text, all) => text && (list(text).filter((x) => all.includes(x)).join('\n') || '\n')
  const toShare = {
    ...s, out: out.join('\n'), refs: kept(s.refs, data.targets), controls: kept(s.controls, names),
    named: list(s.named).filter((l) => samples.includes(l.split('\t')[0])).join('\n'),
    ...(!waiting.length && { data: all.length ? formText(formEntries(all)) : s.data, form: '' }),
  }

  // a paste over the whole box is another run: what was chosen for the last one goes
  const replaced = ({ target: box }) => {
    if (box.selectionStart === 0 && box.selectionEnd === box.value.length) set({ refs: '', controls: '', named: '', out: '', form: '' })
  }

  const example = !hasInput && <button type="button" className="text-btn" onClick={() => set({ ...INITIAL, mode: s.mode, data: exampleData() })}>Example</button>

  return (
    <div className={genes.length > 0 ? 'ddcq-done' : undefined}>
      <div className="ddcq-input">
      <NewForm
        swap={other && !bench?.undo && <button type="button" className="btn" onClick={swap}>{other.old ? 'Redo' : 'Undo'}</button>}
        end={<SegField label="Input" value={s.mode} options={[{ value: 'form', label: 'Form' }, { value: 'paste', label: 'Paste' }]} onChange={(mode) => set({ mode })} />}
        onCreate={(next) => {
        setOther(hasInput ? { state: bench.tool.current.state, held: bench.tool.current.held, old: false } : null)
        bench?.setUndo(null)
        set({ ...INITIAL, mode: 'form', form: packForm(next) })
        requestAnimationFrame(() => setTimeout(() => document.querySelector('[data-at="0 cq"]')?.focus(), 0))
      }} />
      {s.mode === 'form'
        ? <EntryForm entries={entries} far={far} example={example} onChange={editForm} />
        : <TextAreaField label="Cq Values" value={s.data} onChange={editText} onPaste={replaced} rows={6} placeholder={'Sample\tTarget\tCq\nWT1\tGAPDH\t18.1\nWT1\tIL6\t27.9'}
            hint="Instrument export, or sample, target and Cq. Standards: STD 100, STD 10… · No-template control: NTC" />}
      {s.mode === 'paste' && !s.data.trim() && <Msg>Paste your Cq values to start.{example && <>{' '}{example}</>}</Msg>}
      </div>
      {missing.length > 0 && <Msg kind="error">The header has no {missing[0] === 'cq' ? 'Cq' : missing[0]} column.</Msg>}
      {skipped.length > 0 && <Msg kind="warn">{plural(skipped.length, 'line')} not read: {some(skipped.map((l) => `“${l.replace(/\s+/g, ' ').slice(0, 60)}”`))}.</Msg>}

      {rows.length > 0 && (
        <div ref={table} className="ddcq-input">
          <Plot title={understood} defaultOpen={samples.length <= 8}>
            <Wells rows={rows} wells={data.wells} out={out} samples={samples} groupOf={groupOf} onGroup={rename} onOut={(id) => set({ out: (out.includes(id) ? out.filter((x) => x !== id) : [...out, id]).join('\n') })} />
          </Plot>
        </div>
      )}

      {warnings.length > 0 && <Msg kind="warn">{warnings.map(([k, w]) => <p key={k}>{w}</p>)}</Msg>}

      {samples.length > 0 && (
        <div className={`grid-2 ddcq-picks${names.length > 4 || data.targets.length > 6 ? ' ddcq-many' : ''}`}>
          <MultiSegField label="Reference Genes" values={refs} options={data.targets.map((t) => ({ value: t, label: t }))} onToggle={(t) => toggle('refs', refs, t)} />
          <MultiSegField label="Control Group" values={controls} options={names.map((x) => ({ value: x, label: x }))} onToggle={(x) => toggle('controls', controls, x)}
            hint={!s.controls && controls.length > 0 && `${controls[0]} was taken as the control from its name.`} />
        </div>
      )}

      {samples.length > 0 && !(refs.length && controls.length) && <Msg>Pick {[!refs.length && 'a reference gene', !controls.length && 'the control group'].filter(Boolean).join(' and ')}.</Msg>}
      {samples.length > 0 && refs.length > 0 && !results.length && <Msg>Every target is a reference gene.</Msg>}
      {genes.length > 0 && (
        <div className="ddcq-view">
          <SegField label="Chart" value={s.view} options={[{ value: 'group', label: 'By Group' }, { value: 'sample', label: 'By Sample' }]} onChange={(view) => set({ view })} />
          <SegField label="Error Bars" value={s.bars} options={[{ value: 'sd', label: 'SD' }, { value: 'sem', label: 'SEM' }]} onChange={(bars) => set({ bars })} />
          <div className="ddcq-actions" role="group" aria-label="Save and copy">
            <FigureMenu icon={DOWNLOAD} text="PNG" label="Save PNG" done="Saved" figures={figures} run={(chosen) => saveCharts(chosen, 'png')} />
            <FigureMenu icon={DOWNLOAD} text="SVG" label="Save SVG" done="Saved" figures={figures} run={(chosen) => saveCharts(chosen, 'svg')} />
            <FigureMenu icon={COPY} text="Legend" label="Copy Legend" done="Copied" figures={figures} run={(chosen) => navigator.clipboard.writeText(chosen.map((x) => x.legend).join('\n\n'))} />
          </div>
        </div>
      )}
      {figures.map((x) => <Gene key={x.target} {...x} open={printing || x.target === openGene} onToggle={() => setChosenGene(x.target === openGene ? null : x.target)} />)}
      {genes.length > 0 && assumed.length > 0 && <p className="field-hint ddcq-note">{curves.length ? `Fold is corrected for efficiency; 100 % assumed for ${assumed.join(', ')}.` : '100 % efficiency assumed.'}</p>}

      {curves.length > 0 && (
        <Plot title={`Standard curves · efficiency ${span} %`} defaultOpen>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Target</th><th className="num">Slope</th><th className="num">R²</th><th className="num">Efficiency</th></tr></thead>
              <tbody>{curves.map(([t, c]) => (
                <tr key={t}><td>{t}</td><td className="num">{f(c.slope)}</td><td className="num">{f(c.r2, 3)}</td><td className="num highlight">{f(c.efficiency * 100, 1)} %</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Plot>
      )}

      {genes.length > 0 && (
        <div className="ddcq-last">
        <Plot title="Values by sample" force={printing}>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Sample</th><th>Target</th><th className="num">n</th><th className="num">Cq</th><th className="num">SD</th><th className="num">ΔCq</th><th className="num">ΔΔCq</th><th className="num">Fold</th></tr></thead>
              <tbody>{results.map((r) => (
                <tr key={`${r.sample} ${r.target}`}>
                  <td>{r.sample}</td><td>{r.target}</td><td className="num">{r.n}</td><td className="num">{f(r.mean)}</td><td className="num">{f(r.sd)}</td>
                  <td className="num">{f(r.dcq)}</td><td className="num">{f(r.ddcq)}</td><td className="num highlight">{show(r.fold)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Plot>
        </div>
      )}

      {(hasInput || bench?.undo) && <Toolbar>{genes.length > 0 && <CopyButton text={text} />}<ShareButton toolKey="ddcq" state={toShare} /><ClearButton onClick={reset} /></Toolbar>}
    </div>
  )
}
