import { exampleData } from './ddcqexample.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCq, summarise, relative, standardCurve, groupOf, groups, guessControl, byGroup, formText, formEntries, addTechnical, addBiological, addSample, addTarget, renameEntry, fillCqs, newForm, splitNames, addStandards, addNtc, pasteCells, splitCqs, readQuantity, withIds, progress, isBlank, columnCqs, packForm, unpackForm, withWaiting, isWaiting, moveIds } from './ddcq.js'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('columns follow the header, and empty wells are kept as such', () => {
  const { rows, skipped } = parseCq('Well\tTarget Name\tSample Name\tCT\nA1\tIL6\tWT 1\t24,5\nA2\tIL6\tWT 1\tUndetermined\nA3\tIL6\tWT 1\toops')
  assert.deepEqual(rows, [{ sample: 'WT 1', target: 'IL6', cq: 24.5 }, { sample: 'WT 1', target: 'IL6', cq: null }])
  assert.equal(skipped.length, 1)
})

test('rows without a header: sample, target, Cq', () => {
  assert.deepEqual(parseCq('WT1,GAPDH,18.2').rows, [{ sample: 'WT1', target: 'GAPDH', cq: 18.2 }])
})

test('2^-ddCq at full efficiency', () => {
  const data = summarise(parseCq('WT1 REF 20\nWT1 GENE 25\nKO1 REF 20\nKO1 GENE 23').rows)
  const ko = relative(data, ['REF'], ['WT1']).find((r) => r.sample === 'KO1')
  near(ko.ddcq, -2)
  near(ko.fold, 4)
})

test('a slope of -3.3219 is 100 % efficiency', () => {
  const fit = standardCurve([1, 10, 100].map((q) => ({ q, cq: 30 - Math.log2(10) * Math.log10(q) })))
  near(fit.efficiency, 1)
  near(fit.r2, 1)
})

test('measured efficiency changes the fold (Pfaffl)', () => {
  const std = [1, 10, 100].map((q) => `STD ${q} GENE ${30 - Math.log10(q) / Math.log10(1.9)}`).join('\n')
  const data = summarise(parseCq(`${std}\nWT1 REF 20\nWT1 GENE 25\nKO1 REF 20\nKO1 GENE 23`).rows)
  near(relative(data, ['REF'], ['WT1']).find((r) => r.sample === 'KO1').fold, 1.9 ** 2, 1e-4)
})

test('no result without the reference gene or a control', () => {
  const data = summarise(parseCq('WT1 REF 20\nWT1 GENE 25\nKO1 GENE 23').rows)
  assert.equal(relative(data, ['REF'], ['WT1']).find((r) => r.sample === 'KO1').fold, null)
  assert.equal(relative(data, [], ['WT1'])[0].fold, null)
})

test('groups drop the replicate number', () => {
  assert.equal(groupOf('KO_2'), 'KO')
  assert.equal(groupOf('WT 10'), 'WT')
})

test('comma separated with spaces in names, and decimal commas without a comma delimiter', () => {
  assert.deepEqual(parseCq('Sample Name,Target Name,CT\nWT 1,IL6,24.5').rows, [{ sample: 'WT 1', target: 'IL6', cq: 24.5 }])
  assert.deepEqual(parseCq('WT1, GAPDH, 18.2').rows, [{ sample: 'WT1', target: 'GAPDH', cq: 18.2 }])
  assert.deepEqual(parseCq('WT1 GAPDH 18,2').rows, [{ sample: 'WT1', target: 'GAPDH', cq: 18.2 }])
})

test('samples that differ only by number are not pooled into one group', () => {
  assert.deepEqual(groups(['Day 0', 'Day 7']), { 'Day 0': 'Day 0', 'Day 7': 'Day 7' })
  assert.deepEqual(groups(['WT1', 'KO1']), { WT1: 'WT', KO1: 'KO' })
})

