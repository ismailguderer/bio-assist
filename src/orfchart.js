// The six reading frames with their ORFs as SVG text: the page shows the drawing that is downloaded.
import { COLORS, escapeXml, textWidth } from './foldchart.js'
import { group } from './decimal.js'
import { xTicks } from './seqchart.js'

export const LANES = ['+1', '+2', '+3', '-1', '-2', '-3']
const n = (x) => Math.round(x * 100) / 100

/**
 * `bars`: { frame, from, to, stop, title }, positions on the sequence; `unknown`: { start, end }. `width` and `em` are
 * pixels. `hot` and `picked` are indexes into `bars`, lit on the page only. Every bar carries its index in data-i.
 */
export function orfSvg({ total, bars, unknown = [], hot, picked, label, width, em, colors = COLORS }) {
  const lane = 1.7 * em, left = 3.4 * em, right = width - 1.4 * em, top = 2 * em
  const bottom = top + lane * LANES.length, height = Math.ceil(bottom + 3.8 * em)
  const marks = xTicks(0, total, Math.max(2, Math.floor((right - left) / (3.2 * em))))
  const sx = (v) => left + (v / marks[marks.length - 1]) * (right - left)
  const out = []
  const line = (a, b, c, d, stroke, w) => out.push(`<line x1="${n(a)}" y1="${n(b)}" x2="${n(c)}" y2="${n(d)}" stroke="${stroke}" stroke-width="${n(w * em)}"/>`)
  const text = (x, y, s, { anchor = 'middle', size = 1, turn } = {}) => out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${n(size * em)}" fill="${colors.ink}" text-anchor="${anchor}"${turn ? ` transform="rotate(${turn} ${n(x)} ${n(y)})"` : ''}>${escapeXml(s)}</text>`)
  const tick = 0.35 * em, frame = colors.frame ?? colors.ink, frameW = colors.frameW ?? 0.1
  for (let i = 1; i < LANES.length; i++) if (i !== 3) line(left, top + i * lane, right, top + i * lane, colors.grid, 0.07)
  for (const v of marks) line(sx(v), top, sx(v), bottom, colors.grid, 0.07)
  line(left, top + 3 * lane, right, top + 3 * lane, colors.muted, 0.045) // between the strands, over the grid
  LANES.forEach((f, i) => { const y = top + lane * (i + 0.5); line(left - tick, y, left, y, frame, frameW); text(left - 0.65 * em, y + 0.35 * em, f, { anchor: 'end' }) })
  for (const v of marks) { line(sx(v), bottom, sx(v), bottom + tick, frame, frameW); text(sx(v), bottom + 1.45 * em, group(v)) }
  for (const u of unknown) out.push(`<rect x="${n(sx(u.start - 1))}" y="${n(top)}" width="${n(Math.max(1.5, sx(u.end) - sx(u.start - 1)))}" height="${n(bottom - top)}" fill="${colors.muted}" opacity="0.3"/>`)
  // a bar with a point at the end where reading stops; solid with a stop codon, outlined without
  bars.forEach((b, i) => {
    const x = sx(b.from - 1), w = Math.max(3, sx(b.to) - x), y = top + lane * LANES.indexOf(b.frame) + lane * 0.18, h = lane * 0.64, t = Math.min(0.55 * em, w * 0.6)
    const d = b.frame.startsWith('+')
      ? `M${n(x)} ${n(y)}H${n(x + w - t)}L${n(x + w)} ${n(y + h / 2)}L${n(x + w - t)} ${n(y + h)}H${n(x)}Z`
      : `M${n(x + w)} ${n(y)}H${n(x + t)}L${n(x)} ${n(y + h / 2)}L${n(x + t)} ${n(y + h)}H${n(x + w)}Z`
    const strong = i === picked, lit = strong || i === hot
    out.push(`<path data-i="${i}" d="${d}" fill="${colors.accent}" fill-opacity="${b.stop ? 1 : 0.15}" stroke="${lit ? colors.ink : colors.accent}" stroke-width="${n((strong ? 0.11 : 0.09) * em)}" stroke-linejoin="round"><title>${escapeXml(b.title)}</title></path>`)
  })
  out.push(`<rect x="${n(left)}" y="${n(top)}" width="${n(right - left)}" height="${n(bottom - top)}" fill="none" stroke="${frame}" stroke-width="${n(frameW * em)}"/>`)
  text((left + right) / 2, height - 0.7 * em, 'Position (bases)')
  const legend = `Solid: with a stop · outlined: no stop${unknown.length ? ' · grey: unknown' : ''}`
  text(right, top - 0.65 * em, legend, { anchor: 'end', size: Math.min(0.82, right / em / textWidth(legend)) })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}" font-family="${colors.font}">`
    + (colors.background ? `<rect width="${width}" height="${height}" fill="${colors.background}"/>` : '') + out.join('') + '</svg>'
}
