/** Sequence maths, no React: parsing, strand operations, translation, ORFs, protein properties, oligo checks. */

// ── Parsing ──────────────────────────────────────────────────────────────────

/**
 * Records from FASTQ, FASTA or a bare sequence, told apart by the first line (@, > or neither).
 * Every record has { name, seq, format } plus, when the header says so, `fields` (key=value pairs) and
 * `description`, and for FASTQ `qual` (the quality string) or `qualError`. Digits, spaces and line breaks
 * inside sequence lines (GenBank-style numbering) are dropped.
 * A FASTQ name is the read id alone; a FASTA name is the whole header line.
 */
export function parseRecords(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const first = lines.find((l) => l.trim())?.trimStart() ?? ''
  return (first.startsWith('@') ? parseFastq(lines) : parseFasta(lines)).filter((r) => r.seq || r.name)
}

function parseFasta(lines) {
  const records = []
  let cur = null
  for (const line of lines) {
    if (line.trimStart().startsWith('>')) {
      const header = line.trim().slice(1).trim()
      cur = { name: header, seq: '', format: 'fasta', ...headerInfo(header, false) }
      records.push(cur)
      continue
    }
    const seq = line.replace(/[\s\d]/g, '')
    if (!seq) continue
    if (!cur) { cur = { name: '', seq: '', format: 'raw' }; records.push(cur) }
    cur.seq += seq
  }
  return records
}

/** FASTQ: @header, sequence, + line, quality. The quality may start with @, so its length (not its first character) ends it. */
function parseFastq(lines) {
  const records = []
  let i = 0
  while (i < lines.length) {
    if (!lines[i].startsWith('@')) { i++; continue }
    const header = lines[i++].slice(1).trim()
    let seq = ''
    while (i < lines.length && !lines[i].startsWith('+')) seq += lines[i++].replace(/[\s\d]/g, '')
    i++ // the + line
    let qual = ''
    while (i < lines.length && qual.length < seq.length) qual += lines[i++].trim()
    const info = headerInfo(header, true)
    const rec = { name: info.id, seq, format: 'fastq', fields: info.fields, description: info.description }
    if (qual.length === seq.length) rec.qual = qual
    else rec.qualError = `The quality string has ${qual.length} characters but the sequence has ${seq.length}.`
    records.push(rec)
  }
  return records
}

/**
 * Pieces of a header line: the id (first word), `key=value` and SAM-style `tag:type:value` words as `fields`, and
 * whatever else as `description`. Fields count only when every word after the id is one (as in Guppy and Dorado
 * headers); free text such as a UniProt title with OS=Homo sapiens stays a description.
 */
export function headerInfo(header, fastq = false) {
  const words = header.trim().split(/\s+/).filter(Boolean)
  const id = fastq ? words[0] ?? '' : ''
  const rest = words.slice(1)
  const fields = []
  for (const w of rest) {
    const kv = w.match(/^([A-Za-z_][\w.-]*)=(.*)$/)
    const tag = w.match(/^([A-Za-z][A-Za-z0-9]):([AifZHB]):(.*)$/)
    if (kv) fields.push({ key: kv[1], value: kv[2] })
    else if (tag) fields.push({ key: tag[1], value: tag[3] })
    else return { id, fields: [], description: rest.join(' ') }
  }
  return { id, fields, description: '' }
}

/** Phred+33 quality string -> { length, meanQ, min, ge10 }; meanQ averages the error probabilities, not the Q values. */
export function qualityStats(qual) {
  if (!qual) return null
  let err = 0, min = 93, good = 0
  for (let i = 0; i < qual.length; i++) {
    const q = qual.charCodeAt(i) - 33
    if (q < 0 || q > 93) return null
    err += 10 ** (-q / 10)
    if (q < min) min = q
    if (q >= 10) good++
  }
  return { length: qual.length, meanQ: -10 * Math.log10(err / qual.length), min, ge10: good / qual.length }
}