test('form entries and pasted text say the same', () => {
  const entries = [{ sample: 'WT 1', target: 'IL6', cq: '24,5 24.7 -' }, { sample: '', target: 'IL6', cq: '20' }]
  const { rows, skipped } = parseCq(formText(entries))
  assert.deepEqual(rows.map((r) => r.cq), [24.5, 24.7, null])
  assert.equal(skipped.length, 1)
  assert.deepEqual(formEntries(rows), [{ sample: 'WT 1', target: 'IL6', cq: '24.5 24.7 -' }])
})

const T = (...lines) => lines.map((l) => l.join('\t')).join('\n')

test('an export with a preamble, tasks, quantities, omitted wells and a footer', () => {
  const { rows, skipped, omitted } = parseCq(T(
    ['* Block Type = 96-Well Block'], ['* Experiment Name = run, 3'], [''],
    ['Well', 'Omit', 'Sample Name', 'Target Name', 'Task', 'C\u0442', 'Ct Mean', 'Quantity'],
    ['1', 'false', 'WT 1', 'IL6', 'UNKNOWN', '24.51', '24.5', '812.5'],
    ['2', 'true', 'WT 1', 'IL6', 'UNKNOWN', '31.0', '24.5', ''],
    ['3', 'false', '', 'IL6', 'STANDARD', '21.6', '21.6', '100,000'],
    ['4', 'false', 'Std-1', 'IL6', 'STANDARD', '25.0', '25.0', '1.00E+04'],
    ['5', 'false', '', 'IL6', 'NTC', 'Undetermined', '', ''],
    ['6', 'false', '', '', '', '', '', ''],
    [''], ['Analysis Type', 'Singleplex'], ['Endogenous Control', 'GAPDH']))
  assert.deepEqual(rows, [
    { sample: 'WT 1', target: 'IL6', cq: 24.51 }, { sample: 'STD 100000', target: 'IL6', cq: 21.6 },
    { sample: 'STD 10000', target: 'IL6', cq: 25 }, { sample: 'NTC', target: 'IL6', cq: null }])
  assert.deepEqual(skipped, [])
  assert.equal(omitted, 1)
})

test('an empty first column does not shift the others', () => {
  assert.deepEqual(parseCq(T(['Flag', 'Sample', 'Target', 'Cq'], ['', 'WT1', 'IL6', '24.5'])).rows, [{ sample: 'WT1', target: 'IL6', cq: 24.5 }])
})

test('comma separated file with a preamble, quotes and a content column', () => {
  const { rows } = parseCq('File Name,run.pcrd\nWell,Fluor,Target,Content,Sample,Cq,Starting Quantity (SQ)\nA01,SYBR,IL6,Unkn-01,"KO, 1",24.5,NaN\nA02,SYBR,IL6,Std-1,,20.1,1000\nA03,SYBR,IL6,NRT,KO,35.2,NaN')
  assert.deepEqual(rows, [{ sample: 'KO, 1', target: 'IL6', cq: 24.5 }, { sample: 'STD 1000', target: 'IL6', cq: 20.1 }, { sample: 'NRT', target: 'IL6', cq: 35.2 }])
  assert.equal(summarise(rows).ntc.length, 1)
})

test('a standard with no quantity is not read by its index', () => {
  const { rows } = parseCq(T(['Sample', 'Target', 'Task', 'Cq', 'Quantity'], ['Std-1', 'IL6', 'STANDARD', '20', ''], ['Std-2', 'IL6', 'STANDARD', '23', ''], ['Std-3', 'IL6', 'STANDARD', '26', '']))
  const data = summarise(rows)
  assert.deepEqual([data.samples, data.unfit], [[], ['IL6']])
})

test('quantities in either notation', () => {
  assert.deepEqual(['1E+05', '100,000', '1,234.5', '0,1', '1.000,5'].map((q) => readQuantity(q)), [1e5, 1e5, 1234.5, 0.1, 1000.5])
  assert.equal(readQuantity('1,000', true), 1)
  const { rows } = parseCq('Sample;Target;Task;Cq;Quantity\n;IL6;Standard;21,6;1,000')
  assert.equal(rows[0].sample, 'STD 1')
})

