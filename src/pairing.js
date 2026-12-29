/** Where an oligo pairs, for the drawings. Same rules as longestHairpin and longestComplementary in seq.js. */
import { toDna, reverse } from './seq.js'

const PAIR = { A: 'T', T: 'A', C: 'G', G: 'C' }

/** The first longest stem: s[i + m] pairs with s[j - m] for m < len. */
export function hairpinAt(seq) {
  const s = toDna(seq)
  let best = { len: 0, i: 0, j: 0 }
  for (let i = 0; i < s.length; i++) {
    for (let j = i + 4; j < s.length; j++) {
      let k = 0
      while (i + k < j - k - 3 && PAIR[s[i + k]] === s[j - k]) k++
      if (k > best.len) best = { len: k, i, j }
    }
  }
  return best
}

/** The first longest stretch: a[i + m] pairs with r[j + m] for m < len, where r is b written 3′→5′. */
export function dimerAt(a, b) {
  const x = toDna(a), r = reverse(toDna(b))
  let best = { len: 0, i: 0, j: 0 }
  for (let i = 0; i < x.length; i++) {
    for (let j = 0; j < r.length; j++) {
      let k = 0
      while (i + k < x.length && j + k < r.length && PAIR[x[i + k]] === r[j + k]) k++
      if (k > best.len) best = { len: k, i, j }
    }
  }
  return best
}

/** Start of the first longest run of one base, and its length. */
export function runAt(seq) {
  let best = { i: 0, len: 0 }
  for (let i = 0; i < seq.length;) {
    let k = i
    while (k < seq.length && seq[k] === seq[i]) k++
    if (k - i > best.len && 'ACGTU'.includes(seq[i])) best = { i, len: k - i }
    i = k
  }
  return best
}
