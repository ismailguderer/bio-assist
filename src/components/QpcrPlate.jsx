import { useEffect, useState } from 'react'
import { NumField, SegField, TextField, Msg, Result, Toolbar, CopyButton, ClearButton, ShareButton, usePersist, parseNum, useToolLink, shareQuery, tsv } from '../shared'
import { group } from '../decimal'

const INITIAL = {
  samples: '', targets: '2', replicates: '3', standards: '0', ntc: '3', plate: '96', chemistry: 'sybr', fill: 'rows',
  targetNames: '', sampleNames: '',
}
const CHOICES = { plate: ['96', '384'], fill: ['rows', 'cols'], chemistry: ['sybr', 'taqman'] }
const PLATES = { 96: { rows: 8, cols: 12 }, 384: { rows: 16, cols: 24 } }
const COLORS = ['#8ecae6', '#ffb703', '#90be6d', '#f28482', '#cdb4db', '#f6bd60', '#84a59d', '#a2d2ff']
const ROW_LETTERS = 'ABCDEFGHIJKLMNOP'
/** Largest plan the page will draw: 12 full 384-well plates. */
const MAX_WELLS = 4608

const splitNames = (text) => text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)

function check(s) {
  const v = Object.fromEntries(['samples', 'targets', 'replicates', 'standards', 'ntc'].map((k) => [k, parseNum(s[k])]))
  if (v.samples === null) return { hint: 'Enter the number of samples.' }
  if (Object.values(v).some((x) => x === null || !Number.isInteger(x) || x < 0)) return { error: 'Use whole numbers of zero or more.' }
  if (v.samples < 1 || v.targets < 1 || v.replicates < 1) return { error: 'Samples, targets, and replicates must be at least 1.' }
  const wells = v.targets * ((v.samples + v.standards) * v.replicates + v.ntc)
  if (wells > MAX_WELLS) return { error: `This plan needs ${group(wells)} wells; the limit is ${group(MAX_WELLS)}. Split it into separate runs.` }
  return { v }
}

/** Wells for each target: samples, then standards, then NTCs, with replicates side by side. */
function targetWells(v, targetNames, sampleNames) {
  return Array.from({ length: v.targets }, (_, t) => {
    const name = targetNames[t] || `Target ${t + 1}`
    const wells = []
    for (let i = 0; i < v.samples; i++) {
      const sample = sampleNames[i] || `Sample ${i + 1}`
      for (let r = 0; r < v.replicates; r++) wells.push({ short: String(i + 1), detail: `${sample}, rep ${r + 1}` })
    }
    for (let i = 0; i < v.standards; i++) {
      for (let r = 0; r < v.replicates; r++) wells.push({ short: `S${i + 1}`, detail: `Standard ${i + 1}, rep ${r + 1}` })
    }
    for (let i = 0; i < v.ntc; i++) wells.push({ short: 'N', detail: `NTC ${i + 1}` })
    return { name, color: COLORS[t] ?? `hsl(${Math.round(t * 137.5) % 360} 55% 72%)`, wells }
  })
}

/**
 * Places wells plate by plate without splitting a target unless it is larger than a plate;
 * oversized targets fill the room left on the previous plate instead of starting a new one.
 * `aligned`: each target starts on a new row (or column) for readability.
 */
function place(targets, size, fill, aligned) {
  const { rows, cols } = PLATES[size]
  const lineLen = fill === 'rows' ? cols : rows
  const capacity = rows * cols
  const plates = []
  let plate = null
  let pos = capacity
  let split = false
  for (const target of targets) {
    const n = target.wells.length
    if (aligned) pos = Math.ceil(pos / lineLen) * lineLen
    // a target that fits on a plate never straddles two; one larger than a plate must, so it continues where the last ended
    if (n <= capacity && pos + n > capacity) { plate = { wells: {} }; plates.push(plate); pos = 0 }
    for (const w of target.wells) {
      if (pos >= capacity) { split = true; plate = { wells: {} }; plates.push(plate); pos = 0 }
      const line = Math.floor(pos / lineLen)
      const offset = pos % lineLen
      const [r, c] = fill === 'rows' ? [line, offset] : [offset, line]
      plate.wells[`${r},${c}`] = { ...w, target }
      pos++
    }
  }
  return { plates, rows, cols, split }
}

/** Aligned layout when it needs no extra plates, otherwise packed tightly. */
function layout(targets, size, fill) {
  const aligned = place(targets, size, fill, true)
  const packed = place(targets, size, fill, false)
  return aligned.plates.length <= packed.plates.length ? aligned : packed
}

