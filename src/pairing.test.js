import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hairpinAt, dimerAt, runAt } from './pairing.js'
import { longestHairpin, longestComplementary, longestRun, reverse } from './seq.js'

const PAIR = { A: 'T', T: 'A', C: 'G', G: 'C' }
let x = 5
const rnd = (n) => { let out = ''; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out += 'ACGT'[(x >> 16) & 3] } return out }

test('drawn stretches have the length the checks report, and really pair', () => {
  for (let t = 0; t < 300; t++) {
    const a = rnd(4 + (t % 40)), b = rnd(3 + (t % 31))
    const h = hairpinAt(a), d = dimerAt(a, b), self = dimerAt(a, a), r = runAt(a)
    assert.equal(h.len, longestHairpin(a))
    assert.equal(d.len, longestComplementary(a, b))
    assert.equal(self.len, longestComplementary(a, a))
    assert.equal(r.len, longestRun(a))
    for (let m = 0; m < h.len; m++) assert.equal(PAIR[a[h.i + m]], a[h.j - m])
    for (let m = 0; m < d.len; m++) assert.equal(PAIR[a[d.i + m]], reverse(b)[d.j + m])
  }
})

test('ambiguity codes never pair', () => {
  assert.equal(hairpinAt('NNNNNNNNNN').len, 0)
  assert.equal(dimerAt('SSSS', 'SSSS').len, 0)
  assert.deepEqual(runAt('ACNNNNNNGG'), { i: 8, len: 2 })
})
