// Relative quantification from Cq values. With 100 % efficiency this is 2^-ΔΔCq; otherwise Pfaffl with several reference genes.

const HEADERS = {
  sample: /^(sample([ _]?(name|id))?|name)$/i,
  target: /^(target([ _]?name)?|detector([ _]?name)?|gene([ _]?name)?|assay([ _]?name)?)$/i,
  cq: /^c(q|p|\(?[t\u0442]\)?)([ _]?value)?$/i,   // \u0442: the Cyrillic letter in some Applied Biosystems files
}
const OPTIONAL = {
  task: /^(task|content|(sample |well )?type)$/i,
  quantity: /^(quantity|sq|starting quantity( \(sq\))?|given conc.*)$/i,
  omit: /^(omit(ted)?|excluded?)$/i,
}
const EMPTY = /^(undetermined|undet\.?|n\/?a|nan|no (ct|cq)|-+)?$/i
const WELL = /^[A-P]\d{1,2}$/i
const NTC = /^(ntcs?(?![a-z]|[ _-]*(si|sh|sg|g)rna)|nrt(?![a-z0-9])|no.?template|no.?rt\b)/i
const STANDARD = /^(?:std|standard)[ _-]*(\d+(?:[.,]\d+)*(?:e[-+]?\d+)?)$|^std$/i

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const sd = (a) => {
  if (a.length < 2) return null
  const m = mean(a)
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1))
}
const uniq = (a) => [...new Set(a)]
// one delimiter for a paste without a header; a comma only if it cuts the first line into columns, so decimal commas survive
const delimiter = (lines) => (lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : split(lines[0] ?? '', ',').length >= 3 ? ',' : ' ')

/** Cells of one line. ' ' stands for any run of white space; the other delimiters may sit inside quotes. */
function split(line, by) {
  if (by === ' ') return line.trim().split(/\s+/)
  const cells = ['']
  let quoted = false
  for (const c of line) {
    if (c === '"') quoted = !quoted
    else if (c === by && !quoted) cells.push('')
    else cells[cells.length - 1] += c
  }
  return cells.map((c) => c.trim())
}

// "Sample Name Target Name Cq" has three columns
const joinTitles = (line) => line.replace(/\b(sample\s+(name|id)|(target|detector|gene|assay)\s+name|c[qpt]\s+value)\b/gi, (m) => m.replace(/\s+/, '_'))

/** Columns named in a line, or null. `missing` lists the required ones it lacks. */
function readHeader(line) {
  let best = null
  for (const by of ['\t', ';', ',', ' ']) {
    const cells = split(by === ' ' ? joinTitles(line) : line, by)
    const find = (names) => Object.fromEntries(Object.entries(names).map(([k, re]) => [k, cells.findIndex((c) => re.test(c))]))
    const col = find(HEADERS)
    const missing = Object.keys(HEADERS).filter((k) => col[k] < 0)
    if (!missing.length) return { by, col: { ...col, ...find(OPTIONAL) }, missing, size: cells.length }
    // without a Cq column it takes names only: "Sample 1, Target 1, 25.3" is a row
    const titles = col.cq >= 0 || (!(by === ' ' && /[\t;,]/.test(line)) && !cells.some((c) => /^\d+([.,]\d+)?$/.test(c)))
    if (missing.length === 1 && titles) best ??= { missing }
  }
  return best
}

/** "1E+05", "100,000" and "0,1" as numbers. `comma`: the file writes decimals with a comma, so 1,000 is one. */
export function readQuantity(text, comma = false) {
  const t = String(text ?? '').trim()
  if (/^[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(t) || (comma && /^[1-9]\d{0,2}(\.\d{3})+$/.test(t))) return Number(t.replace(/\./g, '').replace(',', '.'))
  if (!comma && /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''))
  return t ? Number(t.replace(',', '.')) : NaN
}
/** Sample name of a standard. The 0 after "1.125" keeps it from reading as 1125 in a file with decimal commas. */
const standardName = (q) => `STD ${q}${/^[1-9]\d{0,2}\.\d{3}$/.test(q) ? '0' : ''}`