test('a header without a gene column is named, not guessed around', () => {
  const read = parseCq(T(['Name', 'Pos', 'Cp'], ['WT1', 'A1', '24.5']))
  assert.deepEqual([read.rows, read.missing], [[], ['target']])
})

test('lines without a header: well positions are not part of the name', () => {
  assert.deepEqual(parseCq(T(['A1', 'WT1', 'IL6', '24.5'])).rows, [{ sample: 'WT1', target: 'IL6', cq: 24.5 }])
})

test('lines typed with spaces under a tabbed header are read, broken ones reported', () => {
  const { rows, skipped } = parseCq('Sample\tTarget\tCq\nWT 1 IL6 24.5\nWT1 IL6')
  assert.deepEqual(rows, [{ sample: 'WT 1', target: 'IL6', cq: 24.5 }])
  assert.deepEqual(skipped, ['WT1 IL6'])
})

test('several values in one form field', () => {
  assert.deepEqual(splitCqs('18.1, 18.2 18,3;-'), ['18.1', '18.2', '18,3', '-'])
  assert.deepEqual(splitCqs('18.1,18.2'), ['18.1', '18.2'])
})

const uniqueSamples = (entries) => [...new Set(entries.map((e) => e.sample))]
const rows = (entries) => entries.map((e) => [e.sample, e.target, e.cq].join('|'))
const well = (sample, target, cq = '') => ({ sample, target, cq })

test('form: technical and biological replicates are added already named', () => {
  const one = [well('WT', 'GAPDH', '18'), well('WT', 'IL6', '27')]
  assert.deepEqual(rows(addTechnical(one, 0).entries), ['WT|GAPDH|18', 'WT|GAPDH|', 'WT|IL6|27'])
  const bio = addBiological(one, 1)
  assert.deepEqual(rows(bio.entries), ['WT_1|GAPDH|18', 'WT_1|IL6|27', 'WT_2|GAPDH|', 'WT_2|IL6|'])
  assert.deepEqual(bio.focus, [2, 'cq'])
  assert.deepEqual(rows(addBiological(bio.entries, 0).entries).slice(4), ['WT_3|GAPDH|', 'WT_3|IL6|'])
  assert.equal(addBiological([well('NTC', 'IL6')], 0).entries.length, 1)
})

test('form: a new sample or target copies the plate, and a name typed once fills its block', () => {
  const one = [well('WT_1', 'GAPDH', '18'), well('WT_1', 'GAPDH', '18.2')]
  const sample = addSample(one, 1)
  assert.deepEqual(rows(sample.entries).slice(2), ['|GAPDH|', '|GAPDH|'])
  assert.deepEqual(rows(renameEntry(sample.entries, 2, 'sample', 'KO_1')), ['WT_1|GAPDH|18', 'WT_1|GAPDH|18.2', 'KO_1|GAPDH|', 'KO_1|GAPDH|'])
  const target = addTarget([...one, well('KO_1', 'GAPDH', '19')])
  assert.deepEqual(rows(target.entries), ['WT_1|GAPDH|18', 'WT_1|GAPDH|18.2', 'WT_1||', 'WT_1||', 'KO_1|GAPDH|19', 'KO_1||'])
  assert.deepEqual(rows(renameEntry(target.entries, 2, 'target', 'IL6')).filter((r) => r.includes('IL6')), ['WT_1|IL6|', 'WT_1|IL6|', 'KO_1|IL6|'])
  assert.deepEqual(addSample([well('', '')], 0).entries, [well('', '')])
})

test('form: standards and NTC are added once for every target, in as many wells as a sample has', () => {
  const one = [well('WT', 'GAPDH', '18'), well('WT', 'GAPDH', '18.2'), well('WT', 'IL6', '27')]
  const std = addStandards(one)
  assert.equal(std.entries.length, 3 + 2 * 4 * 2)
  assert.deepEqual(rows(std.entries).slice(3, 6), ['STD 100|GAPDH|', 'STD 100|GAPDH|', 'STD 10|GAPDH|'])
  assert.equal(addStandards(std.entries).entries.length, std.entries.length)
  assert.deepEqual(rows(addNtc(one).entries).slice(3), ['NTC|GAPDH|', 'NTC|GAPDH|', 'NTC|IL6|', 'NTC|IL6|'])
})

