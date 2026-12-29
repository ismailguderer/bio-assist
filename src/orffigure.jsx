import { useState } from 'react'
import { useWidth } from './charts'
import { orfSvg } from './orfchart'
import { seqFileName } from './seqchart'
import { PAGE } from './foldchart'
import { group } from './decimal'
import { save, toPng, FigureMenu, DOWNLOAD } from './figures'

/**
 * The map of the six frames with its downloads. `orfs` come from findOrfs and `at` turns their coordinates into those
 * of the pasted sequence (the same ones the table shows). `shared`: the table beside the map lights the same ORF.
 */
export function OrfFigure({ total, orfs, at = (p) => p, unknown = [], label, picked = null, onPick, shared, name }) {
  const [box, width] = useWidth()
  const [hot, setHot] = shared
  const [kb, setKb] = useState(false) // arrow keys in use: only then does the readout announce itself
  const span = (o) => (o.strand === '+' ? `${group(at(o.start))}–${group(at(o.end))}` : `complement(${group(at(o.start))}–${group(at(o.end))})`)
  const cur = orfs.includes(hot) ? hot : null // the list may change under the pointer
  const bars = orfs.map((o) => ({ frame: o.frame, from: at(o.start), to: at(o.end), stop: o.stop, title: `${o.frame} ${span(o)}, ${o.aa} aa` }))
  const chart = { total, bars, unknown, label: `${label}. The arrow keys step through them from left to right.` }
  const size = Math.max(width, 320)
  const svg = width > 0 ? orfSvg({ ...chart, width: size, em: 14, hot: orfs.indexOf(cur), picked: orfs.indexOf(picked), colors: PAGE }) : ''
  const run = async (ext) => {
    // the drawing on the page, only larger
    const out = orfSvg({ ...chart, width: size * 2, em: 28 })
    save(ext === 'png' ? await toPng(out) : new Blob([out], { type: 'image/svg+xml' }), seqFileName(name, 'orf-map', ext))
  }
  const under = (e) => { const i = e.target.closest('[data-i]')?.dataset.i; return i === undefined ? null : orfs[Number(i)] }
  // the keyboard walks the bars from the left end of the sequence to the right, longer first where two start together
  const key = (e) => {
    if (cur && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(cur); return }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !orfs.length) return
    e.preventDefault()
    setKb(true)
    const sorted = [...orfs].sort((p, q) => at(p.start) - at(q.start) || q.aa - p.aa)
    const i = sorted.indexOf(cur)
    setHot(sorted[e.key === 'Home' ? 0 : e.key === 'End' ? sorted.length - 1 : i < 0 ? 0 : Math.min(sorted.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)))])
  }
  return (
    <>
      <div className="gc-head">
        <div className="seq-label">ORF map</div>
        <div className="ddcq-actions" role="group" aria-label="Save the chart">
          {['png', 'svg'].map((ext) => <FigureMenu key={ext} icon={DOWNLOAD} text={ext.toUpperCase()} label={`Save ${ext.toUpperCase()}`} done="Saved" figures={[{ target: name }]} run={() => run(ext)} />)}
        </div>
      </div>
      <div ref={box} className="ddcq-chart gc-chart orf-chart" tabIndex={0} role="group" aria-label="ORF map. The arrow keys step through the reading frames." onKeyDown={key} onBlur={() => setHot(null)}
        onClick={(e) => { const o = under(e); if (o) onPick(o) }}
        onPointerMove={(e) => { const o = under(e); setKb(false); if (o !== hot) setHot(o) }}
        onPointerLeave={(e) => { if (e.pointerType !== 'touch') setHot(null) }}
        dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="field-hint" role="status" aria-live={kb ? 'polite' : 'off'}>
        {cur ? `${cur.frame} · ${span(cur)} · ${cur.aa} aa${cur.stop ? '' : ', no stop'}` : <span className="screen-only">Hover &amp; Tap for details; the table below lists every one.</span>}
      </div>
    </>
  )
}
