import { toolHref, linkQuery, cleanHref, packQuery } from './links'
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import { dec, getDecimal, group, inputNote, toCanonical, toDisplay } from './decimal'
import { exampleFor } from './examples'

/** Volumes below this many µL cannot be pipetted accurately. */
export const MIN_PIPETTE_UL = 0.5

/** Parse user input: accepts "0,5", "0.5" and "10,000"; empty -> null; garbage -> NaN. */
export function parseNum(text) {
  const raw = String(text ?? '').trim()
  // comma-grouped thousands ("10,000", "1,500.5"); a leading 0 ("0,500") stays a decimal comma
  const t = /^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.')
  if (t === '') return null
  const n = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : NaN
  return Number.isFinite(n) ? n : NaN
}

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }

/** General number: `sig` significant digits; scientific notation for very large or small values. */
export function fmt(n, sig = 4) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  if (n === 0) return '0'
  const a = Math.abs(n)
  if (a >= 1e6 || a < 1e-3) {
    const [m, e] = n.toExponential(sig - 1).split('e')
    return dec(`${parseFloat(m)} × 10${String(Number(e)).replace(/./g, (c) => SUP[c])}`)
  }
  return dec(parseFloat(n.toPrecision(sig)))
}

/** Pipetting volume in µL: 0.01 µL steps below 10 µL, 0.1 µL above. */
export function fmtVol(ul) {
  if (!Number.isFinite(ul)) return '—'
  // a real but tiny volume must not be printed as 0 (1e-9 and below is floating-point noise)
  if (Math.abs(ul) > 1e-9 && Math.abs(ul) < 0.005) return fmt(ul, 2)
  return dec(parseFloat(ul.toFixed(Math.abs(ul) < 10 ? 2 : 1)))
}

/** Volume in mL shown as µL below 1 mL. */
export const fmtMl = (ml) => (ml < 1 ? `${fmtVol(ml * 1000)} µL` : `${fmt(ml)} mL`)

/** Whole number with thousands separators. */
export const fmtInt = (n) => (Number.isFinite(n) ? group(Math.round(n)) : '—')