test('form: a pasted column of Cq values fills down, one well per row', () => {
  const two = [well('WT', 'GAPDH'), well('WT', 'IL6')]
  assert.deepEqual(rows(fillCqs(two, 0, ['18', '27', '27.2'])), ['WT|GAPDH|18', 'WT|IL6|27', 'WT|IL6|27.2'])
})

test('form: a planned run is written out without its values', () => {
  const form = newForm({ samples: splitNames('WT, Day 7,\nWT'), targets: ['GAPDH', 'IL6'], biological: 2, technical: 3 })
  assert.equal(form.length, 2 * 2 * 2 * 3)
  assert.deepEqual(rows(form).slice(0, 4), ['WT_1|GAPDH|', 'WT_1|GAPDH|', 'WT_1|GAPDH|', 'WT_1|IL6|'])
  assert.deepEqual(Object.values(groups(uniqueSamples(form))).filter((g, i, a) => a.indexOf(g) === i), ['WT', 'Day 7'])
})
test('spreadsheet cells pasted into the form fill down and right', () => {
  const blank = { sample: '', target: '', cq: '' }
  assert.deepEqual(pasteCells([blank], 0, 'sample', 'WT1\tREF\t18.1\t18.2\r\nWT2\tREF\t18.4\t\r\n'), [
    { sample: 'WT1', target: 'REF', cq: '18.1 18.2' }, { sample: 'WT2', target: 'REF', cq: '18.4' }])
  assert.equal(pasteCells([blank], 0, 'cq', '18.1\n18.2'), null)
  assert.equal(pasteCells([blank], 0, 'sample', 'WT1'), null)
})

test('ids tell equal wells apart and survive other edits', () => {
  const ids = (text) => withIds(parseCq(text).rows).map((r) => r.id)
  const a = ids('WT1 REF 20\nWT1 REF 20'), b = ids('KO1 REF 21\nWT1 REF 20\nWT1 REF 20')
  assert.notEqual(a[0], a[1])
  assert.deepEqual(a, b.slice(1))
})

test('named groups win, and the plainest control is guessed', () => {
  assert.deepEqual(groups(['WT1', 'KO1'], { KO1: 'WT' }), { WT1: 'WT', KO1: 'WT' })
  assert.equal(guessControl(['WT LPS', 'KO', 'WT']), 'WT')
  assert.equal(guessControl(['KO', 'WTAP']), null)
  assert.equal(guessControl(['WT LPS 4h', 'WT untreated', 'KO LPS 4h']), 'WT untreated')
  assert.equal(guessControl(['WT untreated', 'KO untreated', 'WT LPS']), null)
  assert.equal(guessControl(['WT LPS 4h', 'WT LPS 24h']), null)
  assert.equal(guessControl(['Drug', 'Vehicle']), 'Vehicle')
  assert.equal(guessControl(['WT', 'KO untreated']), null)
  assert.equal(guessControl(['Day 0', 'Day 7']), null)
})

test('group fold is the geometric mean, and samples without a value still count in the total', () => {
  const r = (sample, fold) => ({ sample, fold, log2: fold && Math.log2(fold) })
  const [ko, wt] = byGroup([r('KO1', 2), r('KO2', 8), r('KO3', null), r('WT1', null)], { KO1: 'KO', KO2: 'KO', KO3: 'KO', WT1: 'WT' })
  near(ko.fold, 4)
  assert.deepEqual([ko.points.length, ko.total, ko.min, ko.max], [2, 3, 2, 8])
  assert.deepEqual([wt.fold, wt.total], [null, 1])
})