function PlateMap({ plate, index, rows, cols, size, picked, seen, onSeen, onPick, lit, onLit }) {
  const cell = 30
  const pad = 22
  const W = pad + cols * cell + 8, H = pad + rows * cell + 8
  const used = Object.keys(plate.wells).length
  const firstFilled = Array.from({ length: rows * cols }, (_, k) => k).find((k) => plate.wells[`${Math.floor(k / cols)},${k % cols}`])
  return (
    <figure className={`plate of-${size}`}>
      <figcaption className="field-label">Plate {index + 1} · {used} of {rows * cols} wells</figcaption>
      <svg onPointerLeave={() => { if (picked) onSeen(null) }} viewBox={`-1 -1 ${W + 2} ${H + 2}`} role="group"
        aria-label={`Plate ${index + 1} layout with ${used} filled wells`}>
        <path className="p-edge" d={`M12 0H${W - 7}Q${W} 0 ${W} 7V${H - 7}Q${W} ${H} ${W - 7} ${H}H12L0 ${H - 12}V12Z`} />
        {Array.from({ length: cols }, (_, c) => (
          <text key={`c${c}`} x={pad + c * cell + cell / 2} y={14} className="plate-axis">{c + 1}</text>
        ))}
        {Array.from({ length: rows }, (_, r) => (
          <text key={`r${r}`} x={9} y={pad + r * cell + cell / 2 + 4} className="plate-axis">{ROW_LETTERS[r]}</text>
        ))}
        {Array.from({ length: rows * cols }, (_, k) => {
          const r = Math.floor(k / cols)
          const c = k % cols
          const w = plate.wells[`${r},${c}`]
          const cx = pad + c * cell + cell / 2
          const cy = pad + r * cell + cell / 2
          const text = w ? `${ROW_LETTERS[r]}${c + 1}: ${w.target.name}, ${w.detail}` : `${ROW_LETTERS[r]}${c + 1}: empty`
          const pick = () => { onSeen(null); onPick({ plate: index, k, text }) }
          // filled wells are buttons: one Tab stop per plate, arrow keys move between wells; empty ones stay click-only
          const keys = w ? {
            tabIndex: k === firstFilled ? 0 : -1, role: 'button', 'aria-label': text,
            onKeyDown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); return }
              const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
              if (!step) return
              e.preventDefault()
              const all = [...e.currentTarget.ownerSVGElement.querySelectorAll('.well-on')]
              all[all.indexOf(e.currentTarget) + step]?.focus()
            },
          } : {}
          return (
            <g key={k} className={`plate-well${w && lit?.(w) ? ' lit' : ''}${picked?.k === k ? ' picked' : ''}`}
              onPointerEnter={(e) => { if (e.pointerType !== 'touch') { onSeen(text); if (w) onLit(w.short) } }}
              onFocus={(e) => { if (w && e.target.matches(':focus-visible')) onLit(w.short) }}>
              <circle cx={cx} cy={cy} r={cell / 2 - 2} className={w ? 'well well-on' : 'well'} style={w ? { fill: w.target.color } : undefined}
                onClick={() => { onLit(w ? w.short : null); pick() }} {...keys}>
                <title>{text}</title>
              </circle>
              {w && <text x={cx} y={cy + 4} className="well-text">{w.short}</text>}
            </g>
          )
        })}
      </svg>
      <p className="field-hint" role="status" aria-live="polite">{seen ?? picked?.text}</p>
    </figure>
  )
}