/** Rows of cells -> tab-separated text; a tab or line break inside a cell becomes a space. */
export const tsv = (rows) => rows.map((r) => r.map((c) => String(c ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')

/** Renders the "(…)" parts of a label, and "{…}" parts without their braces, without text-transform. */
export function Units({ children }) {
  return String(children).split(/(\([^)]*\)|\{[^}]*\})/).map((part, i) =>
    part.startsWith('(') ? <span key={i} className="nocase">{part}</span>
      : part.startsWith('{') ? <span key={i} className="nocase">{part.slice(1, -1)}</span> : part)
}

/** Builds links between tools; ToolHost provides the variant for the current page. */
export const ToolContext = createContext({
  hrefFor: (id, query = '') => toolHref(id, query, undefined, location.pathname),
})
export const useToolLink = () => useContext(ToolContext).hrefFor

/** Longest text field (in characters) kept in localStorage between visits. A longer one is saved as empty, the other fields still are. */
const PERSIST_MAX = 500_000

/** List fields that travel in share links (the other lists are saved data that stays in the browser). */
const SHARED_LISTS = ['components']

/** What the user saved by name. All open tabs share it; the fields stay each tab's own. */
const USER_DATA = ['saved', 'rotors']

/** Saved data kept when a crashed tool is reset: the user-made templates and rotors that can still be read. */
export function userData({ saved, rotors }) {
  const isText = (...values) => values.every((v) => typeof v === 'string')
  const keep = {}
  if (Array.isArray(rotors)) keep.rotors = rotors.filter((r) => r && isText(r.name, r.radius))
  if (saved && typeof saved === 'object') {
    keep.saved = Object.fromEntries(Object.entries(saved).filter(([, t]) => t && isText(t.name, t.rxnVol)
      && Array.isArray(t.components) && t.components.every((c) => c && isText(c.name))))
  }
  return keep
}

const BAD_LINK = 'bad'

/** Shareable fields of `state` from a tool=<key>&… link; null without a link, BAD_LINK when it cannot be read. */
function fromQuery(key, initial, unnamed) {
  try {
    const q = new URLSearchParams(linkQuery(location))
    if (q.get('tool') !== key) return null
    const patch = {}
    // a copied link lists the fields it covers (1: all of them); one it does not name was blank
    const all = q.get('all')
    const covered = all === '1' ? Object.keys(initial) : all?.split(',') ?? []
    for (const k of Object.keys(initial)) {
      if (!q.has(k)) {
        if (!covered.includes(k)) continue
        if (typeof initial[k] === 'string') patch[k] = ''
        else if (SHARED_LISTS.includes(k)) patch[k] = []
        continue
      }
      if (typeof initial[k] === 'string') patch[k] = q.get(k)
      else if (SHARED_LISTS.includes(k) && Array.isArray(initial[k])) {
        const list = JSON.parse(q.get(k))
        if (!Array.isArray(list)) return BAD_LINK
        patch[k] = list
      }
    }
    if (Object.keys(patch).length) for (const k of unnamed) patch[k] ??= initial[k]
    return patch
  } catch {
    return BAD_LINK
  }
}

/** sessionStorage key for the query of a link followed from one tool into another. */
export const HANDOFF = 'ba:handoff'

/** Whether the values in the address were sent by a tool here; asked once. */
function handedOver() {
  try {
    const sent = sessionStorage.getItem(HANDOFF)
    if (!sent || sent !== linkQuery(location)) return false
    setTimeout(() => sessionStorage.removeItem(HANDOFF))
    return true
  } catch {
    return false
  }
}

/** ToolHost provides a setter for the "opened from a shared link" notice. */
export const LinkNoticeContext = createContext(null)

/** ToolHost keeps the open tool's state here, for Example and for Undo after Clear. */
export const BenchContext = createContext(null)

/**
 * Object state persisted in localStorage under `ba:<key>`.
 * A tool=<key>&field=value link overrides saved values, then is removed from the address.
 * Those values stay unsaved until the user keeps them (notice buttons) or edits a field.
 * `choices` maps a field to its allowed values (an array, or a function of the state); anything else
 * from storage or a link falls back to the initial value.
 * `derive` completes a loaded state (fields that follow from others) without ending the hold on link values.
 * `unnamed` lists fields that a link must not take from the saved values when it does not name them.
 */
export function usePersist(key, initial, choices = {}, derive = (s) => s, unnamed = []) {
  const notify = useContext(LinkNoticeContext)
  const [link] = useState(() => fromQuery(key, initial, unnamed))
  const fromUrl = link === BAD_LINK ? null : link
  const inStorage = () => { try { return localStorage.getItem(`ba:${key}`) } catch { return null } }
  const read = (text) => { try { return JSON.parse(text || '{}') } catch { return {} } }
  // the saved values as they were on opening, or as another tab has changed them since
  const stored = useRef()
  if (stored.current === undefined) stored.current = inStorage()
  const [address] = useState(() => location.href)
  const clean = (s) => {
    const out = { ...s }
    for (const [k, allowed] of Object.entries(choices)) {
      const list = typeof allowed === 'function' ? allowed(out) : allowed
      if (!list.includes(out[k])) out[k] = initial[k]
    }
    return out
  }
  const [state, setState] = useState(() => derive(clean({ ...initial, ...read(stored.current), ...fromUrl })))
  const bench = useContext(BenchContext)
  const [handed] = useState(() => !!fromUrl && handedOver())
  // values from a link are not saved until kept or edited; the notice says so only for a link from outside
  const [held, setHeld] = useState(() => !!notify && !!fromUrl && Object.keys(fromUrl).length > 0)
  useEffect(() => {
    if (link === BAD_LINK) bench?.setBroken(true)
  }, [])
  const live = useRef()
  live.current = state
  const heldNow = useRef()
  heldNow.current = held
  const synced = useRef(null)   // a state that only took over what another tab saved
  useEffect(() => {
    const sync = (text) => {
      stored.current = text
      const theirs = read(text), patch = {}
      for (const k of USER_DATA) {
        if (k in initial && JSON.stringify(theirs[k] ?? initial[k]) !== JSON.stringify(live.current[k])) patch[k] = theirs[k] ?? initial[k]
      }
      if (!Object.keys(patch).length) return
      synced.current = clean({ ...live.current, ...patch })
      setState(synced.current)
    }
    const onStorage = (e) => {
      if (e.key === `ba:${key}`) sync(e.newValue)
      // saved data was deleted while link values wait here: only what the link brought stays
      else if (e.key === 'ba-wiped' && e.newValue !== null && heldNow.current) {
        stored.current = null
        setState(derive(clean({ ...initial, ...fromUrl })))
      }
    }
    const onShow = (e) => { if (e.persisted) sync(inStorage()) }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onShow)
    }
  }, [key])
  useEffect(() => {
    // writing it back would replace the fields the other tab saved
    const quiet = synced.current === state
    synced.current = null
    if (held) { bench?.setUnsaved(''); return }
    if (quiet) return
    let unsaved = ''
    // a huge pasted sequence would fill the browser's storage quota, which the whole site shares: keep the settings,
    // drop the text (an older, smaller text must not come back in its place either)
    const slim = {}
    for (const [k, v] of Object.entries(state)) {
      const long = typeof v === 'string' && v.length > PERSIST_MAX
      slim[k] = long ? '' : v
      if (long) unsaved = 'This text is too long to be saved. It will be gone after a reload.'
    }
    // untouched fields are not stored
    const json = JSON.stringify(slim)
    const untouched = json === JSON.stringify(initial)
    try {
      if (untouched) localStorage.removeItem(`ba:${key}`)
      else localStorage.setItem(`ba:${key}`, json)
    } catch {
      if (!untouched) unsaved = 'Your browser could not save these values. They will be gone after a reload.'
    }
    bench?.setUnsaved(unsaved)
  }, [key, state, held])
  useEffect(() => {
    // values sent by another tool stay in the address until they are saved, so a reload keeps them
    if (link && !(handed && held)) history.replaceState(null, '', cleanHref(location))
  }, [link, held])
  useEffect(() => {
    if (!held || handed) return
    notify({
      keep: () => setHeld(false),
      restore: () => { setState(derive(clean({ ...initial, ...read(stored.current) }))); setHeld(false) },
    })
    return () => notify(null)
  }, [held])
  // `hold`: back to unsaved link values, with the saved ones as they were
  const put = (next, hold = false) => {
    if (hold) {
      try {
        if (stored.current === null) localStorage.removeItem(`ba:${key}`)
        else localStorage.setItem(`ba:${key}`, stored.current)
      } catch {}
      if (handed) history.replaceState(null, '', address)
    }
    setHeld(hold)
    setState(next)
  }
  if (bench) bench.tool.current = { key, state, initial, held, put }
  // Undo is offered from a clear until the next change
  const undo = bench?.undo
  useEffect(() => {
    if (!undo) return
    if (undo.after === undefined) bench.setUndo(JSON.stringify(undo.before) === JSON.stringify(state) ? null : { ...undo, after: state })
    else if (undo.after !== state) bench.setUndo(null)
  }, [undo, state])
  const update = (patch) => { setHeld(false); setState((s) => ({ ...s, ...patch })) }
  const reset = () => { setHeld(false); setState(initial) }
  return [state, update, reset]
}