/** Replace the bases whose quality is below `minQ` with N. Returns { seq, masked }; needs a quality string as long as the sequence. */
export function maskLowQuality(seq, qual, minQ) {
  if (!qual || qual.length !== seq.length || !(minQ > 0)) return { seq, masked: 0 }
  let out = ''
  let masked = 0
  for (let i = 0; i < seq.length; i++) {
    if (qual.charCodeAt(i) - 33 < minQ) { out += 'N'; masked++ } else out += seq[i]
  }
  return { seq: out, masked }
}

/** Stretches of unknown bases (N, - or .): 1-based positions, and the counts of N and of gap characters. */
export function unknownRuns(seq) {
  const runs = []
  let n = 0, gaps = 0, longest = 0
  for (const m of seq.matchAll(/[Nn.-]+/g)) {
    const nn = (m[0].match(/[Nn]/g) || []).length
    n += nn
    gaps += m[0].length - nn
    longest = Math.max(longest, m[0].length)
    runs.push({ start: m.index + 1, end: m.index + m[0].length, len: m[0].length, gap: nn === 0 })
  }
  return { runs, n, gaps, total: n + gaps, longest }
}

/**
 * Unknown stretches whose length is not a multiple of 3 can shift the reading frame after them: an N run stands
 * for as many bases as it says only if the sequencer or assembler knew, and removing a gap changes the length for
 * certain. Single Ns are routine in basecalls and skipped.
 */
export function frameRisks(runs, gapMode) {
  return runs.filter((r) => r.len % 3 !== 0 && ((gapMode === 'remove' && r.gap) || r.len >= 4))
}

const NT = 'ACGTUNRYKMSWBDHV'

/**
 * 'dna' | 'rna' | 'protein' | 'empty'. Short A/C/G/T-only text is read as DNA; the user can override.
 * R, Y, K, M, S, W, B, D, H, V and N are IUPAC codes but also amino acids, so a peptide such as FLAG
 * (DYKDDDDK) or 6×His fits the code set entirely. Real DNA is mostly plain A, C, G, T, U (N counts too),
 * which also keeps degenerate primers like 515F (GTGYCAGCMGCCGCGGTAA) on the nucleotide side.
 * Nucleic acid also shows at least two of A, C, G, T/U (a Gly-Ser linker such as GGGGSGGGGS does not),
 * except poly-A, poly-T and poly-U. A mix of U and T counts as whichever is more common; the tools then
 * flag the odd letters.
 */
export function detectType(seq) {
  const s = seq.toUpperCase().replace(/[-*.]/g, '')
  if (!s) return 'empty'
  let nt = 0, plain = 0, u = 0, t = 0
  const bases = new Set()
  for (const c of s) {
    if (NT.includes(c)) nt++
    if ('ACGTUN'.includes(c)) plain++
    if (c === 'U') u++
    if (c === 'T') t++
    if ('ACGTU'.includes(c)) bases.add(c === 'U' ? 'T' : c)
  }
  const nucleic = nt / s.length >= 0.9 && plain / s.length >= 0.5 && (bases.size >= 2 || /^[ATU]{8,}$/.test(s))
  if (nucleic) return u > t ? 'rna' : 'dna'
  return 'protein'
}

export const TYPE_NAME = { dna: 'DNA', rna: 'RNA', protein: 'Protein', empty: '—' }

/** Characters that do not belong to the given type; returns the unique offenders. */
export function invalidChars(seq, type) {
  const ok = type === 'protein' ? 'ACDEFGHIKLMNPQRSTVWYXBZJUO*-' : type === 'rna' ? NT.replace('T', '') + '-' : NT.replace('U', '') + '-'
  return [...new Set([...seq.toUpperCase()].filter((c) => !ok.includes(c)))]
}

// ── Strand operations ────────────────────────────────────────────────────────

const COMP = { A: 'T', T: 'A', U: 'A', C: 'G', G: 'C', R: 'Y', Y: 'R', K: 'M', M: 'K', S: 'S', W: 'W', B: 'V', V: 'B', D: 'H', H: 'D', N: 'N', '-': '-' }

/** Complement; RNA keeps U. Unknown letters stay as they are. */
export function complement(seq, rna = false) {
  let out = ''
  for (const c of seq.toUpperCase()) {
    const x = COMP[c] ?? c
    out += rna && x === 'T' ? 'U' : x
  }
  return out
}
export const reverse = (seq) => [...seq].reverse().join('')
export const reverseComplement = (seq, rna = false) => reverse(complement(seq, rna))
export const toRna = (seq) => seq.toUpperCase().replace(/T/g, 'U')
export const toDna = (seq) => seq.toUpperCase().replace(/U/g, 'T')