export default function QpcrPlate() {
  const [s, set, reset] = usePersist('qpcr', INITIAL, CHOICES)
  const hrefFor = useToolLink()
  const [picked, setPicked] = useState(null)
  // the well under the pointer; after it leaves, the clicked one is named again, or the last one stays
  const [seen, setSeen] = useState(null)
  // the pointed sample keeps a ring on its wells in every target until another is pointed at; a target can be ringed too
  const [sample, setSample] = useState(null)
  const [over, setOver] = useState(null)
  const [kept, setKept] = useState(null)
  const { v, hint, error } = check(s)
  // a well named before the plan changed may now hold something else
  useEffect(() => { setSeen(null); setPicked(null) }, [s])
  // a click anywhere but on a plate or a target clears what is ringed
  useEffect(() => {
    const clear = (e) => {
      if (e.target.closest('.plate svg, .legend')) return
      setPicked(null); setSeen(null); setSample(null); setKept(null)
    }
    document.addEventListener('click', clear)
    return () => document.removeEventListener('click', clear)
  }, [])

  const setNames = (key, countKey) => (text) => {
    const n = splitNames(text).length
    set(n ? { [key]: text, [countKey]: String(n) } : { [key]: text })
  }

  let plan = null
  const sampleNames = splitNames(s.sampleNames).slice(0, v?.samples)
  if (v) {
    const targets = targetWells(v, splitNames(s.targetNames), sampleNames)
    const map = layout(targets, s.plate, s.fill)
    plan = { perTarget: targets[0].wells.length, total: targets[0].wells.length * v.targets, targets, ...map }
  }
  const target = over ?? (sample === null && plan?.targets.some((t) => t.name === kept) ? kept : null)
  const lit = (w) => (target === null ? w.short === sample : w.target.name === target)
  const mixLink = plan && hrefFor('mastermix', shareQuery('mastermix', { template: s.chemistry, n: String(plan.perTarget) }))
  const plateText = plan && plan.plates.map((p, i) => tsv([
    [`Plate ${i + 1}`, ...Array.from({ length: plan.cols }, (_, c) => c + 1)],
    ...Array.from({ length: plan.rows }, (_, r) => [
      ROW_LETTERS[r],
      ...Array.from({ length: plan.cols }, (_, c) => {
        const w = p.wells[`${r},${c}`]
        return w ? `${w.target.name}: ${w.detail}` : ''
      }),
    ]),
  ])).join('\n\n')

  const actions = (
    <>
      {plan && <CopyButton text={plateText} label="Copy Plate Map" />}
      <ShareButton toolKey="qpcr" state={s} />
      <ClearButton onClick={() => { reset(); setKept(null); setSample(null); setPicked(null) }} label="Reset" />
    </>
  )

  return (
    <div>
      <div className="grid-2 of-3 plus-2">
        <NumField label="Samples" value={s.samples} onChange={(x) => set({ samples: x })} />
        <NumField label="Targets (genes)" value={s.targets} onChange={(x) => set({ targets: x })} hint="Include reference genes." />
        <NumField label="Replicates" value={s.replicates} onChange={(x) => set({ replicates: x })} presets={[2, 3]} />
        <NumField label="Standard Points" value={s.standards} onChange={(x) => set({ standards: x })} hint="Dilution series for efficiency; 0 if none." />
        <NumField label="NTC Wells per Target" value={s.ntc} onChange={(x) => set({ ntc: x })} presets={[1, 2, 3]} />
      </div>
      <div className={`grid-2${plan ? ' screen-only' : ''}`}>
      <TextField label="Target Names (optional)" value={s.targetNames} onChange={setNames('targetNames', 'targets')} placeholder="e.g. GAPDH, ACTB, IL6" />
      <TextField label="Sample Names (optional)" value={s.sampleNames} onChange={setNames('sampleNames', 'samples')} placeholder="e.g. WT1, WT2, KO1" />
      </div>
      <div className="seg-row">
      <SegField label="Plate" value={s.plate} options={[{ value: '96', label: '96-well' }, { value: '384', label: '384-well' }]} onChange={(plate) => set({ plate })} />
      <SegField label="Fill" value={s.fill} options={[{ value: 'rows', label: 'By Rows' }, { value: 'cols', label: 'By Columns' }]} onChange={(fill) => set({ fill })} />
      <SegField label="Chemistry" value={s.chemistry} options={[{ value: 'sybr', label: 'SYBR Green' }, { value: 'taqman', label: 'Probe' }]} onChange={(chemistry) => set({ chemistry })} />
      </div>

      {hint && <Msg example>{hint}</Msg>}
      {error && <Msg kind="error">{error}</Msg>}
      {plan && (
        <Result>
          <div className="result-label">REACTIONS PER TARGET</div>
          <div className="result-value">{plan.perTarget}</div>
          <div className="result-sub">
            {plan.total} wells on {plan.plates.length} {s.plate}-well {plan.plates.length === 1 ? 'plate' : 'plates'}
          </div>
          <div className="result-note">(samples + standards) × replicates + NTC, for each target</div>
        </Result>
      )}
      {plan?.split && <Msg kind="warn">A target does not fit on one plate and is split across plates; compare Cq values across plates with care.</Msg>}
      {plan && (
        <>
          <div className={`plate-row of-${s.plate}`}>
          <div className="plate-maps">
          {plan.plates.map((p, i) => (
            <PlateMap key={i} plate={p} index={i} rows={plan.rows} cols={plan.cols} size={s.plate}
              picked={picked?.plate === i ? picked : null} seen={seen?.plate === i ? seen.text : null} onSeen={(text) => setSeen(text && { plate: i, text })} onPick={setPicked} lit={lit} onLit={setSample} />
          ))}
          </div>
          <div className="plate-key">
          <ul className="legend" aria-label="Targets">
            {plan.targets.map((t, i) => (
              <li key={`${i}-${t.name}`}>
                <button type="button" aria-pressed={kept === t.name} onClick={() => { setSample(null); setKept(kept === t.name ? null : t.name) }}
                  onPointerEnter={(e) => { if (e.pointerType !== 'touch') setOver(t.name) }} onPointerLeave={() => setOver(null)}>
                  <span className="swatch" style={{ background: t.color }} aria-hidden="true" />{t.name}
                </button>
              </li>
            ))}
          </ul>
          {/* on paper the named samples stand where "Sample number" is on screen */}
          {sampleNames.length > 0 && <ol className="sample-key">{sampleNames.map((name, i) => <li key={i}><span className="sample-no">{i + 1}</span>{name}</li>)}</ol>}
          <dl className="well-key">
            {[['1', 'Sample number'], v.standards > 0 && ['S1', 'Standard'], v.ntc > 0 && ['N', 'No-template control']].filter(Boolean).map(([mark, name]) => (
              <div key={mark} className={mark === '1' && sampleNames.length === v.samples ? 'screen-only' : undefined}><dt aria-label={mark}>{mark}</dt><dd>{name}</dd></div>
            ))}
          </dl>
          <p className="field-hint screen-only">Hover &amp; Tap for details.</p>
          <div className="plate-actions">
            <a className="btn btn-primary" href={mixLink}>Open Master Mix for {plan.perTarget} Reactions</a>
            {actions}
          </div>
          </div>
          </div>
        </>
      )}
      {!plan && <Toolbar>{actions}</Toolbar>}
    </div>
  )
}