/** Query string with the non-empty string fields of a tool's state. */
export function shareQuery(key, state) {
  const q = new URLSearchParams({ tool: key })
  for (const [k, v] of Object.entries(state)) {
    if (typeof v === 'string' && v !== '') q.set(k, v)
    else if (SHARED_LISTS.includes(k) && Array.isArray(v) && v.length) q.set(k, JSON.stringify(v))
  }
  return q.toString()
}

/** Segmented single-choice buttons. */
export function Seg({ label, value, options, onChange, compact = false }) {
  return (
    <div className={`seg${compact ? ' seg-compact' : ''}`} role="group" aria-label={label}>
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value
        const text = typeof o === 'string' ? o : o.label
        return (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
        )
      })}
    </div>
  )
}

/** One-tap preset values shown under a field. */
export function Chips({ label, values, onPick, suffix = '' }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {values.map((v) => (
        <button key={v} type="button" className="chip" onClick={() => onPick(String(v))}>{dec(v)}{suffix}</button>
      ))}
    </div>
  )
}

/**
 * A number input in the user's decimal setting over a value kept in point form.
 * The text stays exactly as typed until the value or the setting changes from outside.
 */
export function useNumberText(value, onChange) {
  const mode = getDecimal()
  const [typed, setTyped] = useState(null)
  const text = typed && typed.value === value && typed.mode === mode ? typed.text : toDisplay(value, mode)
  return {
    text,
    note: inputNote(text, mode),
    onChange: (e) => {
      const next = toCanonical(e.target.value, mode)
      setTyped({ text: e.target.value, value: next, mode })
      onChange(next)
    },
  }
}

