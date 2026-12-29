import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seqSvg } from './seqchart.js'

test('on a narrow chart the key and the label stand on two lines', () => {
  const heights = (width) => {
    const { svg } = seqSvg({
      points: [{ x: 1, y: 20, low: 10 }, { x: 900, y: 30, low: 12 }], yMax: 40, yStep: 10, yLabel: 'Phred Q', xLabel: 'Position (bases)', label: 'Quality',
      key: 'Blue: mean Q · grey: lowest Q', ref: { y: 10, label: 'Dashed line: masked below Q10' }, width, em: 14,
    })
    return ['Blue', 'Dashed'].map((word) => Number(svg.match(new RegExp(`y="([\\d.]+)"[^>]*>${word}`))[1]))
  }
  for (const width of [320, 360]) {
    const [key, label] = heights(width)
    assert.ok(key > 0 && label - key >= 14, `${width}`)
  }
  const [key, label] = heights(640)
  assert.equal(key, label)
})
