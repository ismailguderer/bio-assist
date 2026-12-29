// The fold-change chart as SVG text. The page shows the drawing that is downloaded, in the theme's colours.

export const COLORS = { ink: '#000000', muted: '#333333', grid: '#e2e2e2', accent: '#1f5b8d', bar: '#595959', barControl: '#bdbdbd', barOpacity: 1, background: '#ffffff', font: 'Arial, Helvetica, sans-serif' }
// on the page the lines are as fine as the site's own
export const PAGE = {
  ink: 'var(--text-primary)', muted: 'var(--text-secondary)', grid: 'color-mix(in srgb, var(--border-primary) 60%, transparent)', accent: 'var(--accent)', bar: 'var(--accent)', barControl: 'var(--text-muted)', barOpacity: 0.75, dot: 'var(--text-primary)', dotW: 0, dotOpacity: 0.55, font: 'var(--font-body)',
  frame: 'var(--text-muted)', frameW: 0.045, tick: 'var(--text-muted)', tickW: 0.045, gridW: 0.04, meanW: 0.09, edge: 'none', edgeW: 0, weight: 600,
}
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g   // not allowed in XML
export const escapeXml = (s) => String(s).replace(CONTROL_CHARS, '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Rough width of a text in ems, on the wide side: there is nothing to measure with outside a page. */
export const textWidth = (s) => [...String(s)].reduce((w, c) => w + (/[iljtfrI.,:;'|()[\] ]/.test(c) ? 0.36 : /[mwMW@%—]/.test(c) ? 0.95 : /[A-Z]/.test(c) ? 0.72 : 0.58), 0)
const clip = (s, width) => {
  if (textWidth(s) <= width) return s
  let out = [...s]
  while (out.length > 1 && textWidth(out.join('')) + 1 > width) out = out.slice(0, -1)
  return `${out.join('').trimEnd()}…`
}

/** Text broken into lines at spaces, or null if a word is wider than the line. */
function wrap(text, width) {
  const lines = []
  for (const word of text.split(/\s+/)) {
    if (textWidth(word) > width) return null
    const last = lines[lines.length - 1]
    if (last !== undefined && textWidth(`${last} ${word}`) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

/** Linear fold axis from 0, over log2 values: round steps, ending on a tick above the highest value. */
export function barAxis(logs) {
  const max = Math.max(1, ...logs.map((v) => 2 ** v)) * 1.04
  const power = 10 ** Math.floor(Math.log10(max / 5))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => max / s <= 6)
  const count = Math.ceil(max / step)
  return { hi: count * step, ticks: Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12))) }
}

/**
 * One gene, as a figure panel: no title or caption (see figureLegend). `groups` come from byGroup(), `controls` are the names of the control groups.
 * `width` and `em` (the text size) are in pixels; everything else follows from them. `format` prints a fold value.
 * `single`: every group is one sample (`group` says which it belongs to): a bar per sample, its wells as dots.
 */
export function foldSvg({ target, groups, controls, refs, format = String, single = false, bars = 'sd', width, em, colors = COLORS }) {
  const n = (x) => Math.round(x * 100) / 100
  const W = width / em   // laid out in ems, scaled at the end
  // by group the SD is between samples, by sample between the wells of one
  const sdOf = (v) => {
    if (!v || v.length < 2) return null
    const mean = v.reduce((a, b) => a + b, 0) / v.length
    return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1))
  }
  const whisker = (g) => {
    const sd = single ? sdOf(g.points[0]?.wells) : g.sd
    if (sd == null) return null
    // SEM: the SD over the root of the number of values it came from
    const half = bars === 'sem' ? sd / Math.sqrt((single ? g.points[0].wells : g.points).length) : sd
    return [g.log2 - half, g.log2 + half]
  }
  const { hi, ticks } = barAxis(groups.flatMap((g) => [...g.points.flatMap((p) => [p.log2, ...(single ? p.wells ?? [] : [])]), ...(whisker(g) ?? [])]))
  const out = []
  const look = { frame: colors.ink, frameW: 0.1, tick: colors.ink, tickW: 0.1, gridW: 0.07, meanW: 0.18, edge: colors.ink, edgeW: 0.06, weight: 700, dot: colors.accent, dotW: 0.025, dotOpacity: 0.75, ...colors }
  const text = (x, y, s, { size = 1, fill = colors.ink, anchor = 'start', weight = 400, turn } = {}) => out.push(
    `<text x="${n(x * em)}" y="${n(y * em)}" font-size="${n(size * em)}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${turn ? ` transform="rotate(${turn} ${n(x * em)} ${n(y * em)})"` : ''}>${escapeXml(s)}</text>`)
  const line = (x1, y1, x2, y2, stroke, w) => out.push(
    `<line x1="${n(x1 * em)}" y1="${n(y1 * em)}" x2="${n(x2 * em)}" y2="${n(y2 * em)}" stroke="${stroke}" stroke-width="${n(w * em)}"/>`)
  const circle = (x, y, r, fill, title) => out.push(
    `<circle cx="${n(x * em)}" cy="${n(y * em)}" r="${n(r * em)}" fill="${fill}" stroke="${look.edge}" stroke-width="${n(look.dotW * em)}" opacity="${look.dotOpacity}">${title ? `<title>${escapeXml(title)}</title>` : ''}</circle>`)
  const small = 0.82

  // group names: level if they fit, otherwise slanted
  const right = 0.8
  let left = 3.9 + Math.max(...ticks.map((t) => textWidth(format(t))))
  let slot = (W - left - right) / groups.length
  // samples of one group stand together over its name, and are labelled by what tells them apart
  const grouped = single && groups.some((g) => g.group && g.group !== g.name)
  const shortName = (g) => (grouped && g.group && g.name.startsWith(g.group) ? g.name.slice(g.group.length).replace(/^[\s_.-]+/, '') || g.name : g.name)
  const starts = groups.map((g, i) => i).filter((i) => !grouped || i === 0 || groups[i].group !== groups[i - 1].group)
  const level = groups.map((g) => wrap(shortName(g), slot - (grouped ? 0.2 : 0.5)))
  const slanted = level.some((l) => !l || l.length > 3)
  const names = groups.map((g) => clip(shortName(g), 11))
  if (slanted) {
    names.forEach((s, i) => { left = Math.max(left, textWidth(s) * 0.72 - slot * (i + 0.5) + 0.4) })
    slot = (W - left - right) / groups.length
  }
  const groupLines = grouped ? starts.map((a, k) => {
    const room = slot * ((starts[k + 1] ?? groups.length) - a) - 0.2
    const lines = wrap(groups[a].group, room)
    return lines && lines.length <= 2 ? lines : [clip(groups[a].group, room)]
  }) : []
  const below = (slanted ? 1 + Math.max(...names.map(textWidth)) * 0.72 : 0.6 + Math.max(...level.map((l) => l.length)) * 1.2) + (grouped ? 0.8 + (Math.max(...groupLines.map((l) => l.length)) - 1) * 1.2 : 0)

  const top = 0.8, plot = Math.max(11.6, Math.min(16, W * 0.32))
  const sy = (v) => top + plot - (2 ** v / hi) * plot   // v is log2

  // ruled cells: a line at every value and between neighbouring groups, then the frame with its ticks
  const end = W - right, bottom = top + plot, tick = 0.35
  for (const t of ticks) line(left, sy(Math.log2(t)), end, sy(Math.log2(t)), colors.grid, look.gridW)
  for (const i of starts.slice(1)) line(left + slot * i, top, left + slot * i, bottom, colors.grid, look.gridW)
  out.push(`<rect x="${n(left * em)}" y="${n(top * em)}" width="${n((end - left) * em)}" height="${n(plot * em)}" fill="none" stroke="${look.frame}" stroke-width="${n(look.frameW * em)}"/>`)
  for (const t of ticks) {
    const y = sy(Math.log2(t))
    line(left - tick, y, left, y, look.tick, look.tickW)
    text(left - 0.65, y + 0.35, format(t), { anchor: 'end' })
  }
  for (const i of groups.map((g, j) => j + 0.5)) line(left + slot * i, bottom, left + slot * i, bottom + tick, look.tick, look.tickW)
  // the gene, in italics, is named by the axis: a panel has no title
  const mid = n((top + plot / 2) * em)
  out.push(`<text font-size="${n(em)}" fill="${colors.ink}" text-anchor="middle" transform="rotate(-90 ${n(1.2 * em)} ${mid})"><tspan x="${n(1.2 * em)}" y="${mid}"><tspan font-style="italic">${escapeXml(clip(target, plot - 6))}</tspan> expression</tspan><tspan x="${n(1.2 * em)}" y="${n((top + plot / 2 + 1.15) * em)}">(fold change)</tspan></text>`)
  groups.forEach((g, i) => {
    const x = left + slot * (i + 0.5), r = single ? 0.22 : 0.24
    const step = g.points.length > 1 ? Math.min(0.85, Math.max(0, slot - 0.5 - 2 * r) / (g.points.length - 1)) : 0
    const half = single ? Math.min(slot * 0.38, 0.9) : Math.min(slot / 2 - 0.1, Math.max(1.3, (step * (g.points.length - 1)) / 2 + 0.7))
    if (g.log2 === null) text(x, top + plot - 0.5, 'n.d.', { size: small, fill: colors.muted, anchor: 'middle' })
    else {
      const end = sy(g.log2)
      out.push(`<rect x="${n((x - half) * em)}" y="${n(end * em)}" width="${n(2 * half * em)}" height="${n((top + plot - end) * em)}" fill="${controls.includes(g.name) ? colors.barControl : colors.bar}" fill-opacity="${colors.barOpacity}" stroke="${look.edge}" stroke-width="${n(look.edgeW * em)}"/>`)
    }
    const sd = whisker(g)
    const errorBar = () => {
      if (!sd) return
      line(x, sy(sd[0]), x, sy(sd[1]), colors.ink, look.meanW * 0.4)
      for (const v of sd) line(x - half / 2.5, sy(v), x + half / 2.5, sy(v), colors.ink, look.meanW * 0.4)
    }
    if (single) {
      // the wells go over the error bar, side by side
      errorBar()
      for (const p of g.points) (p.wells ?? []).forEach((v, k) => circle(x + (k - (p.wells.length - 1) / 2) * Math.min(0.6, half / Math.max(1, p.wells.length - 1) * 1.2), sy(v), r, look.dot, `${p.sample}: ${format(2 ** v)}`))
    } else {
      // and under it by group, where a tight group would hide it
      g.points.forEach((p, j) => circle(x + (j - (g.points.length - 1) / 2) * step, sy(p.log2), r, look.dot, `${p.sample}: ${format(p.fold)}`))
      errorBar()
    }
    if (slanted) text(x + 0.3, top + plot + 1, names[i], { anchor: 'end', turn: -45 })
    else level[i].forEach((l, k) => text(x, top + plot + (grouped ? 1.15 : 1.4) + k * 1.2, l, { size: grouped ? small : 1, anchor: 'middle' }))
  })
  if (grouped) starts.forEach((a, k) => {
    const from = left + slot * a, to = left + slot * (starts[k + 1] ?? groups.length), y = top + plot + 1.5 // just under the sample numbers
    line(from + 0.3, y, to - 0.3, y, colors.ink, look.tickW)
    groupLines[k].forEach((l, j) => text((from + to) / 2, y + 1.05 + j * 1.2, l, { anchor: 'middle' }))
  })
  const height = Math.ceil((top + plot + below + 0.9) * em)
  const label = `Fold change of ${target}: ${groups.map((g) => `${g.name} ${g.fold === null ? 'no value' : format(g.fold)}`).join(', ')}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}" font-family="${colors.font}">`
    + (colors.background ? `<rect width="${width}" height="${height}" fill="${colors.background}"/>` : '') + out.join('') + '</svg>'
}

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] ?? '')