/** Text field for numbers with an optional unit picker: segmented up to 4 units, dropdown above. */
export function NumField({ label, value, onChange, unit, units, onUnit, placeholder, hint, presets, presetSuffix }) {
  const plain = String(label).replace(/[{}]/g, '')
  const id = useId()
  const input = useNumberText(value, onChange)
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}><Units>{label}</Units></label>
      <div className="row">
        <input
          id={id}
          className="input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="next"
          value={input.text}
          placeholder={placeholder}
          onChange={input.onChange}
        />
        {units && units.length <= 4 && <Seg label={`${plain} unit`} value={unit} options={units} onChange={onUnit} compact />}
        {units && units.length > 4 && (
          <select className="select unit" aria-label={`${plain} unit`} value={unit} onChange={(e) => onUnit(e.target.value)}>
            {units.map((u) => <option key={u}>{u}</option>)}
          </select>
        )}
      </div>
      {/* one element for everything under the input, so a field has three parts (label, input, tail) that side-by-side fields can share rows for */}
      {(presets || hint || input.note) && (
        <div className="field-tail">
          {presets && <Chips label={`${plain} presets`} values={presets} onPick={onChange} suffix={presetSuffix} />}
          {hint && <div className="field-hint">{hint}</div>}
          {input.note && <div className="field-hint input-note" role="status">{input.note}</div>}
        </div>
      )}
    </div>
  )
}

export function TextField({ label, value, onChange, placeholder }) {
  const id = useId()
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}><Units>{label}</Units></label>
      <input id={id} className="input" type="text" autoComplete="off" value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** Largest file that is opened, in bytes. */
const FILE_MAX = 2_000_000

/** Multi-line monospace field for sequences. `files` adds a button and a drop target for text files. */
export function TextAreaField({ label, value, onChange, onBlur, onPaste, placeholder, hint, rows = 4, files = false }) {
  const id = useId()
  const picker = useRef(null)
  const [over, setOver] = useState(false)
  const [refused, setRefused] = useState('')
  // read in the browser, never uploaded
  const read = async (list) => {
    const chosen = [...list]
    const large = chosen.some((f) => f.size > FILE_MAX)
    setRefused(large ? 'Files over 2 MB are not opened.' : '')
    if (large) return
    const texts = (await Promise.all(chosen.map((f) => f.text()))).map((t) => t.trim())
    // the first header decides how the whole text is read
    if (new Set(texts.map((t) => t.startsWith('@'))).size > 1) return setRefused('FASTQ files cannot be opened together with other files.')
    // several files: one without a header is named after its file, or it would run on from the one before
    if (texts.length) onChange(texts.map((t, i) => (texts.length > 1 && !/^[>@]/.test(t) ? `>${chosen[i].name.replace(/\.[^.]*$/, '')}\n${t}` : t)).join('\n'))
  }
  const drop = files && {
    onDragOver: (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } },
    onDragLeave: () => setOver(false),
    onDrop: (e) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); read(e.dataTransfer.files) } },
  }
  return (
    <div className="field">
      <div className="label-row">
        <label className="field-label" htmlFor={id}><Units>{label}</Units></label>
        {files && <button type="button" className="text-btn" onClick={() => picker.current.click()}>Open File</button>}
      </div>
      {files && <input ref={picker} type="file" hidden multiple onChange={(e) => { read(e.target.files); e.target.value = '' }} />}
      <textarea id={id} {...drop} className={`input textarea${over ? ' over' : ''}`} rows={rows} autoComplete="off" autoCapitalize="off" spellCheck={false}
        value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} onPaste={onPaste} />
      {refused && <Msg kind="error">{refused}</Msg>}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  )
}