/**
 * Rows of { sample, target, cq }; cq is null for a well with no value. Columns follow a header row if there is one, and
 * lines above it are ignored. Wells the file marks as standards or no-template controls are renamed "STD <quantity>" and "NTC".
 * `skipped`: lines with something that could not be read; `omitted`: wells the file leaves out; `missing`: columns the header lacks.
 * `all`: the rows and the unread lines in their order, as entries for the form; the Cq of an unread line is text that is not a number.
 */
export function parseCq(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  let rows = [], skipped = [], all = [], omitted = 0, head = null, missing = [], broken = false
  const skip = (line, entry) => {
    skipped.push(line.trim())
    all.push(entry ?? { sample: line.trim().replace(/\s+/g, ' '), target: '', cq: '?' })
  }
  const plain = delimiter(lines)
  // the Cq column says how the file writes decimals; "10.000" elsewhere in it would not
  const commaIn = (cqs, other) => cqs.some((v) => /^\d{1,2},\d+$/.test(v)) || (!cqs.some((v) => /^\d{1,2}\.\d+$/.test(v)) && other)
  let comma = commaIn(lines.map((l) => split(l, plain).at(-1)), lines.some((l) => /(^|[\t; "])\d{1,2},\d+(["\t; ]|$)/.test(l)) && !lines.some((l) => /(^|[\t;, "])\d{1,2}\.\d+/.test(l)))
  for (const line of lines) {
    const found = readHeader(line)
    if (found?.col) {
      if (!head) { rows = []; skipped = []; all = [] }
      head = found
      broken = false
      comma = commaIn(lines.map((l) => split(l, head.by)[head.col.cq] ?? ''), comma)
      continue
    }
    if (found) { missing = found.missing; broken = true; continue }
    if (broken && head) { skip(line); continue }
    let cells = split(line, head ? head.by : plain)
    // under a plain header a line may be typed with spaces, also in the sample name
    const typed = head?.size === 3 && head.col.sample === 0 && head.col.target === 1 && (head.by === ' ' ? cells.length > 3 : cells.length < 3)
    if (typed) cells = split(line, ' ')
    else if (head?.by === ' ' && cells.length !== head.size) { skip(line); continue }
    let sample, target, raw, task = '', quantity = ''
    if (head && !typed) {
      const { col } = head
      ;[sample, target, raw] = [cells[col.sample], cells[col.target], cells[col.cq]]
      // "24,7" in a comma file makes one cell too many: reading 24 would be wrong
      // or, under an unused column, a whole-number Cq with the digits after it
      const after = col.cq + 1
      const cut = /^\d+$/.test(cells[col.cq] ?? '') && /^\d+$/.test(cells[after] ?? '') && (cells.length > head.size || !Object.values(col).includes(after))
      if (head.by === ',' && (cut || cells.slice(head.size).some(Boolean))) { skip(line); continue }
      if (/^(true|yes|1|x)$/i.test(cells[col.omit] ?? '')) { omitted++; continue }
      task = cells[col.task] ?? ''
      quantity = cells[col.quantity] ?? ''
      if (/^(std|standard)/i.test(task)) {
        const q = readQuantity(quantity, comma)
        sample = q > 0 ? standardName(q) : 'STD'
      } else if (/^(ntc|no.?template|neg)/i.test(task)) sample = 'NTC'
      else if (/^(nrt|no.?rt)/i.test(task)) sample = 'NRT'
    } else if (cells.length >= 3) {
      raw = cells[cells.length - 1]
      target = cells[cells.length - 2]
      const from = cells.length > 3 && WELL.test(cells[0]) ? 1 : 0
      sample = cells.slice(from, -2).join(' ')
      // a number where the target should be: the line was cut at a decimal comma, or inside a name such as "IL 6"
      if (plain === ',' ? /^\d+(\.\d+)?$/.test(target) : (typed || plain === ' ') && cells.length - from > 3 && /^\d+$/.test(target)) raw = undefined
    }
    // "STD 10.000" and "STD 1,000" mean what the rest of the file says
    const written = sample?.match(STANDARD)?.[1]
    const amount = readQuantity(written, comma)
    if (amount > 0 && readQuantity(written, !comma) !== amount) sample = standardName(amount)
    const none = EMPTY.test(raw ?? '')
    const cq = Number(String(raw ?? '').replace(',', '.'))
    if (head && !typed && none && !(sample && target)) continue   // an empty well, or a line under the table
    if (head && !typed && !sample && !target && !(cq > 0)) continue
    if (!sample || !target || raw === undefined || (!none && !(cq > 0))) {
      const values = splitCqs(raw ?? '')
      // "27.0," was not read, so it must not turn into a number in the form or in a link
      const marked = !none && !(cq > 0) && values.length === 1 && readableCq(values[0])
      skip(line, values.length === 1 ? { sample: sample ?? '', target: target ?? '', cq: marked ? `?${values[0]}` : raw } : undefined)
    } else {
      rows.push({ sample, target, cq: none ? null : cq })
      all.push(rows.at(-1))
    }
  }
  // without the full set of columns any reading would be a guess
  if (!head && missing.length) return { rows: [], skipped: [], all: [], omitted: 0, missing }
  return { rows, skipped, all, omitted, missing: [] }
}

export const isStandard = (sample) => STANDARD.test(sample)
export const isBlank = (sample) => NTC.test(sample)

/** Each row with an id made of its content, so a well left out by hand stays out when other lines change. */
export function withIds(rows) {
  const seen = {}
  return rows.map((r) => {
    const key = `${r.sample}\t${r.target}\t${r.cq}`
    seen[key] = (seen[key] ?? 0) + 1
    return { ...r, id: `${key}\t${seen[key]}` }
  })
}

/** Values typed in one Cq field: "18.1 18,2", "18.1, 18.2" and "18.1,18.2" are two each. */
export const splitCqs = (text) => text.split(/[\s;]+/).flatMap((v) => (v.includes('.') ? v.split(',') : [v.replace(/^,+|,+$/g, '')])).filter(Boolean)
/** A pasted column of Cq values, one well per line; empty cells keep their place. */
export function columnCqs(text) {
  const lines = text.split(/\r?\n/).map((l) => (l.trim() && EMPTY.test(l.trim()) ? ['-'] : splitCqs(l)))
  while (lines.length && !lines[lines.length - 1].length) lines.pop()
  return lines.length === 1 ? lines[0] : lines.map((l) => l.join(' '))
}
export const readableCq = (v) => EMPTY.test(v) || Number(v.replace(',', '.')) > 0

/** Form entries { sample, target, cq: "18.1 18.2" } as pasteable text; entries without a Cq are left out. */
export function formText(entries) {
  const lines = entries.flatMap(({ sample, target, cq }) => splitCqs(cq).map((v) => `${sample.trim()}\t${target.trim()}\t${v}`))
  return lines.length ? ['Sample\tTarget\tCq', ...lines].join('\n') : ''
}

/** Named, but no Cq yet: such an entry is only in the form. */
export const isWaiting = ({ sample, target, cq }) => Boolean(sample.trim() || target.trim()) && !cq.trim()
/** The form after its text was edited: the waiting entries go back to their sample. */
export function withWaiting(entries, waiting) {
  let out = entries
  for (const w of waiting) {
    const own = lastOf(out, (e) => e.sample === w.sample && e.target === w.target)
    const at = own < 0 ? lastOf(out, (e) => e.sample === w.sample) : own
    out = insert(out, at < 0 ? out.length : at + 1, [w])
  }
  return out
}

/** Ids of wells left out by hand after an edit of the form: a well follows its row, whatever its new name is. */
export function moveIds(out, before, after) {
  const wells = (entries) => withIds(entries.flatMap(({ sample, target, cq }, row) => splitCqs(cq)
    .map((v, at) => ({ row, at, sample: sample.trim(), target: target.trim(), cq: EMPTY.test(v) ? null : Number(v.replace(',', '.')) }))))
  const was = wells(before), is = wells(after)
  return out.flatMap((id) => {
    const w = was.find((x) => x.id === id)
    if (!w) return [id]
    // an untouched row is the same object; an edited one has kept its position, as rows are only added below it
    const same = after.indexOf(before[w.row])
    // a removed row takes its mark with it, or the mark would move to an equal reading
    if (same < 0 && after.length < before.length) return []
    const row = same >= 0 ? same : w.row
    const now = is.find((x) => x.row === row && x.at === w.at)
    return [now && now.cq === w.cq ? now.id : id]
  })
}

/** The form as saved and shared: one [sample, target, cq] per well, so that a full plate still fits. */
export const packForm = (entries) => JSON.stringify(entries.map(({ sample, target, cq }) => [sample, target, cq]))
export function unpackForm(text) {
  try {
    return JSON.parse(text).map((e) => (Array.isArray(e) ? { sample: e[0], target: e[1], cq: e[2] } : e))
  } catch {
    return []
  }
}

/** Parsed rows as form entries, replicates together; a well without a value reads "-". */
export function formEntries(rows) {
  const entries = new Map()
  for (const { sample, target, cq } of rows) {
    const key = `${sample}\n${target}`
    if (!entries.has(key)) entries.set(key, { sample, target, cq: [] })
    entries.get(key).cq.push(cq ?? '-')
  }
  return [...entries.values()].map((e) => ({ ...e, cq: e.cq.join(' ') }))
}

/*
 * The form has one entry per well. Each of the additions returns { entries, focus: [row, field] };
 * `at` is the row the user is in.
 */
const emptyRow = (sample = '', target = '') => ({ sample, target, cq: '' })
const special = (sample) => isStandard(sample) || isBlank(sample)
const insert = (entries, at, rows) => [...entries.slice(0, at), ...rows, ...entries.slice(at)]
const lastOf = (entries, test) => entries.reduce((last, e, i) => (test(e) ? i : last), -1)
// the wells of a sample again, without their values
const layout = (entries, sample, as) => entries.filter((e) => e.sample.trim() === sample).map((e) => emptyRow(as, e.target))

export function addTechnical(entries, at) {
  const { sample, target } = entries[at]
  let end = at + 1
  while (end < entries.length && entries[end].sample === sample && entries[end].target === target) end++
  return { entries: insert(entries, end, [emptyRow(sample, target)]), focus: [end, 'cq'] }
}

/**
 * The next replicate of this sample, with all its targets and wells; "WT" and its repeat are numbered WT_1 and WT_2,
 * or with the next free numbers. `moved`: the old and new name of the sample, and the name of its repeat.
 */
export function addBiological(entries, at) {
  const own = entries[at].sample.trim()
  if (!own || special(own)) return { entries, focus: [at, 'sample'] }
  const [, stem, digits] = own.match(/^(.*?)(\d*)$/)
  const prefix = digits ? stem : `${own}_`
  const names = entries.map((e) => e.sample.trim())
  const numbers = names.map((x) => (x.startsWith(prefix) ? x.slice(prefix.length) : '')).filter((x) => /^\d+$/.test(x)).map(Number)
  let free = 1
  while (numbers.includes(free)) free++
  const to = digits ? own : `${prefix}${free}`
  const next = `${prefix}${String(Math.max(digits ? 1 : free, ...numbers) + 1).padStart(digits.length, '0')}`
  const numbered = digits ? entries : entries.map((e) => (e.sample.trim() === own ? { ...e, sample: to } : e))
  const family = (x) => x === own || (x.startsWith(prefix) && /^\d+$/.test(x.slice(prefix.length)))
  const end = lastOf(entries, (e) => family(e.sample.trim())) + 1
  return { entries: insert(numbered, end, layout(entries, own, next)), focus: [end, 'cq'], moved: { from: own, to, next } }
}

/** A new sample with the targets and wells of this one, waiting for its name. */
export function addSample(entries, at) {
  let like = entries[at].sample.trim()
  if (special(like)) like = entries[lastOf(entries, (e) => e.sample.trim() && !special(e.sample.trim()))]?.sample.trim() ?? ''
  const rows = like ? layout(entries, like, '') : []
  if (entries.length === 1 && !like && !entries[0].target && !entries[0].cq) return { entries, focus: [0, 'sample'] }
  return { entries: [...entries, ...(rows.length ? rows : [emptyRow()])], focus: [entries.length, 'sample'] }
}

/** A further target for every sample, with as many wells as its first target has. */
export function addTarget(entries) {
  const samples = uniq(entries.map((e) => e.sample.trim()).filter((x) => x && !special(x)))
  if (!samples.length) return { entries: [...entries, emptyRow()], focus: [entries.length, 'target'] }
  let out = entries, first = null
  for (const sample of samples) {
    const own = out.filter((e) => e.sample.trim() === sample)
    const wells = own.filter((e) => e.target === own[0].target).length
    const end = lastOf(out, (e) => e.sample.trim() === sample) + 1
    out = insert(out, end, Array.from({ length: wells }, () => emptyRow(sample)))
    first ??= end
  }
  return { entries: out, focus: [first, 'target'] }
}

/** The targets that have no well of this kind yet. */
export function lacking(entries, kind) {
  const has = new Set(entries.filter((e) => kind(e.sample.trim())).map((e) => e.target.trim()))
  return uniq(entries.map((e) => e.target.trim()).filter((t) => t && !has.has(t)))
}

// for every target that lacks them, as many wells each as the first sample has per target
function addControls(entries, names, kind) {
  const first = entries.find((e) => e.sample.trim() && !special(e.sample.trim()))
  const wells = first ? entries.filter((e) => e.sample === first.sample && e.target === first.target).length : 1
  const rows = lacking(entries, kind).flatMap((t) => names.flatMap((x) => Array.from({ length: wells }, () => emptyRow(x, t))))
  return { entries: [...entries, ...rows], focus: rows.length ? [entries.length, 'cq'] : [0, 'cq'] }
}

export const addStandards = (entries) => addControls(entries, ['STD 100', 'STD 10', 'STD 1', 'STD 0.1'], isStandard)
export const addNtc = (entries) => addControls(entries, ['NTC'], isBlank)

/**
 * A name typed in one row goes to the rows below that still wait for their value: a sample to the rest of its block,
 * a target to every well that had the same one.
 */
export function renameEntry(entries, at, key, value) {
  const old = entries[at][key]
  let block = true
  return entries.map((e, i) => {
    if (i === at) return { ...e, [key]: value }
    if (i < at) return e
    block &&= e[key] === old
    const follows = e.cq === '' && e[key] === old && (key === 'target' || block)
    return follows ? { ...e, [key]: value } : e
  })
}

/** Cq values pasted into the form, one well each from row `at` down, as in a spreadsheet; past the end the last well repeats. */
export function fillCqs(entries, at, values) {
  const out = [...entries]
  values.forEach((cq, i) => {
    const { sample, target } = out[at + i] ?? out[out.length - 1]
    out[at + i] = { sample, target, cq }
  })
  return out
}

/** Named wells of the form and how many of them have a Cq ("-" counts). `next`: the first empty one after row `from`, going round; -1 if none. */
export function progress(entries, from = -1) {
  const named = entries.map((e, i) => i).filter((i) => entries[i].sample.trim() && entries[i].target.trim())
  const empty = named.filter((i) => !entries[i].cq.trim())
  return { total: named.length, done: named.length - empty.length, next: empty.find((i) => i > from) ?? empty[0] ?? -1 }
}

/** Names typed in one field: "WT, KO LPS" or one per line. */
export const splitNames = (text) => uniq(text.split(/[,;\n]+/).map((n) => n.trim()).filter(Boolean))

/** The empty form of a planned run. Replicates are always numbered, so that "Day 7" stays the name of its group. */
export function newForm({ samples, targets, biological, technical }) {
  return samples.flatMap((name) => Array.from({ length: biological }, (_, b) => `${name}_${b + 1}`)
    .flatMap((sample) => targets.flatMap((target) => Array.from({ length: technical }, () => emptyRow(sample, target)))))
}
/** Cells copied from a spreadsheet, filled in from entry `at`, field `key`. Null when it is a single value or a list of Cq values for one field. */
export function pasteCells(entries, at, key, text) {
  const grid = text.replace(/[\r\n]+$/, '').split(/\r?\n/).map((l) => l.split('\t').map((c) => c.trim()))
  const keys = ['sample', 'target', 'cq'].slice(['sample', 'target', 'cq'].indexOf(key))
  if (key === 'cq' ? grid.length === 1 || grid.every((r) => r.length === 1) : grid.length === 1 && grid[0].length === 1) return null
  const out = [...entries]
  grid.forEach((cells, i) => {
    const patch = {}
    keys.forEach((k, j) => { if (j < cells.length) patch[k] = k === 'cq' ? cells.slice(j).filter(Boolean).join(' ') : cells[j] })
    out[at + i] = { sample: '', target: '', cq: '', ...out[at + i], ...patch }
  })
  return out
}
/** Sample name without its trailing replicate number: "KO_2" -> "KO". */
export const groupOf = (sample) => sample.replace(/[\s_.-]*\d+$/, '') || sample

/** Whether samples that differ by number are replicates: 1, 2, 3, also with some missing, but not doses such as 0, 10, 100 or 0.1. */
function numbered(samples) {
  if (samples.some((s) => /\d[.,]\d+$/.test(s))) return false
  const n = samples.filter((s) => /\d$/.test(s)).map((s) => Number(s.match(/\d+$/)[0]))
  return !n.includes(0) && Math.max(...n) - Math.min(...n) < 2 * n.length
}

/**
 * Group of each sample. Where dropping the number would leave one group ("Day 0", "Day 7") or pool doses, every sample
 * stays on its own. `named` holds the groups given by hand.
 */
export function groups(samples, named = {}) {
  const stems = new Map()
  for (const s of samples) stems.set(groupOf(s), [...(stems.get(groupOf(s)) ?? []), s])
  const pooled = new Set([...stems].filter(([, own]) => stems.size > 1 && numbered(own)).map(([stem]) => stem))
  return Object.fromEntries(samples.map((s) => [s, (Object.hasOwn(named, s) && named[s]) || (pooled.has(groupOf(s)) ? groupOf(s) : s)]))
}

// words that say "control" wherever they stand, and the wild type, which may also be only a genotype
const TREATMENT = /(^|[^a-z])(untreated|non.?treated|unstim(ulated)?|ctrl|control|mock|vehicle|veh|dmso|pbs|naive|sham|placebo|scr(ambled?)?|s[ih][ _-]?(nc|scr))(?![a-z])/i
const WILD_TYPE = /^(wt|wild.?type)(?![a-z])/i
const POSITIVE = /^pos(itive)?(?![a-z])|positive[ _-]*(control|ctrl)/i
/** The control group, only if the names leave no doubt; otherwise null, and the user is asked. */
export function guessControl(names) {
  const stated = names.filter((n) => TREATMENT.test(n) && !POSITIVE.test(n))
  const bare = names.filter((n) => /^(wt|wild.?type)$/i.test(n))
  if (stated.length) return stated.length === 1 && bare.every((n) => n === stated[0]) ? stated[0] : null
  const wild = bare.length ? bare : names.filter((n) => WILD_TYPE.test(n))
  return wild.length === 1 ? wild[0] : null
}
/** Least-squares line of Cq against log10 quantity; efficiency 1 means a doubling per cycle. */
export function standardCurve(points) {
  if (uniq(points.map((p) => p.q)).length < 3) return null
  const x = points.map((p) => Math.log10(p.q)), y = points.map((p) => p.cq)
  const mx = mean(x), my = mean(y)
  const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0)
  const sxy = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0)
  const syy = y.reduce((s, v) => s + (v - my) ** 2, 0)
  const slope = sxy / sxx
  if (!(slope < 0)) return null
  return { slope, r2: sxy ** 2 / (sxx * syy), efficiency: 10 ** (-1 / slope) - 1 }
}

/** `out`: ids of wells left out by hand. Their samples and targets stay in the result, if need be without a value. */
export function summarise(rows, out = []) {
  const left = new Set(out)
  const targets = uniq(rows.map((r) => r.target))
  const samples = new Map(), standards = new Map(), ntc = []
  for (const r of rows) {
    const used = !left.has(r.id)
    if (NTC.test(r.sample)) { if (used && r.cq !== null) ntc.push(r) }
    else if (STANDARD.test(r.sample)) {
      if (!used) continue
      if (!standards.has(r.target)) standards.set(r.target, [])
      standards.get(r.target).push({ q: readQuantity(r.sample.match(STANDARD)[1]), cq: r.cq })
    } else {
      if (!samples.has(r.sample)) samples.set(r.sample, new Map())
      const own = samples.get(r.sample)
      if (!own.has(r.target)) own.set(r.target, [])
      if (used) own.get(r.target).push(r.cq)
    }
  }
  const curves = {}, unfit = []
  for (const t of targets) {
    if (!standards.has(t)) continue
    const fit = standardCurve(standards.get(t).filter((p) => p.cq !== null && p.q > 0))
    if (fit) curves[t] = fit
    else unfit.push(t)
  }
  const wells = {}
  for (const [s, own] of samples) for (const [t, all] of own) {
    const cqs = all.filter((cq) => cq !== null)
    wells[`${s}\n${t}`] = { n: cqs.length, missing: all.length - cqs.length, mean: cqs.length ? mean(cqs) : null, sd: sd(cqs), cqs }
  }
  return { targets, samples: [...samples.keys()], curves, unfit, wells, ntc }
}

/** One result per sample and target gene, relative to the mean of the control samples. */
export function relative({ targets, curves, wells }, refs, controls) {
  const genes = targets.filter((t) => !refs.includes(t))
  const logE = (t) => Math.log2(1 + (curves[t]?.efficiency ?? 1))
  const cq = (s, t) => wells[`${s}\n${t}`]?.mean ?? null
  const samplesOf = Object.fromEntries(targets.map((t) => [t, []]))
  for (const [s, t] of Object.keys(wells).map((k) => k.split('\n'))) samplesOf[t].push(s)
  const out = []
  for (const t of genes) {
    const norm = samplesOf[t].map((s) => {
      const own = cq(s, t), ref = refs.map((r) => [cq(s, r), logE(r)])
      if (own === null || !ref.length || ref.some(([v]) => v === null)) return { sample: s, target: t, dcq: null, log2: null }
      return {
        sample: s, target: t,
        dcq: own - mean(ref.map(([v]) => v)),
        log2: -own * logE(t) + mean(ref.map(([v, e]) => v * e)),
      }
    })
    const base = norm.filter((r) => controls.includes(r.sample) && r.log2 !== null)
    const base2 = mean(base.map((b) => b.log2)), baseDcq = mean(base.map((b) => b.dcq))
    for (const r of norm) {
      const ok = base.length && r.log2 !== null
      const log2 = ok ? r.log2 - base2 : null
      out.push({ ...r, ...wells[`${r.sample}\n${t}`], logE: logE(t), ddcq: ok ? r.dcq - baseDcq : null, log2, fold: ok ? 2 ** log2 : null })
    }
  }
  return out
}

/** Results of one gene by group. `log2` is the mean over the samples that have a value, so `fold` is a geometric mean; `sd` is in log2 too. */
export function byGroup(results, groupOf) {
  return uniq(results.map((r) => groupOf[r.sample])).map((name) => {
    const own = results.filter((r) => groupOf[r.sample] === name)
    // `wells`: the log2 fold each well would give on its own, against the same reference and control
    const points = own.filter((r) => r.log2 !== null).map(({ sample, log2, fold, cqs = [], mean: cq, logE }) => ({ sample, log2, fold, wells: cqs.map((v) => log2 - (v - cq) * logE) }))
    const log2 = points.length ? mean(points.map((p) => p.log2)) : null
    const folds = points.map((p) => p.fold)
    return { name, total: own.length, points, log2, sd: sd(points.map((p) => p.log2)), fold: log2 === null ? null : 2 ** log2, min: folds.length ? Math.min(...folds) : null, max: folds.length ? Math.max(...folds) : null }
  })
}