/** G+C share of the A, C, G, T/U bases; ambiguity codes are left out. Null when there are none. */
export function gcContent(seq) {
  let gc = 0, n = 0
  for (const c of seq.toUpperCase()) {
    if ('GC'.includes(c)) { gc++; n++ } else if ('ATU'.includes(c)) n++
  }
  return n ? gc / n : null
}

export function baseCounts(seq) {
  const counts = { A: 0, C: 0, G: 0, T: 0, U: 0, other: 0 }
  for (const c of seq.toUpperCase()) {
    if (c in counts) counts[c]++
    else if (c !== '-') counts.other++
  }
  return counts
}

/** Wrap text at `width` characters per line; 0 = one line. */
export function wrap(seq, width) {
  if (!width || seq.length <= width) return seq
  const lines = []
  for (let i = 0; i < seq.length; i += width) lines.push(seq.slice(i, i + width))
  return lines.join('\n')
}

// ── Genetic codes ────────────────────────────────────────────────────────────

const BASES = 'TCAG'
const STD = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG' // NCBI order: first, second, third base over T C A G

function table(id, name, changes = {}, starts = ['ATG']) {
  const codons = {}
  let i = 0
  for (const a of BASES) for (const b of BASES) for (const c of BASES) codons[a + b + c] = STD[i++]
  Object.assign(codons, changes)
  return { id, name, codons, starts }
}

export const CODE_TABLES = [
  table('1', 'Standard', {}, ['ATG', 'TTG', 'CTG']),
  table('2', 'Vertebrate mitochondrial', { AGA: '*', AGG: '*', ATA: 'M', TGA: 'W' }, ['ATG', 'ATT', 'ATC', 'ATA', 'GTG']),
  table('3', 'Yeast mitochondrial', { ATA: 'M', CTT: 'T', CTC: 'T', CTA: 'T', CTG: 'T', TGA: 'W' }, ['ATG', 'ATA']),
  table('4', 'Mold, protozoan, mycoplasma', { TGA: 'W' }, ['ATG', 'TTA', 'TTG', 'CTG', 'ATT', 'ATC', 'ATA', 'GTG']),
  table('5', 'Invertebrate mitochondrial', { AGA: 'S', AGG: 'S', ATA: 'M', TGA: 'W' }, ['ATG', 'TTG', 'ATT', 'ATC', 'ATA', 'GTG']),
  table('11', 'Bacterial, archaeal, plant plastid', {}, ['ATG', 'TTG', 'CTG', 'ATT', 'ATC', 'ATA', 'GTG']),
]
/** A built-in table by NCBI id, or a table object itself (a custom code) passed through unchanged. */
export const codeTable = (id) => (id && typeof id === 'object' ? id : CODE_TABLES.find((t) => t.id === id) ?? CODE_TABLES[0])

// ── Custom genetic code ──────────────────────────────────────────────────────

/** A code as editable text: one line per amino acid (or *), then the start codons. */
export function formatCode(tableOrId) {
  const t = codeTable(tableOrId)
  const byAa = {}
  for (const [codon, aa] of Object.entries(t.codons)) (byAa[aa] ||= []).push(codon)
  const order = [...Object.keys(byAa)].sort((a, b) => (a === '*') - (b === '*') || a.localeCompare(b))
  return [...order.map((aa) => `${aa}: ${byAa[aa].sort().join(' ')}`), `start: ${t.starts.join(' ')}`].join('\n')
}

/**
 * Read a code written as `L: CTT CTC CTA CTG TTA TTG`, one line per amino acid, `*` (or `stop`) for stops and
 * `start: ATG TTG` for start codons. All 64 codons need exactly one meaning; U is read as T; `#` starts a comment.
 * Returns { table, errors, assigned, symbols }; table is null while anything is wrong.
 */