test('the example reads whole and gives a fold for every sample', () => {
  const { rows, skipped } = parseCq(exampleData())
  const data = summarise(rows)
  assert.equal(skipped.length, 0)
  assert.equal(data.samples.length, 12)
  assert.equal(Object.keys(data.curves).length, 4)
  const results = relative(data, ['GAPDH', 'ACTB'], data.samples.slice(0, 3))
  const genes = data.targets.filter((t) => t !== 'GAPDH' && t !== 'ACTB')
  assert.equal(genes.length, 2)
  assert.deepEqual(results.map((r) => `${r.sample} ${r.target}`), genes.flatMap((t) => data.samples.map((x) => `${x} ${t}`)))
  assert.ok(results.every((r) => r.fold > 0))
})

test('progress counts named wells and finds the next empty one, going round', () => {
  const row = (sample, cq) => ({ sample, target: 'IL6', cq })
  const entries = [row('WT_1', ''), row('WT_2', '24'), row('WT_3', '-'), row('WT_4', ''), row('', '')]
  assert.deepEqual(progress(entries), { total: 4, done: 2, next: 0 })
  assert.equal(progress(entries, 0).next, 3)
  assert.equal(progress(entries, 3).next, 0)
  assert.equal(progress([row('WT_1', '20')]).next, -1)
})

test('names that only begin like a control are samples', () => {
  assert.deepEqual(['NRTI_1', 'nrt1.1_1', 'NTCP_1', 'NTC siRNA_1'].filter(isBlank), [])
  assert.deepEqual(['NTC', 'NTC1', 'NTC_1', 'NRT', 'no template'].filter((n) => !isBlank(n)), [])
})

test('a file is not guessed at: no Cq column, or a decimal comma in a comma file', () => {
  assert.deepEqual(parseCq('Sample,Target,Quantity\nWT,GAPDH,10').missing, ['cq'])
  assert.deepEqual(parseCq('Sample,Target,Quantity\nWT,GAPDH,10').rows, [])
  assert.equal(parseCq('Sample,Target,Cq\nWT,IL6,24,7').skipped.length, 1)
  assert.equal(parseCq('WT_1,GAPDH,18,1').skipped.length, 1)
  assert.equal(parseCq('Sample,Target,Cq,Comment\nWT,GAPDH,24,7').skipped.length, 1)
  assert.equal(parseCq('Sample,Target,Cq,Quantity\nWT,IL6,24,7,').skipped.length, 1)
  assert.equal(parseCq('Sample,Target,Cq\nWT,IL6,24\nSample,Target,Quantity\nKO,IL6,27').rows.length, 1)
})

test('names like "Sample 1" and "Target 1" are rows, not a header', () => {
  const read = parseCq('Sample\tTarget\tCq\nSample 1\tTarget 1\t25.3')
  assert.deepEqual(read.rows, [{ sample: 'Sample 1', target: 'Target 1', cq: 25.3 }])
  assert.equal(parseCq('Sample 1\tTarget 1\t25.3').rows.length, 1)
})

test('a file with decimal commas reads its German thousands', () => {
  const read = parseCq('Sample;Target;Task;Cq;Quantity\nA;IL6;Standard;20,1;10.000\nB;IL6;Standard;23,4;1.000')
  assert.deepEqual(read.rows.map((r) => r.sample), ['STD 10000', 'STD 1000'])
})

test('standard quantities: instrument numbering is not one, German thousands are', () => {
  assert.equal(parseCq('Sample,Target,Task,Cq\nStd-1,IL6,STANDARD,26').rows[0].sample, 'STD')
  assert.equal(parseCq('Sample,Target,Task,Cq\nStd 1,IL6,STANDARD,26').rows[0].sample, 'STD')
  assert.equal(readQuantity('10.000', true), 10000)
})

