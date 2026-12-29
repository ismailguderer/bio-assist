import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleFor } from './examples.js'

const initial = { c1: '', v1: '', c2: '', v2: '', c1Unit: 'mM', v1Unit: 'µL', c2Unit: 'µM', v2Unit: 'mL' }

test('an empty tool offers its example until its units are changed', () => {
  assert.equal(exampleFor('dilution', initial, initial).c1, '1000')
  assert.equal(exampleFor('dilution', { ...initial, c1Unit: 'M' }, initial), null)
})

test('no example once a field it would fill has been typed in', () => {
  assert.equal(exampleFor('dilution', { ...initial, c2: '5' }, initial), null)
})

test('the example follows the mode of the tool', () => {
  assert.match(exampleFor('translate', { text: '', mode: 'translate' }, { text: '' }).text, /ATGAGTAAAGG/)
  assert.match(exampleFor('translate', { text: '', mode: 'back' }, { text: '' }).text, /MSKGEEL/)
  assert.equal(exampleFor('units', { mode: 'od', od: '' }, { od: '' }).od, '0.6')
})

test('the example fits the chosen notation and leaves nothing over-filled', () => {
  assert.match(exampleFor('protein', { text: '', notation: 'three' }, { text: '' }).text, /^>Example\nMet-Ser-Lys-/)
  assert.match(exampleFor('protein', { text: '', notation: 'one' }, { text: '' }).text, /MSKGEEL/)
  const units = { mw: '', mass: '', massUnit: 'µg/mL', molar: '' }
  assert.equal(exampleFor('units', { ...units, mode: 'conc' }, units).mass, '100')
  assert.equal(exampleFor('units', { ...units, mode: 'conc', molar: '1' }, units), null)
  const nucleic = { molecule: 'dsDNA', length: '', mass: '', massUnit: 'ng', moles: '', copies: '' }
  assert.equal(exampleFor('nucleic', { ...nucleic, copies: '5' }, nucleic), null)
})

test('a tool that starts filled in has no example', () => {
  assert.equal(exampleFor('agarose', {}, {}), null)
})