export function SelectField({ label, value, onChange, options, hint }) {
  const id = useId()
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}><Units>{label}</Units></label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (typeof o === 'string'
          ? <option key={o}>{o}</option>
          : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  )
}

/** Labelled segmented control as a form field. */
export function SegField({ label, value, options, onChange }) {
  return (
    <div className="field">
      <div className="field-label"><Units>{label}</Units></div>
      <Seg label={label} value={value} options={options} onChange={onChange} />
    </div>
  )
}

/**
 * Toggle buttons, any number of them on. `values` lists the selected option values; `actions` adds plain buttons
 * ({ label, onClick }) to the same row, for things like "All" and "None".
 */
export function MultiSegField({ label, values, options, onToggle, actions = [], splitActions = false, hint }) {
  return (
    <div className="field">
      <div className="field-label"><Units>{label}</Units></div>
      <div className="seg" role="group" aria-label={label}>
        {/* split: All and None get their own row above the options */}
        {splitActions && actions.map((a) => (
          <button key={a.label} type="button" className="seg-action" onClick={a.onClick}>{a.label}</button>
        ))}
        {splitActions && <span className="seg-break" aria-hidden="true" />}
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={values.includes(o.value)} onClick={() => onToggle(o.value)}>{o.label}</button>
        ))}
        {!splitActions && actions.map((a) => (
          <button key={a.label} type="button" className="seg-action" onClick={a.onClick}>{a.label}</button>
        ))}
      </div>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  )
}

/** What a result says, one line per part, without its drawing and its formula. */
function resultText(body) {
  const lines = ['']
  for (const node of body.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) lines[lines.length - 1] += node.textContent
    else if (node.matches('.result-label, .result-value, .result-sub')) lines.push(node.textContent, '')
    else if (node.matches('.result-rows')) lines.push(...[...node.children].map(({ children: [term, ...values] }) => `${term.textContent}: ${values.map((v) => v.textContent).join(' ')}`), '')
  }
  return lines.map((l) => l.trim()).filter(Boolean).join('\n')
}

/** Result area; screen readers announce changes. */
export function Result({ children, style }) {
  const body = useRef(null)
  const [state, setState] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(resultText(body.current)); setState('done') } catch { setState('failed') }
    setTimeout(() => setState(''), 1500)
  }
  return (
    <div className="result-box" style={style}>
      <button type="button" className="result-copy" onClick={copy} title="Copy result"
        aria-label={state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy result'}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          {state === 'done' ? <path d="M3 8.5l3.2 3.2L13 4.8" />
            : state === 'failed' ? <path d="M4 4l8 8M12 4l-8 8" />
              : <path d="M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z" />}
        </svg>
      </button>
      <div ref={body} className="result-body" role="status" aria-live="polite">{children}</div>
    </div>
  )
}

/** A reference that opens its paper through the DOI, in a new tab. */
export function Doi({ doi, children }) {
  return <Ref href={`https://doi.org/${doi}`}>{children}</Ref>
}

/** A link to a reference page, in a new tab. */
export function Ref({ href, children }) {
  return <a className="ref" href={href} target="_blank" rel="noopener noreferrer">{children}</a>
}

/** Hint, warning or error shown where the result would be. kind: hint | warn | error */
export function Msg({ kind = 'hint', example = false, children }) {
  return <div className={`msg msg-${kind}`} role={kind === 'error' ? 'alert' : undefined}>{children}{example && <>{' '}<ExampleButton /></>}</div>
}

/** Fills an empty tool with example values; gone once the user has typed something. */
function ExampleButton() {
  const tool = useContext(BenchContext)?.tool.current
  const patch = tool && exampleFor(tool.key, tool.state, tool.initial)
  if (!patch) return null
  return <button type="button" className="text-btn" onClick={() => tool.put({ ...tool.state, ...patch })}>Example</button>
}

/** Messages for the non-solving states of readInputs(). */
export function SolveHint({ input, need, total }) {
  if (input.status === 'hint') {
    return <Msg example>{need === 1 ? `Fill in any one of the ${total} fields; the others are calculated.` : `Fill in any ${need} fields; the ${total - need === 1 ? 'last one is' : 'others are'} calculated.`}</Msg>
  }
  if (input.status === 'full') return <Msg>Too many fields are filled. Clear the one you want to calculate.</Msg>
  if (input.status === 'error') return <Msg kind="error">{input.message}</Msg>
  return null
}