test('a pasted column keeps its empty cells; a saved form reads back', () => {
  assert.deepEqual(columnCqs('18\n\n20\n27\n'), ['18', '', '20', '27'])
  assert.deepEqual(columnCqs('18.1 18.2'), ['18.1', '18.2'])
  assert.deepEqual(columnCqs('18\n\n20 21\n27'), ['18', '', '20 21', '27'])
  assert.deepEqual(columnCqs('18\nNo Ct\n19\n\n\n'), ['18', '-', '19'])
  const form = [{ sample: 'WT_1', target: 'IL6', cq: '' }]
  assert.deepEqual(unpackForm(packForm(form)), form)
  assert.deepEqual(unpackForm(JSON.stringify(form)), form)
})

test('quantities in sample names follow the decimal comma of the file', () => {
  const file = (name) => ['Sample;Target;Cq', ...[[100000, '16,8'], [10000, '20,1'], [1000, '23,4'], [100, '26,7'], [10, '30,0']].map(([q, cq]) => `STD ${name(q)};IL6;${cq}`)].join('\n')
  const curve = (text) => summarise(parseCq(text).rows).curves.IL6
  near(curve(file((q) => q.toLocaleString('de-DE'))).efficiency, curve(file(String)).efficiency)
  const small = (...names) => curve(`Sample;Target;Cq\nSTD ${names[0]};IL6;20,1\nSTD ${names[1]};IL6;23,4\nSTD ${names[2]};IL6;26,7`)
  near(small('1,000', '0,100', '0,010').efficiency, small('1', '0,1', '0,01').efficiency)
  // the name reads the same after the way through the form
  for (const text of ['Sample;Target;Cq\nSTD 1,125;IL6;20,1', 'Sample;Target;Task;Cq;Quantity\nA;IL6;Standard;20,1;1,125']) {
    const [row] = parseCq(text).rows
    assert.deepEqual(parseCq(formText([{ ...row, cq: '20,1' }])).rows, [row])
    assert.deepEqual(parseCq(formText([{ ...row, cq: '20.1' }])).rows, [row])
    near(readQuantity(row.sample.slice(4)), 1.125)
  }
})

test('doses are not pooled as replicates', () => {
  const own = (names) => assert.deepEqual(Object.values(groups(['DMSO', ...names])).slice(1), names)
  own(['Drug 10', 'Drug 100'])
  own(['Drug 0', 'Drug 1', 'Drug 2'])
  own(['Drug 0.1', 'Drug 0.2'])
  own(['Day 7', 'Day 14'])
  assert.deepEqual(groups(['WT_1', 'WT_2', 'WT_4', 'KO1', 'KO3']), { WT_1: 'WT', WT_2: 'WT', WT_4: 'WT', KO1: 'KO', KO3: 'KO' })
})

test('form: a new replicate never takes the name of another sample', () => {
  const { entries, moved } = addBiological([well('KO', 'X', '22'), well('KO_1', 'X', '28')], 0)
  assert.deepEqual(rows(entries), ['KO_2|X|22', 'KO_1|X|28', 'KO_3|X|'])
  assert.deepEqual(moved, { from: 'KO', to: 'KO_2', next: 'KO_3' })
})

test('wells left out stay out when their sample gets a new name', () => {
  const form = [well('WT', 'X', '25'), well('KO', 'X', '24'), well('KO', 'X', '30')]
  const [, , last] = withIds(parseCq(formText(form)).rows)
  const { entries } = addBiological(form, 2)
  const out = moveIds([last.id], form, entries)
  assert.deepEqual(summarise(withIds(parseCq(formText(entries)).rows), out).wells['KO_1\nX'].cqs, [24])
  assert.deepEqual(moveIds([last.id], form, form.slice(1)), [last.id])
})

test('leaving out every well keeps the sample and the target, without a value', () => {
  const rows = withIds(parseCq('WT REF 20\nWT X 25\nKO_1 REF 20\nKO_1 X 24\nKO_2 REF 20\nKO_2 X 23').rows)
  const data = summarise(rows, [rows[5].id])
  const [wt, ko] = byGroup(relative(data, ['REF'], ['WT']), groups(data.samples))
  assert.deepEqual([wt.total, ko.points.length, ko.total, ko.fold], [1, 1, 2, 2])
  const none = summarise(rows, rows.filter((r) => r.target === 'REF').map((r) => r.id))
  assert.deepEqual(none.targets, ['REF', 'X'])
  assert.ok(relative(none, ['REF'], ['WT']).every((r) => r.fold === null))
})