export function parseCustomCode(text) {
  const errors = []
  const codons = {}
  let starts = null
  String(text ?? '').split(/\r?\n/).forEach((raw, n) => {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) return
    const m = line.match(/^([^:=]+)[:=](.*)$/)
    if (!m) { errors.push(`Line ${n + 1}: write it as  A: GCT GCC GCA GCG`); return }
    const label = m[1].trim()
    const list = m[2].split(/[\s,;]+/).filter(Boolean).map((c) => c.toUpperCase().replace(/U/g, 'T'))
    const bad = list.filter((c) => !/^[ACGT]{3}$/.test(c))
    if (bad.length) { errors.push(`Line ${n + 1}: ${bad.join(' ')} ${bad.length > 1 ? 'are' : 'is'} not a codon (three of A, C, G, T or U).`); return }
    if (/^start$/i.test(label)) { starts = [...(starts ?? []), ...list]; return }
    const aa = /^(\*|stop|ter)$/i.test(label) ? '*' : /^[A-Za-z]$/.test(label) ? label.toUpperCase() : null
    if (!aa) { errors.push(`Line ${n + 1}: "${label}" is not a one-letter amino acid, * or stop.`); return }
    for (const c of list) {
      if (codons[c] && codons[c] !== aa) errors.push(`${c} is given two meanings: ${codons[c]} and ${aa}.`)
      else codons[c] = aa
    }
  })
  const missing = []
  for (const a of BASES) for (const b of BASES) for (const c of BASES) if (!codons[a + b + c]) missing.push(a + b + c)
  if (missing.length) {
    errors.push(`${missing.length} codon${missing.length > 1 ? 's' : ''} still need an amino acid or *: ${missing.slice(0, 8).join(' ')}${missing.length > 8 ? ' …' : ''}`)
  }
  const unique = [...new Set(errors)]
  return {
    table: unique.length ? null : { id: 'custom', name: 'Custom', codons, starts: starts ?? ['ATG'] },
    errors: unique,
    assigned: Object.keys(codons).length,
    symbols: new Set(Object.values(codons)).size,
  }
}

// ── Translation ──────────────────────────────────────────────────────────────

/**
 * Amino acid of one codon. A codon with ambiguity codes (N, R, Y...) gets an amino acid when every codon it could
 * stand for has the same one (GGN is Gly, GAY is Asp, TAR is a stop); otherwise X. `cache` keeps long reads quick.
 */
function codonAa(codons, codon, cache) {
  const hit = codons[codon]
  if (hit) return hit
  if (cache.has(codon)) return cache.get(codon)
  let aa = 'X'
  const sets = [...codon].map((c) => IUPAC_SETS[c])
  if (sets.every(Boolean)) {
    const found = new Set()
    for (const a of sets[0]) for (const b of sets[1]) for (const c of sets[2]) found.add(codons[a + b + c])
    if (found.size === 1) aa = [...found][0]
  }
  cache.set(codon, aa)
  return aa
}

/** Translate from `offset` (0, 1, 2). Ambiguous codons give X unless every reading agrees; a trailing partial codon is dropped. */
export function translate(dna, tableId = '1', offset = 0) {
  const codons = codeTable(tableId).codons
  const s = toDna(dna)
  const cache = new Map()
  let out = ''
  for (let i = offset; i + 3 <= s.length; i += 3) out += codonAa(codons, s.slice(i, i + 3), cache)
  return out
}

/** The six frames: +1..+3 on the given strand, -1..-3 on its reverse complement. */
export function sixFrames(dna, tableId = '1') {
  const rc = reverseComplement(toDna(dna))
  return [0, 1, 2].map((o) => ({ frame: `+${o + 1}`, protein: translate(dna, tableId, o) }))
    .concat([0, 1, 2].map((o) => ({ frame: `-${o + 1}`, protein: translate(rc, tableId, o) })))
}

/**
 * Open reading frames on both strands. start: 'atg' | 'table' (the table's start codons) | 'any' (stop to stop).
 * Coordinates are 1-based on the forward strand; strand '-' ORFs run end → start there.
 */