/** The figure legend that goes with a panel, as text for a manuscript. `out`: wells left out by hand. */
export function figureLegend({ target, groups, controls, refs, single = false, bars = 'sd', out = 0 }) {
  const same = groups.every((g) => g.points.length === g.total && g.total === groups[0].total)
  const n = same ? `n = ${groups[0].total} per group` : `n = ${list(groups.map((g) => `${g.points.length}${g.points.length === g.total ? '' : ` of ${g.total}`} (${g.name})`))}`
  const spread = bars === 'sem' ? 'SEM' : 'SD'
  // no bar is drawn for a single value
  const bar = groups.some((g) => (single ? g.points[0]?.wells?.length : g.points.length) > 1)
  return [
    `Relative ${target} expression, normalised to ${list(refs)}, as fold change over ${list(controls)}.`,
    single ? `Bars: individual samples; dots: wells (technical replicates)${bar ? `; error bars: ${spread} of the wells, calculated on log-transformed values` : ''}.`
      : `Dots: individual samples (${n}); bars: geometric mean${bar ? `; error bars: ${spread} calculated on log-transformed values` : ''}.`,
    groups.some((g) => g.log2 === null) ? 'n.d.: not determined.' : '',
    out ? `${out} ${out === 1 ? 'well was' : 'wells were'} excluded.` : '',
  ].filter(Boolean).join(' ')
}

/** The chart for a slide: 4:3 with text of about 17 pt at 5 inches high, wider when there are many groups. */
export const fileSvg = (chart, colors) => foldSvg({ ...chart, width: Math.max(1600, Math.round((7 + chart.groups.length * (chart.single ? 2 : 3.2)) * 56)), em: 56, colors })
export const fileName = (target, ext) => `${target.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|-+$/g, '') || 'gene'}-fold-change.${ext}`