export function Toolbar({ children }) {
  return <div className="toolbar">{children}</div>
}

/** Clears a tool; until the next change the same button brings the values back. */
export function ClearButton({ onClick, label = 'Clear' }) {
  const bench = useContext(BenchContext)
  const undo = bench?.undo?.after !== undefined ? bench.undo : null
  const clear = () => { const { state: before, held } = bench?.tool.current ?? {}; onClick(); if (before) bench.setUndo({ before, held }) }
  const restore = () => { bench.tool.current.put(undo.before, undo.held); bench.setUndo(null) }
  return <button type="button" className="btn" onClick={undo ? restore : clear}>{undo ? 'Undo' : label}</button>
}

/** `text` may be a function: it runs on click, so large texts are not built on every render. */
export function CopyButton({ text, label = 'Copy Table' }) {
  const [result, setResult] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(typeof text === 'function' ? text() : text)
      setResult('Copied')
    } catch {
      setResult('Copy Failed')
    }
    setTimeout(() => setResult(''), 1500)
  }
  return <button type="button" className="btn" onClick={copy}>{result || label}</button>
}

/** A query longer than this travels compressed: servers, mail and chat cut very long URLs. */
const SHARE_PLAIN_MAX = 2000
const SHARE_PACKED_MAX = 8000   // characters of the compressed query
const SHARE_PACK_LIMIT = 200_000   // not worth compressing on every keystroke beyond this

/** Copies a link that reopens this tool with the current values, or only with `fields` of them. */
export function ShareButton({ toolKey, state: whole, fields }) {
  const state = fields ? Object.fromEntries(fields.map((k) => [k, whole[k]])) : whole
  const hrefFor = useToolLink()
  const textLength = Object.entries(state).reduce((n, [k, v]) => n + (typeof v === 'string' ? v.length : SHARED_LISTS.includes(k) ? JSON.stringify(v).length : 0), 0)
  const query = textLength > SHARE_PACK_LIMIT ? null : `${shareQuery(toolKey, state)}&all=${fields ? fields.join(',') : 1}`
  const long = query === null || query.length > SHARE_PLAIN_MAX
  // compressed ahead of the click: some browsers only allow copying right when a button is pressed
  const [packed, setPacked] = useState({})
  useEffect(() => {
    if (!long || query === null) return
    let live = true
    packQuery(query).then((out) => out, () => '').then((out) => { if (live) setPacked({ query, out }) })
    return () => { live = false }
  }, [long, query])
  const ready = !long || query === null || packed.query === query
  const shared = long ? (ready && query !== null ? packed.out : '') : query
  if (ready && long && (!shared || shared.length > SHARE_PACKED_MAX)) {
    return <button type="button" className="btn" disabled title="The text is too long to put in a link">Link Too Long</button>
  }
  if (!ready) return <button type="button" className="btn" disabled>Copy Link</button>
  return <CopyButton text={() => new URL(hrefFor(toolKey, shared), location.href).href} label="Copy Link" />
}

/**
 * Shared logic for "fill any N, get the rest" forms.
 * Returns { status: 'hint' | 'error' | 'full' | 'solve', missing, values }.
 */
export function readInputs(raw, keys, need) {
  const values = {}
  for (const k of keys) values[k] = parseNum(raw[k])
  const filled = keys.filter((k) => values[k] !== null)
  if (filled.some((k) => Number.isNaN(values[k]))) return { status: 'error', message: 'Enter numbers only.' }
  if (filled.some((k) => values[k] <= 0)) return { status: 'error', message: 'Values must be greater than zero.' }
  if (filled.length < need) return { status: 'hint', count: filled.length }
  if (filled.length > need) return { status: 'full' }
  return { status: 'solve', missing: keys.filter((k) => values[k] === null), values }
}

/** Placeholder showing a calculated value in the empty field. */
export const calcPlaceholder = (isMissing, value, format = fmt) => (isMissing ? `= ${format(value)}` : '')