export function findOrfs(dna, tableId = '1', { minAa = 30, start = 'atg' } = {}) {
  const t = codeTable(tableId)
  const fwd = toDna(dna), n = fwd.length
  const rc = reverseComplement(fwd)
  const isStart = (codon) => (start === 'atg' ? codon === 'ATG' : start === 'table' ? t.starts.includes(codon) : true)
  const orfs = []
  const cache = new Map()
  for (const [strand, s] of [['+', fwd], ['-', rc]]) {
    for (let f = 0; f < 3; f++) {
      let from = null // index of the current ORF's first codon
      for (let i = f; i + 3 <= s.length; i += 3) {
        const codon = s.slice(i, i + 3)
        const aa = codonAa(t.codons, codon, cache)
        if (from === null && isStart(codon) && aa !== '*') from = i
        if (aa === '*') {
          if (from !== null) push(strand, f, from, i + 3, true)
          from = null
        }
      }
      // an ORF that runs off the end of the sequence has no stop codon
      if (from !== null) {
        const end = f + Math.floor((s.length - f) / 3) * 3
        if (end - from >= 3) push(strand, f, from, end, false)
      }
    }
  }
  function push(strand, f, from, to, stop) {
    const s = strand === '+' ? fwd : rc
    const protein = translate(s.slice(from, to), tableId)
    const aa = stop ? protein.length - 1 : protein.length
    if (aa < minAa) return
    const [a, b] = strand === '+' ? [from + 1, to] : [n - to + 1, n - from]
    orfs.push({ strand, frame: `${strand}${f + 1}`, start: a, end: b, aa, stop, protein: stop ? protein.slice(0, -1) : protein })
  }
  return orfs.sort((x, y) => y.aa - x.aa || x.start - y.start)
}

// ── Reverse translation ──────────────────────────────────────────────────────

const IUPAC = { A: 'A', C: 'C', G: 'G', T: 'T', AG: 'R', CT: 'Y', GT: 'K', AC: 'M', CG: 'S', AT: 'W', CGT: 'B', AGT: 'D', ACT: 'H', ACG: 'V', ACGT: 'N' }

/**
 * Ambiguous-code back-translation: each position shows every base any codon of that amino acid uses there.
 * L, R and S need two codon boxes, so their consensus also covers a few codons of other amino acids.
 */
export function backTranslate(protein, tableId = '1') {
  const codons = codeTable(tableId).codons
  const byAa = {}
  for (const [c, aa] of Object.entries(codons)) (byAa[aa] ||= []).push(c)
  let dna = '', unknown = []
  const extra = []
  for (const aa of protein.toUpperCase()) {
    const list = byAa[aa]
    if (!list) { dna += 'NNN'; unknown.push(aa); continue }
    let cons = ''
    for (let p = 0; p < 3; p++) cons += IUPAC[[...new Set(list.map((c) => c[p]))].sort().join('')]
    dna += cons
    // does the consensus reach codons of other amino acids?
    if (!extra.includes(aa) && expand(cons).some((c) => codons[c] !== aa)) extra.push(aa)
  }
  return { dna, unknown: [...new Set(unknown)], overinclusive: extra }
}

const IUPAC_SETS = Object.fromEntries(Object.entries(IUPAC).map(([bases, code]) => [code, bases]))
function expand(code) {
  return [...IUPAC_SETS[code[0]]].flatMap((a) => [...IUPAC_SETS[code[1]]].flatMap((b) => [...IUPAC_SETS[code[2]]].map((c) => a + b + c)))
}

// ── Protein ──────────────────────────────────────────────────────────────────

/** Average residue masses (Da), as used by ExPASy. */
const RESIDUE = {
  G: 57.0519, A: 71.0788, S: 87.0782, P: 97.1167, V: 99.1326, T: 101.1051, C: 103.1388, L: 113.1594, I: 113.1594,
  N: 114.1038, D: 115.0886, Q: 128.1307, K: 128.1741, E: 129.1155, M: 131.1926, H: 137.1411, F: 147.1766, R: 156.1875,
  Y: 163.176, W: 186.2132,
}
const WATER = 18.01524
export const AMINO = 'ACDEFGHIKLMNPQRSTVWY'
export const THREE = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', Q: 'Gln', E: 'Glu', G: 'Gly', H: 'His', I: 'Ile', L: 'Leu', K: 'Lys',
  M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser', T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val', '*': 'Ter',
}
const ONE = Object.fromEntries(Object.entries(THREE).map(([k, v]) => [v.toUpperCase(), k]))
const HYDRO = { // Kyte-Doolittle
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8,
  P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
}

