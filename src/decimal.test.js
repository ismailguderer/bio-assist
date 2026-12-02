import test from 'node:test'
import assert from 'node:assert/strict'
import { toCanonical, toDisplay, inputNote, dec, group, browserDecimal, getDecimal } from './decimal.js'

test('the default is the decimal point', () => {
  assert.equal(getDecimal(), 'point')
})

test('typed text is stored in point form in both modes', () => {
  const cases = [
    // typed, point mode, comma mode
    ['0.5', '0.5', '0.5'],
    ['0,5', '0.5', '0.5'],
    ['0,500', '0.500', '0.500'],
    ['1,500', '1500', '1.500'],
    ['1.500', '1.500', '1500'],
    ['50.000', '50.000', '50000'],
    ['1,500.5', '1500.5', '1,500.5'],
    ['1.500,5', '1.500,5', '1500.5'],
    ['5e4', '5e4', '5e4'],
    ['2,', '2.', '2.'],
    ['', '', ''],
    ['abc', 'abc', 'abc'],
    ['1,5,0', '1,5,0', '1,5,0'],
  ]
  for (const [typed, point, comma] of cases) {
    assert.equal(toCanonical(typed, 'point'), point, `point: ${typed}`)
    assert.equal(toCanonical(typed, 'comma'), comma, `comma: ${typed}`)
  }
})

test('a value typed in one mode reads the same in the other', () => {
  const fromComma = toCanonical('2,5', 'comma')
  assert.equal(toDisplay(fromComma, 'point'), '2.5')
  const fromPoint = toCanonical('10,000', 'point')
  assert.equal(toDisplay(fromPoint, 'comma'), '10000')
  assert.equal(toDisplay('1.500', 'comma'), '1,500')
  // values saved or linked before the setting existed
  assert.equal(toDisplay('10,000', 'comma'), '10000')
  assert.equal(toDisplay('2,5', 'comma'), '2,5')
  assert.equal(toDisplay('abc', 'comma'), 'abc')
})

test('ambiguous spellings get a note', () => {
  assert.equal(inputNote('2,500', 'point'), 'Read "2,500" as 2500.\nFor a decimal, type 2.5.')
  assert.equal(inputNote('50.000', 'point'), 'Read "50.000" as 50.\nFor thousands, type 50000.')
  assert.equal(inputNote('1.500', 'comma'), 'Read "1.500" as 1500.\nFor a decimal, type 1,5.')
  assert.equal(inputNote('50,000', 'comma'), 'Read "50,000" as 50.\nFor thousands, type 50000.')
  for (const clear of ['0.500', '1.234', '12.5', '1500', '', 'abc']) assert.equal(inputNote(clear, 'point'), null, clear)
})

test('output formatting follows the mode', () => {
  assert.equal(dec('1.5 × 10⁻⁷', 'comma'), '1,5 × 10⁻⁷')
  assert.equal(dec('pI 6.79', 'comma'), 'pI 6,79')
  assert.equal(dec('1.5', 'point'), '1.5')
  assert.equal(group(12345, 'point'), '12,345')
  assert.equal(group(12345, 'comma'), '12.345')
})

test('browser language suggests a separator', () => {
  assert.equal(browserDecimal('de-DE'), 'comma')
  assert.equal(browserDecimal('tr-TR'), 'comma')
  assert.equal(browserDecimal('en-US'), 'point')
  assert.equal(browserDecimal('not a locale'), 'point')
})
