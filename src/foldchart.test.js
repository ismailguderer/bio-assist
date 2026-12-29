import { test } from 'node:test'
import assert from 'node:assert/strict'
import { figureLegend, barAxis, foldSvg, fileSvg, fileName, escapeXml, COLORS } from './foldchart.js'

const group = (name, folds, total = folds.length) => {
  const points = folds.map((fold, i) => ({ sample: `${name}${i + 1}`, fold, log2: Math.log2(fold) }))
  const log2 = folds.length ? points.reduce((s, p) => s + p.log2, 0) / folds.length : null
  return { name, total, points, log2, fold: log2 === null ? null : 2 ** log2 }
}
const chart = (groups, target = 'IL6') => ({ target, groups, controls: ['WT'], refs: ['GAPDH'] })

test('the file stands alone', () => {
  const svg = fileSvg(chart([group('WT', [0.9, 1.1]), group('KO', [4, 5])]))
  assert.doesNotMatch(svg, /var\(|class=|<style/)
  for (const part of ['font-style="italic">IL6<', '(fold change)', COLORS.accent, COLORS.background]) assert.ok(svg.includes(part), part)
  assert.doesNotMatch(svg, /relative to|geometric mean|n = /i)   // no title or caption
  assert.equal(svg.match(/<circle/g).length, 4)   // one per sample
})

test('names cannot break out of the markup', () => {
  const svg = fileSvg(chart([group('WT', [1]), group('<img src=x onerror=1>&"', [2])], 'a<b>&\u0001'))
  assert.doesNotMatch(svg, /<img|<b>|&(?!#\d+;)|\u0001/)
  assert.equal(escapeXml('<&"\'>'), '&#60;&#38;&#34;&#39;&#62;')
})

test('a group without a value keeps its place, and missing samples are counted', () => {
  const groups = [group('WT', [1, 1]), group('KO', [3], 2), group('DKO', [], 2)]
  assert.ok(fileSvg(chart(groups)).includes('n.d.'))
  const text = figureLegend(chart(groups))
  for (const part of ['1 of 2 (KO)', '0 of 2 (DKO)', 'n.d.']) assert.ok(text.includes(part), part)
})

test('nothing is drawn outside the picture', () => {
  const long = Array.from({ length: 14 }, (_, i) => group(`a long treatment name ${i}`, Array(8).fill(i + 1)))
  for (const groups of [[group('WT', [1])], long]) {
    const svg = foldSvg({ ...chart(groups), width: 1600, em: 40 })
    for (const [, x] of svg.matchAll(/ (?:x|x1|x2|cx)="([^"]+)"/g)) assert.ok(x >= 0 && x <= 1600, x)
    assert.doesNotMatch(svg, /NaN|Infinity/)
  }
})

test('file names', () => {
  assert.equal(fileName('IL-6 / a', 'png'), 'IL-6-a-fold-change.png')
  assert.equal(fileName('../β', 'svg'), 'β-fold-change.svg')
  assert.equal(fileName('??', 'svg'), 'gene-fold-change.svg')
})

test('the legend says what the panel shows, outside the panel', () => {
  const groups = [group('WT', [0.9, 1.1]), group('KO', [4, 5])]
  const text = figureLegend(chart(groups))
  for (const part of ['IL6 expression', 'normalised to GAPDH', 'over WT', 'n = 2 per group', 'geometric mean']) assert.ok(text.includes(part), part)
  const single = figureLegend({ ...chart([group('WT1', [1]), group('KO1', [4])]), single: true, out: 2 })
  assert.doesNotMatch(single, /geometric mean|n = /)
  assert.ok(single.includes('2 wells were excluded'))
})
test('by sample: a bar per sample with its wells, under the name of the group', () => {
  const groups = ['WT_1', 'WT_2', 'KO_1'].map((name) => {
    const g = { ...group(name, [2]), name, group: name.split('_')[0] }
    g.points[0].wells = [g.points[0].log2 - 0.1, g.points[0].log2 + 0.1]
    return g
  })
  const svg = fileSvg({ ...chart(groups), single: true })
  assert.equal(svg.match(/<circle/g).length, 6)
  assert.equal(svg.match(/fill-opacity/g).length, 3)
  for (const part of ['>WT<', '>KO<', '>1<', '>2<']) assert.ok(svg.includes(part), part)
})
test('bars: linear axis from 0 to a tick above the data', () => {
  assert.deepEqual(barAxis([0, Math.log2(68.4), Math.log2(83.7)]), { hi: 100, ticks: [0, 20, 40, 60, 80, 100] })
  assert.deepEqual(barAxis([0]).ticks, [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2])
  const svg = fileSvg(chart([group('WT', [1]), group('KO', [4, 5])]))
  for (const fill of [COLORS.bar, COLORS.barControl]) assert.ok(svg.includes(`fill="${fill}" fill-opacity="1"`), fill)
  assert.ok(!svg.includes('log scale'))
})

test('SEM bars are named in the legend and are shorter than SD bars', () => {
  const chart = { target: 'IL6', controls: ['WT'], refs: ['REF'], groups: [{ name: 'WT', total: 4, log2: 1, sd: 1, fold: 2, points: [0, 1, 1, 2].map((log2, i) => ({ sample: `WT${i}`, log2, fold: 2 ** log2 })) }] }
  assert.match(figureLegend({ ...chart, bars: 'sem' }), /error bars: SEM calculated/)
  const svg = (bars) => foldSvg({ ...chart, bars, width: 600, em: 14 })
  assert.notEqual(svg('sem'), svg('sd'))
})