/** Counts of the 20 amino acids plus what was left out (stops, X, B, Z, J, U, O, gaps). */
export function composition(protein) {
  const counts = Object.fromEntries([...AMINO].map((a) => [a, 0]))
  let skipped = 0
  for (const c of protein.toUpperCase()) {
    if (c in counts) counts[c]++
    else skipped++
  }
  return { counts, skipped, length: AMINO.split('').reduce((n, a) => n + counts[a], 0) }
}

/** pK values: N-terminus 7.5, C-terminus 3.55, D 4.05, E 4.45, H 5.98, C 9.0, Y 10.0, K 10.0, R 12.0. */
const PK = { nterm: 7.5, cterm: 3.55, D: 4.05, E: 4.45, H: 5.98, C: 9.0, Y: 10.0, K: 10.0, R: 12.0 }

/** Net charge at `ph` by Henderson–Hasselbalch. */
export function netCharge(counts, ph) {
  const pos = (pk, n) => (n / (1 + 10 ** (ph - pk)))
  const neg = (pk, n) => (n / (1 + 10 ** (pk - ph)))
  return pos(PK.nterm, 1) + pos(PK.K, counts.K) + pos(PK.R, counts.R) + pos(PK.H, counts.H)
    - neg(PK.cterm, 1) - neg(PK.D, counts.D) - neg(PK.E, counts.E) - neg(PK.C, counts.C) - neg(PK.Y, counts.Y)
}

/** Isoelectric point by bisection on the net charge. */
export function isoelectricPoint(counts) {
  let lo = 0, hi = 14
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (netCharge(counts, mid) > 0) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}

/** Everything the Protein Properties tool shows for one sequence. Stops and unknown letters are ignored (and counted). */
export function proteinProps(seq) {
  const { counts, skipped, length } = composition(seq)
  if (!length) return null
  let mass = WATER
  let hydro = 0
  for (const a of AMINO) { mass += counts[a] * RESIDUE[a]; hydro += counts[a] * (HYDRO[a] ?? 0) }
  // Pace et al. 1995, 280 nm: Trp 5500, Tyr 1490, cystine 125 per disulfide
  const base = counts.W * 5500 + counts.Y * 1490
  const pairs = Math.floor(counts.C / 2)
  return {
    counts, skipped, length, mass,
    pI: isoelectricPoint(counts),
    gravy: hydro / length,
    extReduced: base,
    extOxidised: base + pairs * 125,
    cysteines: counts.C,
  }
}

/** 'MSELAM' -> 'Met-Ser-Glu-Leu-Ala-Met' */
export function toThreeLetter(seq, sep = '-') {
  return [...seq.toUpperCase()].map((c) => THREE[c] ?? c).join(sep)
}

/**
 * 'Met-Ser-Glu' or 'MetSerGlu' or 'Met Ser Glu' -> 'MSE'. Returns { seq, bad } with the codes that are not amino acids,
 * plus `error` when the letters cannot form whole three-letter codes at all.
 */
export function fromThreeLetter(text) {
  const s = text.replace(/[\s\-,.]/g, '')
  if (s.length % 3) return { seq: '', bad: [], error: `${s.length} letters is not a whole number of three-letter codes.` }
  if (!s) return { seq: '', bad: [] }
  let seq = ''
  const bad = []
  for (let i = 0; i < s.length; i += 3) {
    const code = s.slice(i, i + 3).toUpperCase()
    if (ONE[code]) seq += ONE[code]
    else bad.push(s.slice(i, i + 3))
  }
  return { seq, bad: [...new Set(bad)] }
}

// ── Oligos ───────────────────────────────────────────────────────────────────

