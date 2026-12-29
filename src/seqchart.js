// A value along a sequence as SVG text: the page shows the drawing that is downloaded.
import { COLORS, escapeXml, textWidth } from './foldchart.js'
import { group } from './decimal.js'

const n = (x) => Math.round(x * 100) / 100

/** Steps ending in 5 or 0, widened so that the frame falls on a step at both ends. */
export function xTicks(from, to, most) {
  const steps = [5, 10, 20, 25, 50].flatMap((s) => [1, 10, 100, 1000, 10000].map((m) => s * m)).sort((a, b) => a - b)
  const ends = (s) => [Math.floor(from / s) * s, Math.ceil(to / s) * s]
  const step = steps.find((s) => (ends(s)[1] - ends(s)[0]) / s <= most) ?? steps[steps.length - 1]
  const [lo, hi] = ends(step)
  return Array.from({ length: Math.max(1, Math.round((hi - lo) / step)) + 1 }, (_, i) => lo + i * step)
}

/**
 * `points`: { x, y, low? }, y or null; `low` draws a second, grey line. `ref`: { y, label } for a dashed line.
 * `key` explains the lines when there is more than one. `width` and `em` are pixels.
 */
export function seqSvg({ points, yMin = 0, yMax, yStep, xMarks, vrefs = [], note, format = String, yLabel, xLabel, ref, key, label, width, em, colors = COLORS }) {
  const look = { frame: colors.ink, frameW: 0.1, tick: colors.ink, tickW: 0.1, gridW: 0.07, meanW: 0.18, ...colors }
  const left = 4.6 * em, right = width - 1 * em
  // on a narrow chart the key stands on a line of its own above the label
  const stacked = key && ref && (textWidth(key) + textWidth(ref.label) + 1) * 0.82 * em > right - left
  const top = (stacked ? 2.8 : 1.6) * em, plot = Math.max(11 * em, Math.min(16 * em, width * 0.32))
  const bottom = top + plot, height = Math.ceil(bottom + 3.8 * em)
  const marks = xMarks ?? xTicks(points[0].x, points[points.length - 1].x, Math.max(2, Math.floor((right - left) / (3.2 * em))))
  const x0 = marks[0], x1 = marks[marks.length - 1]
  const sx = (v) => left + ((v - x0) / (x1 - x0)) * (right - left)
  const sy = (v) => bottom - ((v - yMin) / (yMax - yMin)) * plot
  const out = []
  const line = (a, b, c, d, stroke, w, dash) => out.push(`<line x1="${n(a)}" y1="${n(b)}" x2="${n(c)}" y2="${n(d)}" stroke="${stroke}" stroke-width="${n(w * em)}"${dash ? ` stroke-dasharray="${n(0.4 * em)} ${n(0.3 * em)}"` : ''}/>`)
  const text = (x, y, s, { anchor = 'middle', size = 1, turn } = {}) => out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${n(size * em)}" fill="${colors.ink}" text-anchor="${anchor}"${turn ? ` transform="rotate(${turn} ${n(x)} ${n(y)})"` : ''}>${escapeXml(s)}</text>`)
  const ys = Array.from({ length: Math.round((yMax - yMin) / yStep) + 1 }, (_, i) => yMin + i * yStep), tick = 0.35 * em
  for (const v of ys) line(left, sy(v), right, sy(v), colors.grid, look.gridW)
  for (const v of marks) line(sx(v), top, sx(v), bottom, colors.grid, look.gridW)
  for (const v of ys) { line(left - tick, sy(v), left, sy(v), look.tick, look.tickW); text(left - 0.65 * em, sy(v) + 0.35 * em, format(String(v)), { anchor: 'end' }) }
  for (const v of marks) { line(sx(v), bottom, sx(v), bottom + tick, look.tick, look.tickW); text(sx(v), bottom + 1.45 * em, group(v)) }
  text(1.2 * em, top + plot / 2, yLabel, { turn: -90 })
  text((left + right) / 2, height - 0.7 * em, xLabel, { size: Math.min(1, (2 * width - left - right) / em / textWidth(xLabel)) })
  if (yMin < 0) line(left, sy(0), right, sy(0), colors.muted, look.meanW * 0.25)
  for (const v of vrefs) line(sx(v.x), top, sx(v.x), bottom, colors[v.color], look.meanW * 0.4, true)
  if (note) text(right, top - 0.55 * em, note, { anchor: 'end', size: 0.82 })
  if (ref) {
    line(left, sy(ref.y), right, sy(ref.y), colors.muted, look.meanW * 0.25, true)
    text(right, top - 0.55 * em, ref.label, { anchor: 'end', size: 0.82 })
  }
  if (key) text(left, top - (stacked ? 1.75 : 0.55) * em, key, { anchor: 'start', size: 0.82 })
  out.push(`<rect x="${n(left)}" y="${n(top)}" width="${n(right - left)}" height="${n(plot)}" fill="none" stroke="${look.frame}" stroke-width="${n(look.frameW * em)}"/>`)
  // a value that is missing breaks its line; a line on the edge of the plot is drawn over the frame, not past its own width
  const pad = (look.meanW * 0.6 * em) / 2
  const clip = `seq-${Math.round(width)}-${Math.round(plot)}-${Math.round(top)}`
  const path = (field, stroke, w) => {
    let d = '', pen = false
    for (const p of points) {
      if (!Number.isFinite(p[field])) { pen = false; continue }
      d += `${pen ? 'L' : 'M'}${n(sx(p.x))} ${n(sy(p[field]))}`
      pen = true
    }
    d = d.replace(/M[^ML]*(?=M|$)/g, '$&h0')
    if (d) out.push(`<path d="${d}" clip-path="url(#${clip})" fill="none" stroke="${stroke}" stroke-width="${n(w * em)}" stroke-linejoin="round" stroke-linecap="round"/>`)
  }
  out.push(`<clipPath id="${clip}"><rect x="${n(left - pad)}" y="${n(top - pad)}" width="${n(right - left + 2 * pad)}" height="${n(plot + 2 * pad)}"/></clipPath>`)
  path('low', colors.muted, look.meanW * 0.4)
  path('y', colors.accent, look.meanW * 0.6)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}" font-family="${colors.font}">`
    + (colors.background ? `<rect width="${width}" height="${height}" fill="${colors.background}"/>` : '') + out.join('') + '</svg>'
  return { svg, left, right, x0, x1 }
}

export const seqFileName = (name, kind, ext) => `${name.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|-+$/g, '') || 'sequence'}-${kind}.${ext}`