test('spreadsheet rows pasted into the Cq column go to one well each', () => {
  const wells = [well('WT', 'X'), well('KO', 'X')]
  assert.deepEqual(rows(fillCqs(wells, 0, columnCqs('18\t19\r\n25\t26\r\n'))), ['WT|X|18 19', 'KO|X|25 26'])
})

test('a positive control is not taken as the control group', () => {
  assert.equal(guessControl(['Drug A', 'Positive control']), null)
  assert.equal(guessControl(['Drug A', 'pos. ctrl']), null)
  assert.equal(guessControl(['Positive control', 'Negative control']), 'Negative control')
})

test('unread lines stay in the form and in a link', () => {
  const read = parseCq('Sample\tTarget\tCq\nWT\tX\t25\nKO\tY\tabc\nWT X\nKO\tX\t24')
  assert.deepEqual(read.skipped, ['KO\tY\tabc', 'WT X'])
  const again = parseCq(formText(formEntries(read.all)))
  assert.deepEqual([again.rows, again.skipped.length], [read.rows, 2])
  assert.deepEqual(parseCq(formText(formEntries(again.all))), again)
})

test('wells that wait for their Cq outlast an edit of the text', () => {
  const form = [well('WT_1', 'X', '25'), well('WT_2', 'X'), well('KO_1', 'X', '24'), well('WT_1', 'Y')]
  const edited = [well('WT_1', 'X', '25.5'), well('KO_1', 'X', '24')]
  assert.deepEqual(rows(withWaiting(edited, form.filter(isWaiting))), ['WT_1|X|25.5', 'WT_1|Y|', 'KO_1|X|24', 'WT_2|X|'])
})

test('lines cut at spaces are read only when the columns are certain', () => {
  const named = parseCq('Sample Name Target Name Cq\nWT 1 IL 6 24.5\nWT 1 IL6 24.5\nWT IL6 24.6')
  assert.deepEqual(named.rows, [{ sample: 'WT 1', target: 'IL6', cq: 24.5 }, { sample: 'WT', target: 'IL6', cq: 24.6 }])
  assert.equal(named.skipped.length, 1)
  const omit = parseCq('Sample Target Cq Omit\nWT one X 23 1\nWT X 23 1\nKO X 24 0')
  assert.deepEqual([omit.rows, omit.skipped.length, omit.omitted], [[{ sample: 'KO', target: 'X', cq: 24 }], 1, 1])
})

test('many samples with a target each take no time', () => {
  const rows = Array.from({ length: 1536 }, (_, i) => ({ sample: `S${i}x`, target: `T${i}`, cq: 20, id: String(i) }))
  const start = performance.now()
  assert.equal(relative(summarise(rows), ['T0'], ['S0x']).length, 1535)
  assert.ok(performance.now() - start < 1000)
})

test('a value that was not read stays unread in the form text', () => {
  const read = parseCq('Sample\tTarget\tCq\nKO\tX\t24\nKO\tX\t27.0,')
  const again = parseCq(formText(read.all.map((e) => ({ ...e, cq: String(e.cq) }))))
  assert.deepEqual([again.rows.length, again.skipped.length], [1, 1])
})

test('doses with decimals stay apart', () => {
  assert.deepEqual(Object.values(groups(['WT', 'Drug 1.5', 'Drug 1.6'])), ['WT', 'Drug 1.5', 'Drug 1.6'])
})

test('removing one of two equal readings keeps the other one left out', () => {
  const before = ['24', '24', '26'].map((cq) => ({ sample: 'KO', target: 'X', cq }))
  const second = withIds(parseCq(formText(before)).rows)[1].id
  const after = before.slice(1)
  const out = moveIds([second], before, after)
  assert.deepEqual(withIds(parseCq(formText(after)).rows).filter((r) => !out.includes(r.id)).map((r) => r.cq), [26])
})