// SantaLucia 1998 unified nearest-neighbour parameters: dH (kcal/mol), dS (cal/mol·K) per stacked pair, 5'→3'
const NN = {
  AA: [-7.9, -22.2], TT: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3], CA: [-8.5, -22.7], TG: [-8.5, -22.7],
  GT: [-8.4, -22.4], AC: [-8.4, -22.4], CT: [-7.8, -21.0], AG: [-7.8, -21.0], GA: [-8.2, -22.2], TC: [-8.2, -22.2],
  CG: [-10.6, -27.2], GC: [-9.8, -24.4], GG: [-8.0, -19.9], CC: [-8.0, -19.9],
}
const INIT_GC = [0.1, -2.8]
const INIT_AT = [2.3, 4.1]
const R = 1.987

/**
 * Melting temperature (°C). Nearest-neighbour (SantaLucia 1998) with a sodium correction;
 * `oligoNm` is the strand concentration, `naMm` the monovalent salt. Needs A, C, G, T only.
 */
export function tmNearestNeighbour(seq, { naMm = 50, oligoNm = 250 } = {}) {
  const s = toDna(seq)
  if (s.length < 2 || /[^ACGT]/.test(s)) return null
  let dH = 0, dS = 0
  for (let i = 0; i + 1 < s.length; i++) { dH += NN[s.slice(i, i + 2)][0]; dS += NN[s.slice(i, i + 2)][1] }
  for (const end of [s[0], s[s.length - 1]]) {
    const [h, e] = 'GC'.includes(end) ? INIT_GC : INIT_AT
    dH += h; dS += e
  }
  const selfComp = s === reverseComplement(s)
  if (selfComp) dS += -1.4
  dS += 0.368 * (s.length - 1) * Math.log(naMm / 1000)
  const ct = oligoNm * 1e-9
  return (dH * 1000) / (dS + R * Math.log(selfComp ? ct : ct / 4)) - 273.15
}

/** Quick estimates: Wallace rule under 14 nt, GC-content formula from 14 nt. */
export function tmBasic(seq) {
  const s = toDna(seq)
  if (!s || /[^ACGT]/.test(s)) return null
  const gc = [...s].filter((c) => 'GC'.includes(c)).length
  const at = s.length - gc
  return s.length < 14 ? 2 * at + 4 * gc : 64.9 + (41 * (gc - 16.4)) / s.length
}

/** Single-stranded DNA molecular weight (Da), 5'-OH and 3'-OH. */
export function oligoMass(seq) {
  const NUC = { A: 313.2076, C: 289.1847, G: 329.2070, T: 304.1961 } // monophosphate residues, average
  const s = toDna(seq)
  if (!s || /[^ACGT]/.test(s)) return null
  let m = 0
  for (const c of s) m += NUC[c]
  return m - 61.9646 // residues carry one phosphate each; a 5'-OH, 3'-OH oligo has one fewer: + H2O (18.0153) - HPO3 (79.9799)
}

/** Longest run of one base. */
export function longestRun(seq) {
  let best = 0, run = 0, prev = ''
  for (const c of seq.toUpperCase()) {
    run = c === prev ? run + 1 : 1
    prev = c
    if (run > best) best = run
  }
  return best
}

// Only A-T and C-G pair; an ambiguity code (N, S, W...) says nothing about its partner, so it never counts.
const PAIR = { A: 'T', T: 'A', C: 'G', G: 'C' }
const pairs = (a, b) => PAIR[a] === b

/** Longest stretch of `a` that is the reverse complement of a stretch in `b` (a === b checks self-dimers). */
export function longestComplementary(a, b) {
  const x = toDna(a), y = reverse(toDna(b))
  let best = 0
  const prev = new Array(y.length + 1).fill(0)
  for (let i = 1; i <= x.length; i++) {
    let diag = 0
    for (let j = 1; j <= y.length; j++) {
      const save = prev[j]
      prev[j] = pairs(x[i - 1], y[j - 1]) ? diag + 1 : 0
      if (prev[j] > best) best = prev[j]
      diag = save
    }
  }
  return best
}

/** Longest hairpin stem: a stretch that pairs with a later stretch, with a loop of at least 3 bases. */
export function longestHairpin(seq) {
  const s = toDna(seq)
  let best = 0
  for (let i = 0; i < s.length; i++) {
    for (let j = i + 4; j < s.length; j++) {
      let k = 0
      while (i + k < j - k - 3 && pairs(s[i + k], s[j - k])) k++
      if (k > best) best = k
    }
  }
  return best
}
