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

/** FASTQ: @header, sequence, + line, quality. The quality may start with @ or +, so its length (not its first character) ends it. */
function parseFastq(lines) {
  const records = []
  const isPlus = (l) => (l ?? '').trimStart().startsWith('+')
  /**
   * Is line `at` the header of a whole record: a sequence, a + line, and a quality of the same length? Only a full match
   * counts, so a quality line that merely starts with @ is not mistaken for one.
   */
  const startsRecord = (at) => {
    if (!(lines[at] ?? '').trimStart().startsWith('@')) return false
    let j = at + 1, len = 0
    while (j < lines.length && !isPlus(lines[j]) && !lines[j].trimStart().startsWith('@')) len += lines[j++].replace(/[\s\d]/g, '').length
    if (!isPlus(lines[j])) return false
    let q = 0
    for (j++; j < lines.length && q < len; j++) q += lines[j].trim().length
    return len > 0 && q === len
  }
  let i = 0
  while (i < lines.length) {
    // parseRecords trims leading spaces before choosing FASTQ, so a header may be indented here too
    if (!lines[i].trimStart().startsWith('@')) { i++; continue }
    const header = lines[i++].trimStart().slice(1).trim()
    let seq = ''
    // a sequence never holds @, so a header there means this record has no + line
    while (i < lines.length && !isPlus(lines[i]) && !lines[i].trimStart().startsWith('@')) seq += lines[i++].replace(/[\s\d]/g, '')
    let qual = ''
    if (isPlus(lines[i])) {
      i++ // the + line
      while (i < lines.length && qual.length < seq.length) {
        // a short or missing quality line must not swallow the next record
        if (startsRecord(i)) break
        const q = lines[i].trim()
        if (qual.length > 0 && qual.length + q.length > seq.length) break
        qual += q
        i++
      }
    }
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
 * whatever else as `description`. Fields count only when every word after the id is one (as basecallers write
 * them); free text such as a protein title with OS=Homo sapiens stays a description.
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

/** Phred quality string (+33, or +64 when it looks like it) -> { length, meanQ, min, ge10, offset }; meanQ averages the error probabilities, not the Q values. */
export function qualityStats(qual, offset = phredOffset(qual)) {
  if (!qual) return null
  let err = 0, min = 93, good = 0
  for (let i = 0; i < qual.length; i++) {
    const q = qual.charCodeAt(i) - offset
    if (q < 0 || q > 93) return null
    err += 10 ** (-q / 10)
    if (q < min) min = q
    if (q >= 10) good++
  }
  return { length: qual.length, meanQ: -10 * Math.log10(err / qual.length), min, ge10: good / qual.length, offset }
}

/**
 * 33 (the usual) or 64 (older files), judged on every quality string of a file together. Characters below @ exist only
 * in Phred+33, so quality strings with none of them, reaching above J (the top of the usual range) but not above j (the
 * top of the older one), are read as Phred+64. A short, all-high Phred+33 read stays 33. Takes a string or a list of them.
 */
export function phredOffset(quals) {
  if (!quals) return 33
  let min = 255, max = 0
  for (const qual of typeof quals === 'string' ? [quals] : quals) {
    if (!qual) continue
    for (let i = 0; i < qual.length; i++) {
      const c = qual.charCodeAt(i)
      if (c < min) min = c
      if (c > max) max = c
    }
  }
  return min >= 64 && max > 74 && max <= 106 ? 64 : 33
}

/** Replace the bases whose quality is below `minQ` with N. Returns { seq, masked }; needs a quality string as long as the sequence. */
export function maskLowQuality(seq, qual, minQ, offset = phredOffset(qual)) {
  if (!qual || qual.length !== seq.length || !(minQ > 0)) return { seq, masked: 0 }
  let out = ''
  let masked = 0
  for (let i = 0; i < seq.length; i++) {
    if (qual.charCodeAt(i) - offset < minQ) { out += 'N'; masked++ } else out += seq[i]
  }
  return { seq: out, masked }
}

/**
 * Quality along one read for a plot: at most `maxPoints` points, each a run of `binSize` bases (1 when the read is short
 * enough). `mean` averages error probabilities, as meanQ does; `min` is the lowest Q in the run. x is the run's centre,
 * 1-based. Null when the quality string is empty or not valid.
 */
export function qualitySeries(qual, offset = phredOffset(qual), maxPoints = 600) {
  if (!qual) return null
  const n = qual.length
  const binSize = Math.max(1, Math.ceil(n / maxPoints))
  const points = []
  for (let from = 0; from < n; from += binSize) {
    const to = Math.min(n, from + binSize)
    let err = 0, min = 93
    for (let i = from; i < to; i++) {
      const q = qual.charCodeAt(i) - offset
      if (q < 0 || q > 93) return null
      err += 10 ** (-q / 10)
      if (q < min) min = q
    }
    points.push({ x: (from + 1 + to) / 2, from: from + 1, to, mean: -10 * Math.log10(err / (to - from)), min })
  }
  return { points, binSize }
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
    runs.push({ start: m.index + 1, end: m.index + m[0].length, len: m[0].length, gap: nn === 0, ns: nn, gaps: m[0].length - nn })
  }
  return { runs, n, gaps, total: n + gaps, longest }
}

/**
 * Unknown stretches whose length is not a multiple of 3 can shift the reading frame after them: an N run stands
 * for as many bases as it says only if the sequencer or assembler knew, and removing a gap changes the length for
 * certain. Single Ns are routine in basecalls and skipped. Each risk carries `count`, the number of bases that may
 * be off, and `cause`: 'gap' (the gap characters removed) or 'n' (the Ns written). A run that mixes both can carry one of each.
 */
export function frameRisks(runs, gapMode) {
  const risks = []
  for (const r of runs) {
    if (gapMode === 'remove' && r.gaps % 3 !== 0) risks.push({ ...r, cause: 'gap', count: r.gaps })
    const unknown = gapMode === 'n' ? r.len : r.ns // the N positions that stay (gaps count as N only when turned into N)
    if (unknown >= 4 && unknown % 3 !== 0) risks.push({ ...r, cause: 'n', count: unknown })
  }
  return risks
}

const NT = 'ACGTUNRYKMSWBDHV'

/**
 * 'dna' | 'rna' | 'protein' | 'empty'. Short A/C/G/T-only text is read as DNA; the user can override.
 * R, Y, K, M, S, W, B, D, H, V and N are IUPAC codes but also amino acids, so a peptide such as FLAG
 * (DYKDDDDK) or 6×His fits the code set entirely. Real DNA is mostly plain A, C, G, T, U (N counts too),
 * which also keeps degenerate primers like 515F (GTGYCAGCMGCCGCGGTAA) on the nucleotide side.
 * Nucleic acid also shows at least two of A, C, G, T/U (a Gly-Ser linker such as GGGGSGGGGS does not),
 * except poly-A, poly-T and poly-U, and strings of eight or more that are at least half N with no other letter than A, C, G, T, U. A mix of U and T counts as whichever is more common; the tools then
 * flag the odd letters.
 */
export function detectType(seq) {
  const s = seq.toUpperCase().replace(/[-*.]/g, '')
  if (!s) return 'empty'
  let nt = 0, plain = 0, u = 0, t = 0, n = 0
  const bases = new Set()
  for (const c of s) {
    if (NT.includes(c)) nt++
    if ('ACGTUN'.includes(c)) plain++
    if (c === 'N') n++
    if (c === 'U') u++
    if (c === 'T') t++
    if ('ACGTU'.includes(c)) bases.add(c === 'U' ? 'T' : c)
  }
  // a long read that is mostly N and otherwise A, C, G, T or U (heavily masked) has too few real bases to count, but is not a peptide
  const nHeavy = s.length >= 8 && n / s.length >= 0.5 && plain === s.length
  const nucleic = nt / s.length >= 0.9 && plain / s.length >= 0.5 && (bases.size >= 2 || /^[ATU]{8,}$/.test(s) || nHeavy)
  if (nucleic) return u > t ? 'rna' : 'dna'
  return 'protein'
}

/** True for DNA or RNA of ten letters or more. */
export function looksNucleic(seq) {
  const type = detectType(seq)
  return (type === 'dna' || type === 'rna') && seq.replace(/[-*.]/g, '').length >= 10
}

export const TYPE_NAME = { dna: 'DNA', rna: 'RNA', protein: 'Protein', empty: '—' }

/** Characters that do not belong to the given type; returns the unique offenders. */
export function invalidChars(seq, type) {
  const ok = type === 'protein' ? 'ACDEFGHIKLMNPQRSTVWYXBZJUO*-.' : type === 'rna' ? NT.replace('T', '') + '-.' : NT.replace('U', '') + '-.'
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

/** G+C share: S (G or C) counts as GC, W (A or T) as not, other ambiguity codes are left out. Null when there are none. */
export function gcContent(seq) {
  let gc = 0, n = 0
  for (const c of seq.toUpperCase()) {
    if ('GCS'.includes(c)) { gc++; n++ } else if ('ATUW'.includes(c)) n++
  }
  return n ? gc / n : null
}

/**
 * G+C share (percent) in windows of `win` bases along the sequence, counted as gcContent does (N and other ambiguity
 * codes are left out). A window with fewer than half of its bases countable is a gap (y null). At most `maxPoints`
 * windows; x is the window's centre, 1-based. Empty when the sequence is shorter than one window.
 */
export function gcWindows(seq, win, maxPoints = 600) {
  const s = seq.toUpperCase()
  const n = s.length
  if (!(win >= 1) || n < win) return []
  const gcSum = new Int32Array(n + 1), allSum = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const c = s[i]
    const isGc = 'GCS'.includes(c), isAt = 'ATUW'.includes(c)
    gcSum[i + 1] = gcSum[i] + (isGc ? 1 : 0)
    allSum[i + 1] = allSum[i] + (isGc || isAt ? 1 : 0)
  }
  const starts = n - win + 1
  const step = Math.max(1, Math.ceil(starts / maxPoints))
  const out = []
  for (let a = 0; a < starts; a += step) {
    const known = allSum[a + win] - allSum[a]
    out.push({ x: a + (win + 1) / 2, from: a + 1, to: a + win, y: known * 2 >= win ? ((gcSum[a + win] - gcSum[a]) / known) * 100 : null })
  }
  return out
}

export function baseCounts(seq) {
  const counts = { A: 0, C: 0, G: 0, T: 0, U: 0, other: 0 }
  for (const c of seq.toUpperCase()) {
    if (c in counts) counts[c]++
    else if (c !== '-' && c !== '.') counts.other++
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
/**
 * The NCBI genetic codes (https://www.ncbi.nlm.nih.gov/Taxonomy/Utils/wprintgc.cgi), one row per table:
 * [id, name, amino acid of each of the 64 codons, start marks]. Codons run TTT, TTC, TTA, TTG, TCT... (first, second and
 * third base each over T C A G); `*` is a stop, and `M` under the start marks is a codon that can start translation.
 */
const NCBI_CODES = [
  ['1', 'Standard', 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '---M------**--*----M---------------M----------------------------'],
  ['2', 'Vertebrate Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSS**VVVVAAAADDEEGGGG',
    '----------**--------------------MMMM----------**---M------------'],
  ['3', 'Yeast Mitochondrial', 'FFLLSSSSYY**CCWWTTTTPPPPHHQQRRRRIIMMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**----------------------MM---------------M------------'],
  ['4', 'Mold, Protozoan, Coelenterate Mitochondrial; Mycoplasma/Spiroplasma', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--MM------**-------M------------MMMM---------------M------------'],
  ['5', 'Invertebrate Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSSSVVVVAAAADDEEGGGG',
    '---M------**--------------------MMMM---------------M------------'],
  ['6', 'Ciliate, Dasycladacean and Hexamita Nuclear', 'FFLLSSSSYYQQCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--------------*--------------------M----------------------------'],
  ['9', 'Echinoderm and Flatworm Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG',
    '----------**-----------------------M---------------M------------'],
  ['10', 'Euplotid Nuclear', 'FFLLSSSSYY**CCCWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**-----------------------M----------------------------'],
  ['11', 'Bacterial, Archaeal and Plant Plastid', 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '---M------**--*----M------------MMMM---------------M------------'],
  ['12', 'Alternative Yeast Nuclear', 'FFLLSSSSYY**CC*WLLLSPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**--*----M---------------M----------------------------'],
  ['13', 'Ascidian Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSGGVVVVAAAADDEEGGGG',
    '---M------**----------------------MM---------------M------------'],
  ['14', 'Alternative Flatworm Mitochondrial', 'FFLLSSSSYYY*CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG',
    '-----------*-----------------------M----------------------------'],
  ['15', 'Blepharisma Nuclear', 'FFLLSSSSYY*QCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------*---*--------------------M----------------------------'],
  ['16', 'Chlorophycean Mitochondrial', 'FFLLSSSSYY*LCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------*---*--------------------M----------------------------'],
  ['21', 'Trematode Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNNKSSSSVVVVAAAADDEEGGGG',
    '----------**-----------------------M---------------M------------'],
  ['22', 'Scenedesmus obliquus Mitochondrial', 'FFLLSS*SYY*LCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '------*---*---*--------------------M----------------------------'],
  ['23', 'Thraustochytrium Mitochondrial', 'FF*LSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--*-------**--*-----------------M--M---------------M------------'],
  ['24', 'Rhabdopleuridae Mitochondrial', 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSSKVVVVAAAADDEEGGGG',
    '---M------**-------M---------------M---------------M------------'],
  ['25', 'Candidate Division SR1 and Gracilibacteria', 'FFLLSSSSYY**CCGWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '---M------**-----------------------M---------------M------------'],
  ['26', 'Pachysolen tannophilus Nuclear', 'FFLLSSSSYY**CC*WLLLAPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**--*----M---------------M----------------------------'],
  ['27', 'Karyorelict Nuclear', 'FFLLSSSSYYQQCCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--------------*--------------------M----------------------------'],
  ['28', 'Condylostoma Nuclear', 'FFLLSSSSYYQQCCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**--*--------------------M----------------------------'],
  ['29', 'Mesodinium Nuclear', 'FFLLSSSSYYYYCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--------------*--------------------M----------------------------'],
  ['30', 'Peritrich Nuclear', 'FFLLSSSSYYEECC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '--------------*--------------------M----------------------------'],
  ['31', 'Blastocrithidia Nuclear', 'FFLLSSSSYYEECCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '----------**-----------------------M----------------------------'],
  ['32', 'Balanophoraceae Plastid', 'FFLLSSSSYY*WCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG',
    '---M------*---*----M------------MMMM---------------M------------'],
  ['33', 'Cephalodiscidae Mitochondrial UAA-Tyr', 'FFLLSSSSYYY*CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSSKVVVVAAAADDEEGGGG',
    '---M-------*-------M---------------M---------------M------------'],
]

function table(id, name, aas, marks) {
  const codons = {}
  const starts = []
  let i = 0
  for (const a of BASES) for (const b of BASES) for (const c of BASES) {
    codons[a + b + c] = aas[i]
    if (marks[i] === 'M') starts.push(a + b + c)
    i++
  }
  return { id, name, codons, starts: [...starts.filter((c) => c === 'ATG'), ...starts.filter((c) => c !== 'ATG')] }
}

export const CODE_TABLES = NCBI_CODES.map((row) => table(...row))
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
  if (/^[-.]{3}$/.test(codon)) return '-' // a whole codon of gaps (gaps kept) stays a gap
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
    let protein = translate(s.slice(from, to), tableId)
    // a start codon of the table (TTG, CTG...) is translated as the initiator Met
    if (start === 'table' && protein) protein = 'M' + protein.slice(1)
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

/** Average residue masses (Da). */
const RESIDUE = {
  G: 57.0519, A: 71.0788, S: 87.0782, P: 97.1167, V: 99.1326, T: 101.1051, C: 103.1388, L: 113.1594, I: 113.1594,
  N: 114.1038, D: 115.0886, Q: 128.1307, K: 128.1741, E: 129.1155, M: 131.1926, H: 137.1411, F: 147.1766, R: 156.1875,
  Y: 163.176, W: 186.2132,
}
const WATER = 18.01524
const ACETYL = 42.0367 // mass added by acetylation
const AMIDE = -0.9848 // mass change on amidation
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

/** Rewrites H2N-, -NH2 and -COOH as amino-, -amide and -OH, outside header lines. */
export function markTermini(text) {
  return String(text ?? '').split('\n').map((line) => (/^\s*[>@]/.test(line) ? line : line
    .replace(/^(\s*)(?:H2N|H₂N|NH2|NH₂)-/i, '$1amino-')
    .replace(/-(?:CO)?NH[2₂](\s*)$/i, '-amide$1')
    .replace(/-COOH(\s*)$/i, '-OH$1'))).join('\n')
}

/** Splits end groups (H-, amino-, Ac-, -OH, -amide) off a sequence; `acetyl` and `amide` are undefined when not written. */
export function readTermini(seq) {
  let out = seq, acetyl, amide
  const tail = out.match(/-(amide|OH)$/i)
  if (tail) {
    amide = tail[1].toLowerCase() === 'amide'
    out = out.slice(0, tail.index)
  }
  // "AC-" and "H-" count only with an end group on the other side ("Ac-" always counts)
  if (/^Ac-/.test(out) || (tail && /^ac-/i.test(out))) {
    acetyl = true
    out = out.slice(3)
  } else if (/^amino-/.test(out) || (tail && /^H-/.test(out))) {
    acetyl = false
    out = out.slice(out.indexOf('-') + 1)
  }
  return { seq: out, acetyl, amide }
}

/** Each record of a protein text: its sequence line numbers and written end groups. */
function terminiRecords(lines) {
  const records = [[]]
  lines.forEach((line, i) => {
    if (line.trimStart().startsWith('>')) records.push([])
    else if (/[^\s\d]/.test(line)) records.at(-1).push(i)
  })
  return records.filter((at) => at.length).map((at) => {
    const seq = markTermini(at.map((i) => lines[i]).join('\n')).replace(/[\s\d]/g, '')
    return { at, ...readTermini(seq) }
  })
}

/** `acetyl` and `amide` over all records: true, false, null (mixed) or undefined (not written). */
export function writtenTermini(text) {
  const records = terminiRecords(String(text ?? '').split('\n'))
  const over = (end) => {
    if (records.every((r) => r[end] === undefined)) return undefined
    if (records.every((r) => r[end] === true)) return true
    return records.some((r) => r[end] === true) ? null : false
  }
  return { acetyl: over('acetyl'), amide: over('amide') }
}

/** Writes or removes Ac- and -NH2 in every record; an undefined end is kept as written. */
export function setTermini(text, { acetyl, amide }) {
  if (/^\s*@/.test(text)) return text
  const lines = String(text ?? '').split('\n')
  for (const r of terminiRecords(lines)) {
    const first = r.at[0], last = r.at.at(-1)
    if (r.acetyl !== undefined) lines[first] = lines[first].replace(/^([\s\d]*)(?:Ac|H|H2N|H₂N|NH2|NH₂)-/i, '$1')
    if (r.amide !== undefined) lines[last] = lines[last].replace(/-(?:amide|OH|COOH|(?:CO)?NH[2₂])(\s*)$/i, '$1')
    // a first residue written H- or AC- would read as an end group once the other end has one
    if ((amide ?? r.amide) && !(acetyl ?? r.acetyl)) lines[first] = lines[first].replace(/^([\s\d]*)(H|AC)-/i, '$1$2')
    if (acetyl ?? r.acetyl) lines[first] = lines[first].replace(/^([\s\d]*)/, '$1Ac-')
    if (amide ?? r.amide) lines[last] = `${lines[last].trimEnd()}-NH2`
  }
  return lines.join('\n')
}

/** Counts of the 20 amino acids, the first and last of them (`ends`), and what was left out (stops, X, B, Z, J, U, O, gaps). */
export function composition(protein) {
  const counts = Object.fromEntries([...AMINO].map((a) => [a, 0]))
  let skipped = 0
  const ends = {}
  for (const c of protein.toUpperCase()) {
    if (c in counts) {
      counts[c]++
      ends.first ??= c
      ends.last = c
    } else skipped++
  }
  return { counts, ends, skipped, length: AMINO.split('').reduce((n, a) => n + counts[a], 0) }
}

/** pK values of Bjellqvist et al. 1994, Table 1; nterm 7.5 for unlisted residues. */
const PK = { nterm: 7.5, cterm: 3.55, D: 4.05, E: 4.45, H: 5.98, C: 9.0, Y: 10.0, K: 10.0, R: 12.0 }
const PK_NTERM = { A: 7.59, M: 7.0, S: 6.93, P: 8.36, T: 6.82, V: 7.44, E: 7.7 }
/** Side chain of a C-terminal Asp or Glu. */
const PK_CTERM_SIDE = { D: 4.55, E: 4.75 }

/** Net charge at `ph` by Henderson–Hasselbalch; `ends` holds the first and last residue, `acetyl` and `amide`. */
export function netCharge(counts, ph, ends = {}) {
  const pos = (pk, n) => (n / (1 + 10 ** (ph - pk)))
  const neg = (pk, n) => (n / (1 + 10 ** (pk - ph)))
  // C-terminal Asp or Glu side chain, free C-terminus only
  const last = !ends.amide && ends.last in PK_CTERM_SIDE ? neg(PK_CTERM_SIDE[ends.last], 1) - neg(PK[ends.last], 1) : 0
  const nterm = ends.acetyl ? 0 : pos(PK_NTERM[ends.first] ?? PK.nterm, 1)
  const cterm = ends.amide ? 0 : neg(PK.cterm, 1)
  return nterm + pos(PK.K, counts.K) + pos(PK.R, counts.R) + pos(PK.H, counts.H)
    - cterm - neg(PK.D, counts.D) - neg(PK.E, counts.E) - neg(PK.C, counts.C) - neg(PK.Y, counts.Y) - last
}

/** 'positive' or 'negative' when the chain has no group with that charge, 'both' when it has none at all, else null. */
export function missingCharge(counts, ends = {}) {
  const positive = ends.acetyl && !(counts.K + counts.R + counts.H)
  const negative = ends.amide && !(counts.D + counts.E + counts.C + counts.Y)
  return positive && negative ? 'both' : positive ? 'positive' : negative ? 'negative' : null
}

/** Isoelectric point by bisection on the net charge, or null when the net charge does not change sign from pH 0 to 14. */
export function isoelectricPoint(counts, ends) {
  if (missingCharge(counts, ends)) return null
  let lo = 0, hi = 14
  if (netCharge(counts, lo, ends) < 0 || netCharge(counts, hi, ends) > 0) return null
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (netCharge(counts, mid, ends) > 0) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * Kyte–Doolittle hydropathy along a protein: the mean over a window of `win` residues (odd, equal weights), set at the
 * window's centre; only full windows. Positions count the 20 amino acids only (stops, X and gaps are left out, as in the
 * composition). At most `maxPoints` windows, sampled at regular steps. Empty when there are fewer residues than the window.
 */
export function hydropathySeries(seq, win = 9, maxPoints = 600) {
  const w = Math.max(1, Math.floor(win) | 1)
  const res = [...seq.toUpperCase()].filter((c) => c in HYDRO)
  if (res.length < w) return []
  const sum = new Float64Array(res.length + 1)
  for (let i = 0; i < res.length; i++) sum[i + 1] = sum[i] + HYDRO[res[i]]
  const windows = res.length - w + 1
  const step = Math.max(1, Math.ceil(windows / maxPoints))
  const out = []
  for (let a = 0; a < windows; a += step) out.push({ x: a + (w + 1) / 2, y: (sum[a + w] - sum[a]) / w })
  return out
}

/** Net charge against pH from 0 to 14, with the same pK values as netCharge. */
export function chargeCurve(counts, ends, step = 0.1) {
  const out = []
  for (let k = 0; k * step <= 14 + 1e-9; k++) {
    const ph = Math.round(k * step * 1e6) / 1e6
    out.push({ x: ph, y: netCharge(counts, ph, ends) })
  }
  return out
}

/** Everything the Protein Properties tool shows for one sequence. Stops and unknown letters are ignored (and counted). */
export function proteinProps(seq, { acetyl = false, amide = false } = {}) {
  const { counts, ends: residues, skipped, length } = composition(seq)
  const ends = { ...residues, acetyl, amide }
  if (!length) return null
  let mass = WATER + (acetyl ? ACETYL : 0) + (amide ? AMIDE : 0)
  let hydro = 0
  for (const a of AMINO) { mass += counts[a] * RESIDUE[a]; hydro += counts[a] * (HYDRO[a] ?? 0) }
  // Pace et al. 1995, 280 nm: Trp 5500, Tyr 1490, cystine 125 per disulfide
  const base = counts.W * 5500 + counts.Y * 1490
  const pairs = Math.floor(counts.C / 2)
  return {
    counts, ends, skipped, length, mass,
    pI: isoelectricPoint(counts, ends),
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
  const s = text.replace(/\*/g, 'Ter').replace(/[\s\-,.]/g, '')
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

/** True for text made only of codes such as Met-Ala-Lys, at least two of them. */
export function looksThreeLetter(text) {
  return /^(?:[A-Z][a-z]{2}[\s,.*-]*){2,}$/.test(text) && !fromThreeLetter(text).bad.length
}

/** One protein as typed -> its residues, what could not be read, and its end groups (`used`: written ones override `mods`). */
export function readProtein(text, three, mods) {
  const ends = readTermini(text)
  const parsed = three ? fromThreeLetter(ends.seq) : { seq: ends.seq.toUpperCase().replace(/[-*.]/g, ''), bad: [] }
  return {
    ...parsed, typed: ends.seq,
    used: { acetyl: ends.acetyl ?? mods.acetyl, amide: ends.amide ?? mods.amide },
    written: ends.acetyl !== undefined || ends.amide !== undefined,
  }
}

/** A short number for a sequence, to tell proteins apart. */
const hash = (text) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 0)

/** A key for each protein: name, sequence and end groups, numbered when they repeat. */
function proteinKeys(rows) {
  const seen = new Map()
  return rows.map((r) => {
    const key = [r.name, r.seq.length, hash(r.seq), r.used.acetyl ? 'Ac' : '', r.used.amide ? 'NH2' : ''].join('|')
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return `${key}|${n}`
  })
}

/** The saved A280 reading of each protein, or ''. A bare value (older saves) belongs to the first one. */
export function readReadings(saved, rows) {
  if (!saved.startsWith('{')) return rows.map((r, i) => (i === 0 && !saved.includes('=') ? saved : ''))
  let byKey = {}
  try { byKey = JSON.parse(saved) } catch {}
  return proteinKeys(rows).map((k) => (typeof byKey[k] === 'string' ? byKey[k] : ''))
}

/** Readings as saved text, '' when there are none. */
export function writeReadings(rows, readings) {
  const keys = proteinKeys(rows)
  const given = keys.map((k, i) => [k, readings[i]]).filter(([, v]) => v)
  return given.length ? JSON.stringify(Object.fromEntries(given)) : ''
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

/** Fitted parameters a to g of the Mg²⁺ correction, Table 2 of Owczarzy et al. 2008 (K⁻¹). */
const MG_PARAMS = { a: 3.92e-5, b: -9.11e-6, c: 6.26e-5, d: 1.42e-5, e: -4.82e-4, f: 5.25e-4, g: 8.31e-5 }
/** Association constant of Mg²⁺ with dNTPs: 3·10⁴ M⁻¹, which is 30 per mM because freeMagnesium works in mM. */
const MG_DNTP_KA = 30

/** Free Mg²⁺ (mM) from its binding equilibrium with the dNTPs. */
export function freeMagnesium(mg, dntp) {
  const b = MG_DNTP_KA * (dntp - mg) + 1
  return (-b + Math.sqrt(b * b + 4 * MG_DNTP_KA * mg)) / (2 * MG_DNTP_KA)
}

/**
 * Melting temperature (°C). Nearest-neighbour (SantaLucia 1998) with the sodium correction of Owczarzy et al. 2004 and, where
 * Mg²⁺ dominates, that of Owczarzy et al. 2008. `oligoNm` is the strand concentration, `naMm` the monovalent salt,
 * `mgMm` and `dntpMm` the total Mg²⁺ and dNTPs. `target` 'template': the oligo far exceeds its target (PCR, sequencing);
 * 'oligo': a complementary oligo at the same concentration. Needs A, C, G, T only.
 */
export function tmNearestNeighbour(seq, { naMm = 50, oligoNm = 250, mgMm = 0, dntpMm = 0, target = 'template' } = {}) {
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
  const ct = oligoNm * 1e-9
  const k = selfComp || target === 'template' ? ct : ct / 2
  const inv1M = 1 / ((dH * 1000) / (dS + R * Math.log(k)))
  const gc = [...s].filter((c) => 'GC'.includes(c)).length
  const fGC = gc / s.length
  const mon = naMm / 1000
  const mg = mgMm > 0 ? freeMagnesium(mgMm, dntpMm) / 1000 : 0
  const ratio = mon > 0 ? Math.sqrt(mg) / mon : Infinity
  if (!(mg > 0) || ratio < 0.22) {
    const lnMon = Math.log(mon)
    return 1 / (inv1M + (4.29 * fGC - 3.95) * 1e-5 * lnMon + 9.40e-6 * lnMon ** 2) - 273.15
  }
  const lnMg = Math.log(mg), lnMon = Math.log(mon)
  const m = MG_PARAMS
  const a = ratio >= 6 ? m.a : 3.92e-5 * (0.843 - 0.352 * Math.sqrt(mon) * lnMon)
  const d = ratio >= 6 ? m.d : 1.42e-5 * (1.279 - 4.03e-3 * lnMon - 8.03e-3 * lnMon ** 2)
  const g = ratio >= 6 ? m.g : 8.31e-5 * (0.486 - 0.258 * lnMon + 5.25e-3 * lnMon ** 3)
  return 1 / (inv1M + a + m.b * lnMg + fGC * (m.c + d * lnMg) + (m.e + m.f * lnMg + g * lnMg ** 2) / (2 * (s.length - 1))) - 273.15
}

/** Quick estimates: 2 °C per A/T plus 4 °C per G/C under 14 nt, a GC-content formula from 14 nt. */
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

/** Longest run of one base; an ambiguity code is no known base, so it ends a run. */
export function longestRun(seq) {
  let best = 0, run = 0, prev = ''
  for (const c of seq.toUpperCase()) {
    run = !'ACGTU'.includes(c) ? 0 : c === prev ? run + 1 : 1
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
