// Run with `npm test` (Node's built-in test runner; no dependencies).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as s from './seq.js'

const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg ?? ''} got ${got}, want ${want} ± ${tol}`)
const rnd = (n, seed = 7) => { let x = seed, out = ''; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out += 'ACGT'[(x >> 16) & 3] } return out }
const phred = (...qs) => qs.map((q) => String.fromCharCode(q + 33)).join('')

// ── parsing ─────────────────────────────────────────────────────────────────

test('FASTA: records, names, bare text, numbering and name-only entries', () => {
  assert.deepEqual(s.parseRecords('>a b\nACGT\nAC\n>c\nTT 1 2').map((r) => [r.name, r.seq, r.format]), [['a b', 'ACGTAC', 'fasta'], ['c', 'TT', 'fasta']])
  assert.deepEqual(s.parseRecords(' acg t\n12 ac').map((r) => [r.seq, r.format]), [['acgtac', 'raw']])
  assert.deepEqual(s.parseRecords('>only').map((r) => [r.name, r.seq]), [['only', '']])
})

test('FASTQ: records, wrapped lines, qualities that start with @ or +', () => {
  const two = s.parseRecords('@read1 runid=abc ch=12\nATGAAAGCT\n+\nIIIIIIIII\n@read2\nCCCGGG\n+read2\nIIIIII\n')
  assert.deepEqual(two.map((r) => [r.name, r.seq, r.qual, r.format]), [['read1', 'ATGAAAGCT', 'IIIIIIIII', 'fastq'], ['read2', 'CCCGGG', 'IIIIII', 'fastq']])
  assert.deepEqual(s.parseRecords('@r1\nACGT\n+\n@III\n@r2\nGG\n+\nII').map((r) => [r.name, r.seq, r.qual]), [['r1', 'ACGT', '@III'], ['r2', 'GG', 'II']])
  assert.equal(s.parseRecords('@r\nACGT\n+\n+III')[0].qual, '+III')
  assert.equal(s.parseRecords('@r\nACGT\nACGT\n+\nIIII\nIIII')[0].qual, 'IIIIIIII')
})

test('FASTQ: a short or missing quality does not swallow the next record', () => {
  const recs = s.parseRecords('@r1\nACGTAC\n+\nIII\n@r2\nGG\n+\nII')
  assert.deepEqual(recs.map((r) => r.name), ['r1', 'r2'])
  assert.equal(recs[0].qual, undefined)
  assert.match(recs[0].qualError, /3 characters but the sequence has 6/)
  assert.equal(recs[1].qual, 'II')
  const noPlus = s.parseRecords('@r1\nACGT\n@r2\nGG\n+\nII')
  assert.deepEqual(noPlus.map((r) => [r.name, r.seq]), [['r1', 'ACGT'], ['r2', 'GG']])
})

test('headers: Guppy key=value, Dorado tags, free text and Illumina', () => {
  const guppy = s.headerInfo('8a3b-11 runid=abc123 read=1234 ch=56 start_time=2024-03-01T10:20:30Z flow_cell_id=FAX1 basecall_model_version_id=dna_r10.4.1_e8.2_400bps_sup@v4.2.0', true)
  assert.equal(guppy.id, '8a3b-11')
  assert.equal(guppy.fields.length, 6)
  assert.deepEqual(guppy.fields[0], { key: 'runid', value: 'abc123' })
  const dorado = s.headerInfo('9f2e qs:i:15 du:f:25.4 ns:i:127000 st:Z:2024-03-01T10:20:30.123+00:00 RG:Z:abc_sup', true)
  assert.equal(dorado.fields.map((f) => f.key).join(','), 'qs,du,ns,st,RG')
  assert.equal(dorado.fields[3].value, '2024-03-01T10:20:30.123+00:00')
  const uni = s.headerInfo('sp|P0CG47|UBQ_HUMAN Polyubiquitin-B OS=Homo sapiens OX=9606 GN=UBB', false)
  assert.deepEqual(uni.fields, [])
  const ill = s.headerInfo('M00123:45:000000000-A1B2C:1:1101:15589:1331 1:N:0:1', true)
  assert.deepEqual([ill.id, ill.fields, ill.description], ['M00123:45:000000000-A1B2C:1:1101:15589:1331', [], '1:N:0:1'])
})

test('detectType', () => {
  const cases = {
    ATGCNNATGC: 'dna', AUGCAUGC: 'rna', MSELAMKLVV: 'protein', DYKDDDDK: 'protein', HHHHHH: 'protein', MKRSTWYV: 'protein',
    GTGYCAGCMGCCGCGGTAA: 'dna', GAYTGGCARAAYMG: 'dna', GGGGSGGGGS: 'protein', GSGSGS: 'protein', TTTTTTTTTTTTTTTTTTTT: 'dna',
    UUUUUUUUUU: 'rna', AUGTTT: 'dna', AUGUUT: 'rna', NNNNNNNN: 'dna', MNNNNNNNNN: 'protein', ACGT: 'dna', '': 'empty',
  }
  for (const [seq, want] of Object.entries(cases)) assert.equal(s.detectType(seq), want, seq)
})

// ── quality ─────────────────────────────────────────────────────────────────

test('qualityStats: mean Q comes from error rates, not from the Q values', () => {
  near(s.qualityStats('IIII').meanQ, 40, 1e-9)
  const mixed = s.qualityStats(phred(40, 20))
  assert.equal(mixed.min, 20)
  assert.equal(mixed.ge10, 1)
  near(mixed.meanQ, 22.97, 0.01)
  assert.equal(s.qualityStats('II\u0001'), null)
})

test('phredOffset: usual files are +33, real +64 files are +64', () => {
  assert.equal(s.phredOffset(phred(3, 8, 12, 20, 25, 30, 35, 18, 9)), 33)
  assert.equal(s.phredOffset(phred(30, 33, 35, 38, 31, 36)), 33)
  assert.equal(s.phredOffset(String.fromCharCode(66, 80, 90, 100, 104)), 64)
  assert.equal(s.phredOffset(['I5', undefined]), 33)
})

test('phredOffset: short reads of uniformly high quality are ambiguous, so an explicit offset must win', () => {
  const polished = phred(35, 41, 45, 50, 38, 44) // Q35 to Q50, Phred+33
  assert.equal(s.phredOffset(polished), 64, 'Auto reads it as +64: the reason the tools offer +33')
  near(s.qualityStats(polished, 33).meanQ, 37, 3, 'with +33 the mean Q is sensible')
  assert.deepEqual(s.maskLowQuality('ACGTAC', polished, 20, 33), { seq: 'ACGTAC', masked: 0 })
  assert.equal(s.maskLowQuality('ACGTAC', polished, 20).masked, 6, 'Auto would mask every base')
})

test('maskLowQuality: bases below the threshold become N', () => {
  assert.deepEqual(s.maskLowQuality('ACGT', '!+5I', 10), { seq: 'NCGT', masked: 1 })
  assert.deepEqual(s.maskLowQuality('ACGT', '!+5I', 11), { seq: 'NNGT', masked: 2 })
  assert.deepEqual(s.maskLowQuality('ACGT', '!+5I', 20), { seq: 'NNGT', masked: 2 })
  assert.deepEqual(s.maskLowQuality('ACGT', '!+5I', 21), { seq: 'NNNT', masked: 3 })
  for (const q of [null, 0]) assert.deepEqual(s.maskLowQuality('ACGT', '!+5I', q), { seq: 'ACGT', masked: 0 })
  assert.deepEqual(s.maskLowQuality('ACGT', 'II', 10), { seq: 'ACGT', masked: 0 })
  assert.deepEqual(s.maskLowQuality('ACGT', undefined, 10), { seq: 'ACGT', masked: 0 })
})

test('qualitySeries: bins long reads', () => {
  const q = phred(...Array.from({ length: 1500 }, (_, i) => 10 + (i % 30)))
  const { points, binSize } = s.qualitySeries(q, 33, 600)
  assert.equal(binSize, 3)
  assert.equal(points.length, 500)
  assert.ok(points.every((p) => p.min <= p.mean + 1e-9))
})

// ── unknown bases and the reading frame ─────────────────────────────────────

test('unknownRuns', () => {
  const u = s.unknownRuns('ATNNNGC--A.')
  assert.deepEqual([u.n, u.gaps, u.total, u.longest], [3, 3, 6, 3])
  assert.deepEqual(u.runs.map((r) => [r.start, r.end, r.gap]), [[3, 5, false], [8, 9, true], [11, 11, true]])
})

test('frameRisks: one risk per cause', () => {
  const runs = (x) => s.unknownRuns(x).runs
  const summary = (x, mode) => s.frameRisks(runs(x), mode).map((r) => [r.cause, r.count])
  assert.deepEqual(summary('ACGNNNNNNNGT', 'n'), [['n', 7]])
  assert.deepEqual(summary('ACGNNNGT', 'n'), [], 'a run of 3 is safe')
  assert.deepEqual(summary('ACGNGT', 'n'), [], 'a single N is routine')
  assert.deepEqual(summary('ACG--GT', 'remove'), [['gap', 2]])
  assert.deepEqual(summary('ACG---GT', 'remove'), [])
  assert.deepEqual(summary('ACG--GT', 'keep'), [])
  assert.deepEqual(summary('ACG--GT', 'n'), [], 'two gaps turned into N: too short to count')
  assert.deepEqual(summary('ACGNNNNNNN--GT', 'remove'), [['gap', 2], ['n', 7]], 'a mixed run reports both')
  assert.deepEqual(summary('ACGNNNN--GT', 'remove'), [['gap', 2], ['n', 4]])
})

// ── genetic codes, translation, ORFs ────────────────────────────────────────

test('NCBI genetic codes: shape and spot checks', () => {
  assert.equal(s.CODE_TABLES.length, 27) // NCBI numbers its tables 1 to 33 and leaves 7, 8 and 17 to 20 unused
  assert.equal(new Set(s.CODE_TABLES.map((t) => t.id)).size, 27)
  for (const t of s.CODE_TABLES) {
    assert.equal(Object.keys(t.codons).length, 64, `table ${t.id}`)
    assert.ok(t.starts.length > 0, `table ${t.id} has a start codon`)
  }
  const c = (id, codon) => s.CODE_TABLES.find((t) => t.id === id).codons[codon]
  assert.deepEqual(['AGA', 'AGG', 'ATA', 'TGA'].map((x) => c('2', x)), ['*', '*', 'M', 'W'])
  assert.equal(c('5', 'AGA'), 'S')
  assert.equal(c('25', 'TGA'), 'G')
  assert.equal(c('6', 'TAA'), 'Q')
  assert.deepEqual(s.CODE_TABLES[0].codons, s.CODE_TABLES.find((t) => t.id === '11').codons)
})

test('translate: codes, ambiguity and gaps', () => {
  assert.equal(s.translate('ATGGCCATTGTAATGGGCCGCTGA'), 'MAIVMGR*')
  assert.equal(s.translate('ATAAGAAGGTGA', '1'), 'IRR*')
  assert.equal(s.translate('ATAAGAAGGTGA', '2'), 'M**W')
  assert.equal(s.translate('ATAAGAAGGTGA', '5'), 'MSSW')
  assert.equal(s.translate('AUGUUU'), 'MF')
  assert.equal(s.translate('ATGAA'), 'M')
  assert.deepEqual(['GGN', 'GAY', 'TAR', 'CTN', 'MGR'].map((x) => s.translate(x)), ['G', 'D', '*', 'L', 'R'])
  assert.deepEqual(['NNN', 'ATN', 'AT-', 'RAY'].map((x) => s.translate(x)), ['X', 'X', 'X', 'X'])
  assert.deepEqual([s.translate('AGR', '1'), s.translate('AGR', '2'), s.translate('ATH', '1'), s.translate('ATH', '2')], ['R', '*', 'I', 'X'])
  assert.equal(s.translate('ATG---GCT'), 'M-A')
})

test('findOrfs: both strands, no stop, stop to stop, table starts', () => {
  const orf = 'ATGAAAGCTGCTGCTGCTTGA'
  const dna = 'CCC' + orf + 'GGGG'
  assert.deepEqual(s.findOrfs(dna, '1', { minAa: 3 }).filter((o) => o.strand === '+').map((o) => [o.start, o.end, o.aa, o.protein, o.stop]), [[4, 24, 6, 'MKAAAA', true]])
  const rc = s.reverseComplement(dna)
  assert.deepEqual(s.findOrfs(rc, '1', { minAa: 3 }).filter((o) => o.strand === '-').map((o) => [o.start, o.end, o.protein]), [[dna.length - 24 + 1, dna.length - 4 + 1, 'MKAAAA']])
  assert.deepEqual(s.findOrfs('ATGAAAGCTGCTGCT', '1', { minAa: 3 }).filter((o) => o.strand === '+').map((o) => [o.aa, o.stop]), [[5, false]])
  assert.deepEqual(s.findOrfs('TAAGCTGCTGCTTAA', '1', { minAa: 3, start: 'any' }).filter((o) => o.frame === '+1').map((o) => o.protein), ['AAA'])
  assert.equal(s.findOrfs('CTGAAAGCTGCTTAA', '1', { minAa: 3, start: 'table' }).find((o) => o.frame === '+1').protein[0], 'M', 'a table start codon is translated as Met')
  assert.deepEqual(s.findOrfs('ATGGGNAAATGA', '1', { minAa: 3 }).filter((o) => o.frame === '+1').map((o) => o.protein), ['MGK'])
})

test('backTranslate', () => {
  const bt = s.backTranslate('MKLRS')
  assert.equal(bt.dna, 'ATGAARYTNMGNWSN')
  assert.deepEqual(bt.overinclusive, ['L', 'R', 'S'])
  assert.deepEqual(s.backTranslate('MB').unknown, ['B'])
})

test('custom genetic code: every built-in code survives a round trip', () => {
  for (const t of s.CODE_TABLES) {
    const back = s.parseCustomCode(s.formatCode(t.id))
    assert.deepEqual(back.errors, [], `table ${t.id}`)
    assert.deepEqual(Object.entries(back.table.codons).sort(), Object.entries(t.codons).sort(), `table ${t.id}`)
    assert.equal(back.table.starts.join(' '), t.starts.join(' '), `table ${t.id} starts`)
  }
  const sec = s.parseCustomCode(s.formatCode('1').replace('*: TAA TAG TGA', '*: TAA TAG\nU: TGA'))
  assert.equal(s.translate('ATGTGAAAA', sec.table), 'MUK')
  assert.equal(s.parseCustomCode('A: GCT GCC').errors[0].startsWith('62 codons still need'), true)
  assert.deepEqual(s.parseCustomCode(s.formatCode('1') + '\nQ: GCT').errors, ['GCT is given two meanings: A and Q.'])
  assert.equal(s.parseCustomCode('Ala: GCT').errors[0], 'Line 1: "Ala" is not a one-letter amino acid, * or stop.')
})

// ── strands and composition ─────────────────────────────────────────────────

test('strands, GC and windows', () => {
  assert.equal(s.complement('ATGCRYKMBDHVN'), 'TACGYRMKVHDBN')
  assert.equal(s.reverseComplement('AAGC'), 'GCTT')
  assert.equal(s.reverseComplement('AUGC', true), 'GCAU')
  assert.equal(s.gcContent('GGCCAATT'), 0.5)
  assert.equal(s.gcContent('GGNN'), 1)
  assert.equal(s.gcContent('GSWA'), 0.5, 'S counts as GC, W as AT')
  assert.equal(s.wrap('ABCDEFG', 3), 'ABC\nDEF\nG')
  const w = s.gcWindows('GGGGAAAA', 4)
  assert.deepEqual(w.map((p) => p.y), [100, 75, 50, 25, 0])
  assert.equal(s.gcWindows('GGNNNNNN', 6)[0].y, null, 'fewer than half countable is a gap')
})

// ── protein ─────────────────────────────────────────────────────────────────

const UBQ = 'MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG'
test('proteinProps: ubiquitin', () => {
  const p = s.proteinProps(UBQ)
  near(p.mass, 8564.84, 0.5, 'mass')
  // Ubiquitin (76 aa, N-terminal Met, C-terminal Gly). pK values: Bjellqvist et al. 1994, Electrophoresis 15:529,
  // Table 1 (doi:10.1002/elps.1150150171). Cross-checked against Expasy ProtParam (6.56).
  near(p.pI, 6.56, 0.005, 'pI, Bjellqvist 1994 pK values')
  assert.equal(p.extReduced, 1490)
  near(p.gravy, -0.489, 0.01)
  near(s.netCharge(p.counts, p.pI, p.ends), 0, 1e-6)
})

test('pI uses the terminal pK values of Bjellqvist 1994', () => {
  const pI = (seq) => s.proteinProps(seq).pI
  near(pI('GAAAG'), 5.525, 0.005, 'unlisted N-terminus: (3.55 + 7.5) / 2')
  near(pI('GAAAD'), 4.05, 0.005, 'last Asp side chain: (3.55 + 4.55) / 2')
  near(pI('GAAAE'), 4.15, 0.005, 'last Glu side chain: (3.55 + 4.75) / 2')
  near(pI('GAAAD*'), 4.05, 0.005, 'a stop is not the last residue')
  near(pI('MAGKLVHSE'), 6.51, 0.005, 'Met first and Glu last')
  const p = s.proteinProps('MAGKLVHSE')
  near(s.chargeCurve(p.counts, p.ends)[70].y, s.netCharge(p.counts, 7, p.ends), 1e-12, 'curve uses the same ends')
})

test('acetyl and amide ends', () => {
  const p = (acetyl, amide, seq = 'GAAAD') => s.proteinProps(seq, { acetyl, amide })
  const q = (x) => s.netCharge(x.counts, 7.4, x.ends)
  near(p(false, false).pI, 4.05, 0.005)
  near(p(false, true).pI, 5.775, 0.006, 'last Asp keeps 4.05 behind an amide')
  assert.equal(p(true, false).pI, null)
  assert.equal(p(true, true).pI, null)
  near(q(p(false, false)), -1.44, 0.005)
  near(q(p(true, false)), -2.0, 0.005)
  near(q(p(false, true)), -0.44, 0.005)
  near(q(p(true, true)), -1.0, 0.005)
  const plain = p(false, false).mass
  near(p(true, false).mass - plain, 42.037, 0.001)
  near(p(false, true).mass - plain, -0.985, 0.001)
  assert.equal(p(false, true, 'GAAAK').pI, null, 'no acidic group left')
  assert.equal(s.missingCharge(p(false, true, 'GAAAK').counts, p(false, true, 'GAAAK').ends), 'negative')
  const none = p(true, true, 'AAA')
  assert.equal(s.missingCharge(none.counts, none.ends), 'both')
  assert.equal(q(none), 0)
  assert.equal(none.pI, null)
  assert.ok(p(true, false, 'GAKAD').pI !== null, 'a Lys keeps a pI after acetylation')
})

test('end groups written in the sequence are not counted as residues', () => {
  const read = (text) => s.readTermini(s.parseRecords(s.markTermini(text))[0].seq)
  const cases = {
    'Ac-GAAAD-NH2': ['GAAAD', true, true],
    'Ac-GAAAD-NH₂': ['GAAAD', true, true],
    'AC-GAAAD-CONH2': ['GAAAD', true, true],
    'Ac-GAAAD': ['GAAAD', true, undefined],
    'GAAAD-amide': ['GAAAD', undefined, true],
    'H-GAAAD-OH': ['GAAAD', false, false],
    'H2N-GAAAD-COOH': ['GAAAD', false, false],
    'H-GAAAD-NH2': ['GAAAD', false, true],
    'Ac-Gly-Ala-NH2': ['Gly-Ala', true, true],
    '>x\nAc-GAA\nAD-NH2': ['GAAAD', true, true],
    'GAAAD': ['GAAAD', undefined, undefined],
    'AC-DEF': ['AC-DEF', undefined, undefined],
    'H-GAAAD': ['H-GAAAD', undefined, undefined],
    'H2N-MKW': ['MKW', false, undefined],
    '>x\nNH2-MK\nW': ['MKW', false, undefined],
  }
  for (const [text, [seq, acetyl, amide]] of Object.entries(cases)) assert.deepEqual(read(text), { seq, acetyl, amide }, text)
})

test('setTermini writes and removes end groups', () => {
  const on = { acetyl: true, amide: true }
  const cases = [
    ['GAAAD', on, 'Ac-GAAAD-NH2'],
    ['Ac-GAAAD-NH2', on, 'Ac-GAAAD-NH2'],
    ['Ac-GAAAD-NH2', { acetyl: false }, 'GAAAD-NH2'],
    ['H-GAAAD-NH2', { amide: false }, 'GAAAD'],
    ['AC-GAAAD-NH2', { amide: false }, 'Ac-GAAAD'],
    ['H2N-GAAAD-COOH', { acetyl: true }, 'Ac-GAAAD'],
    ['H2N-MKW', { acetyl: true }, 'Ac-MKW'],
    ['H2N-MKW', { amide: true }, 'MKW-NH2'],
    ['Met-Ser', on, 'Ac-Met-Ser-NH2'],
    ['>a\nGAA\nAD\n>b\nAc-MK\n', { amide: true }, '>a\nGAA\nAD-NH2\n>b\nAc-MK-NH2\n'],
    ['', on, ''],
    ['@r\nGAAAD\n+\nIIIII', on, '@r\nGAAAD\n+\nIIIII'],
  ]
  for (const [text, ends, want] of cases) assert.equal(s.setTermini(text, ends), want, JSON.stringify([text, ends]))
})

test('setTermini keeps a first residue that looks like an end group', () => {
  const cases = [
    ['H-W', { amide: true }, 'HW-NH2', 'HW'],
    ['AC-DEF', { amide: true }, 'ACDEF-NH2', 'ACDEF'],
    ['Ac-H-W-NH2', { acetyl: false }, 'HW-NH2', 'HW'],
    ['H-W', { acetyl: true, amide: true }, 'Ac-H-W-NH2', 'HW'],
  ]
  const read = (text) => s.readProtein(s.parseRecords(s.markTermini(text))[0].seq, false, {})
  for (const [text, ends, want, residues] of cases) {
    assert.equal(s.setTermini(text, ends), want)
    assert.equal(read(want).seq, residues, want)
  }
  const mass = (text) => { const p = read(text); return s.proteinProps(p.seq, p.used).mass }
  near(mass(s.setTermini('H-W', { amide: true })) - mass('H-W'), -0.985, 0.001)
  near(mass('H2N-MKW'), 463.595, 0.001)
})

test('A280 readings follow the protein, not its place', () => {
  const rows = (text, mods = {}) => s.parseRecords(s.markTermini(text)).map((r) => ({ name: r.name, ...s.readProtein(r.seq, false, mods) }))
  const plainFirst = rows('>p\nW\n>p\nAc-W'), plainLast = rows('>p\nAc-W\n>p\nW')
  const saved = s.writeReadings(plainFirst, ['1', ''])
  assert.deepEqual(s.readReadings(saved, plainFirst), ['1', ''])
  assert.deepEqual(s.readReadings(saved, plainLast), ['', '1'])
  assert.deepEqual(s.readReadings(saved, rows('>p\nYYY')), [''])
  const twins = rows('>a;=\nW\n>a;=\nW')
  assert.deepEqual(s.readReadings(s.writeReadings(twins, ['1;2', '0.5']), twins), ['1;2', '0.5'], 'kept as typed')
  assert.deepEqual(s.readReadings('0.4', plainFirst), ['0.4', ''], 'an older save')
  assert.deepEqual(s.readReadings('p%7C1%7C87%7C0=1', plainFirst), ['', ''])
  assert.deepEqual(s.readReadings('{broken', plainFirst), ['', ''])
  assert.equal(s.writeReadings(plainFirst, ['', '']), '')
})

test('writtenTermini sums the records up', () => {
  assert.deepEqual(s.writtenTermini('GAAAD'), { acetyl: undefined, amide: undefined })
  assert.deepEqual(s.writtenTermini('Ac-GAAAD-NH2'), { acetyl: true, amide: true })
  assert.deepEqual(s.writtenTermini('>a\nAc-MK\n>b\nMK'), { acetyl: null, amide: undefined })
  assert.deepEqual(s.writtenTermini('H-MK-OH'), { acetyl: false, amide: false })
})

test('pI is null when the charge does not cross zero from pH 0 to 14', () => {
  const p = s.proteinProps('R'.repeat(110))
  assert.ok(s.netCharge(p.counts, 14, p.ends) > 0)
  assert.equal(p.pI, null)
  assert.equal(s.missingCharge(p.counts, p.ends), null)
  assert.ok(s.proteinProps('R'.repeat(50)).pI < 14)
})

test('no DNA warning for a short peptide', () => {
  assert.equal(s.looksNucleic('GAAAD'), false)
  assert.equal(s.looksNucleic('GAAAG'), false)
  assert.equal(s.looksNucleic('ATGGCCAAGT'), true)
  assert.equal(s.looksNucleic('MSELAMKLVV'), false)
})

test('hydropathy and charge curves', () => {
  assert.equal(s.hydropathySeries('AAAA', 9).length, 0)
  const h = s.hydropathySeries('IIIIIAAAAA', 5)
  assert.equal(h.length, 6)
  near(h[0].y, 4.5, 1e-9)
  const curve = s.chargeCurve(s.proteinProps(UBQ).counts)
  assert.equal(curve.length, 141)
  assert.ok(curve[0].y > 0 && curve[140].y < 0)
})

test('three-letter codes', () => {
  assert.equal(s.toThreeLetter('MSE'), 'Met-Ser-Glu')
  assert.deepEqual(s.fromThreeLetter('Met-Ser Glu'), { seq: 'MSE', bad: [] })
  assert.deepEqual(s.fromThreeLetter('MetXyzGlu'), { seq: 'ME', bad: ['Xyz'] })
  assert.equal(s.fromThreeLetter('MetSe').error, '5 letters is not a whole number of three-letter codes.')
  assert.deepEqual(s.fromThreeLetter('Met-Ser-Glu-*'), { seq: 'MSE*', bad: [] })
  for (const text of ['Met-Ala-Lys-Thr', 'MetAlaLys', 'Met-Ala-*']) assert.equal(s.looksThreeLetter(text), true, text)
  for (const text of ['METALALYS', 'MKT', 'Met', 'Foo-Bar', 'mkt-aal', '']) assert.equal(s.looksThreeLetter(text), false, text)
})

// ── oligos ──────────────────────────────────────────────────────────────────

const OLIGO28 = 'CGTTCCAAAGATGTGGGCATGAGCTTAC'
const OLIGO24 = 'AGCGGATAACAATTTCACACAGGA'
const tm = (seq, o = {}) => s.tmNearestNeighbour(seq, { naMm: 50, oligoNm: 250, ...o })

test('Tm: at 1 M sodium the correction vanishes and plain SantaLucia 1998 remains', () => {
  near(tm(OLIGO28, { naMm: 1000, oligoNm: 25, target: 'oligo' }), 75.86, 0.02)
  assert.equal(tm('ACGTN'), null)
  assert.equal(s.tmBasic('ATGCATGCAT'), 28)
})

test('Tm: Mg2+ and dNTPs (free Mg2+ in consistent units)', () => {
  near(s.freeMagnesium(1.5, 0), 1.5, 1e-9)
  near(s.freeMagnesium(1.5, 0.8), 0.735, 0.001)
  near(s.freeMagnesium(2, 1.6), 0.5, 0.005)
  near(s.freeMagnesium(2, 2), 0.242, 0.002, 'dNTPs equal to Mg: a quarter of a millimolar stays free')
  near(s.freeMagnesium(1.5, 1.5), 0.208, 0.002)
  // the number the old unit mix-up produced: about 0 at dNTP = Mg, so Tm fell back to sodium only
  const noMg = tm(OLIGO24)
  assert.ok(tm(OLIGO24, { mgMm: 2, dntpMm: 2 }) > noMg + 2, 'Mg 2 / dNTP 2 still raises Tm')
  near(tm(OLIGO24, { mgMm: 2, dntpMm: 2 }), tm(OLIGO24, { mgMm: s.freeMagnesium(2, 2) }), 1e-9)
  assert.notEqual(tm(OLIGO24, { mgMm: 3, dntpMm: 3 }).toFixed(2), tm(OLIGO24, { mgMm: 1.5, dntpMm: 1.5 }).toFixed(2))
  // more dNTP binds more Mg, so Tm never rises with dNTP
  let prev = Infinity
  for (let d = 0; d <= 4; d += 0.01) { const t = tm(OLIGO24, { mgMm: 2, dntpMm: d }); assert.ok(t <= prev + 1e-9, `dNTP ${d}`); prev = t }
})

test('Tm: a long template or a complementary oligo', () => {
  assert.ok(tm(OLIGO24, { target: 'template' }) > tm(OLIGO24, { target: 'oligo' }))
  assert.equal(s.oligoMass('ACGT').toFixed(3), '1173.831')
})

test('hairpins, dimers and runs ignore ambiguity codes', () => {
  assert.equal(s.longestRun('AACCCCGT'), 4)
  assert.equal(s.longestRun('ACGTNNNNNNACGT'), 1)
  assert.equal(s.longestRun('AANAAC'), 2)
  assert.equal(s.longestComplementary('GGATCC', 'GGATCC'), 6)
  assert.equal(s.longestComplementary('AAAA', 'AAAA'), 0)
  assert.equal(s.longestComplementary('NNNNNN', 'NNNNNN'), 0)
  assert.equal(s.longestHairpin('GGGGAAAACCCC'), 4)
  assert.equal(s.longestHairpin('NNNNNNNNNNNN'), 0)
})

test('Sequence maths stays fast on a 1 Mb sequence', () => {
  const big = rnd(1_000_000)
  const t0 = performance.now()
  s.sixFrames(big)
  s.findOrfs(big, '1', { minAa: 50 })
  assert.ok(performance.now() - t0 < 5000, 'six frames and ORFs on 1 Mb in under 5 s')
})

// ── chart helpers ───────────────────────────────────────────────────────────
