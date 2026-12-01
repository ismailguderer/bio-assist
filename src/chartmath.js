// Pure helpers for the SVG charts (no React).

/**
 * Round tick values for an axis. Without `exact` the ticks may reach just beyond [lo, hi] (a nice domain); with it they stay
 * inside, for an axis whose range is fixed (Q 0 to 40, pH 0 to 14). `integer` keeps the step at 1 or more.
 */
export function niceTicks(lo, hi, count = 5, exact = false, integer = false) {
  if (!(hi > lo)) { const v = Number.isFinite(lo) ? lo : 0; return { ticks: [v], lo: v - 1, hi: v + 1 } }
  const raw = (hi - lo) / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const f = raw / mag
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag
  if (integer && step < 1) step = 1 // positions along a sequence are whole numbers
  const first = exact ? Math.ceil(lo / step - 1e-9) : Math.floor(lo / step + 1e-9)
  const last = exact ? Math.floor(hi / step + 1e-9) : Math.ceil(hi / step - 1e-9)
  const ticks = []
  // + 0 turns a -0 (from ceil of a tiny negative) into 0, which toLocaleString would otherwise print as "-0"
  for (let k = first; k <= last; k++) ticks.push(Math.round(k * step * 1e9) / 1e9 + 0)
  return exact ? { ticks, lo, hi } : { ticks, lo: ticks[0], hi: ticks[ticks.length - 1] }
}

/** SVG path through [x, y] pixel pairs; a null y breaks the line. */
export function linePath(points) {
  let d = ''
  let pen = false
  for (const [x, y] of points) {
    if (y === null || y === undefined || Number.isNaN(y)) { pen = false; continue }
    d += `${pen ? 'L' : 'M'}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`
    pen = true
  }
  return d
}

/** Index of the entry of the sorted array `xs` closest to `x`. */
export function nearestIndex(xs, x) {
  let lo = 0, hi = xs.length - 1
  if (hi < 0) return -1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (xs[mid] <= x) lo = mid; else hi = mid
  }
  return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi
}

/**
 * Where to write the labels of vertical lines, as [{ left, row }] in the order given. A lone line writes toward its
 * roomier side; with several, the leftmost writes to its left and the rest to their right; a side with no room (`room`
 * pixels) is swapped for the other. A label that would touch an earlier one on the same side drops to the next row.
 * `items`: [{ x, label }] in pixels; `lo` and `hi` bound the plot.
 */
export function placeLabels(items, lo, hi, charW = 6.4, gap = 5, room = 64) {
  const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x || a - b)
  const placed = []
  const out = new Array(items.length)
  order.forEach((idx, rank) => {
    const { x, label = '' } = items[idx]
    const w = label.length * charW
    let left = items.length > 1 ? rank === 0 : x > lo + (hi - lo) * 0.7
    if (left && x - lo < room) left = false
    else if (!left && hi - x < room) left = true
    const a = left ? x - gap - w : x + gap
    const b = left ? x - gap : x + gap + w
    let row = 0
    while (placed.some((p) => p.row === row && a < p.b && b > p.a)) row++
    placed.push({ a, b, row })
    out[idx] = { left, row }
  })
  return out
}
