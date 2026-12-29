import { useState } from 'react'
import { useWidth } from './charts'
import { seqSvg, seqFileName } from './seqchart'
import { PAGE } from './foldchart'
import { save, toPng, FigureMenu, DOWNLOAD } from './figures'

/** A titled chart along a sequence with its downloads. `read(point)` words the value under the pointer or arrow keys. */
export function SeqFigure({ title, chart, name, kind, read, note }) {
  const [box, width] = useWidth()
  const [at, setAt] = useState(null)
  const { points } = chart
  const drawn = width > 0 ? seqSvg({ ...chart, width: Math.max(width, 320), em: 14, colors: PAGE }) : null
  const run = async (ext) => {
    // the drawing on the page, only larger, so both have the same ticks
    const { svg } = seqSvg({ ...chart, width: Math.max(width, 320) * 2, em: 28 })
    save(ext === 'png' ? await toPng(svg) : new Blob([svg], { type: 'image/svg+xml' }), seqFileName(name, kind, ext))
  }
  const point = (e) => {
    const matrix = e.currentTarget.querySelector('svg').getScreenCTM()
    if (!matrix) return
    const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const x = drawn.x0 + ((local.x - drawn.left) / (drawn.right - drawn.left)) * (drawn.x1 - drawn.x0)
    setAt(points.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best), 0))
  }
  const key = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10, Home: -points.length, End: points.length }[e.key]
    if (step === undefined) return
    e.preventDefault()
    setAt((i) => Math.min(points.length - 1, Math.max(0, (i ?? 0) + step)))
  }
  return (
    <>
      <div className="gc-head">
        <div className="seq-label">{title}</div>
        <div className="ddcq-actions" role="group" aria-label="Save the chart">
          {['png', 'svg'].map((ext) => <FigureMenu key={ext} icon={DOWNLOAD} text={ext.toUpperCase()} label={`Save ${ext.toUpperCase()}`} done="Saved" figures={[{ target: name }]} run={() => run(ext)} />)}
        </div>
      </div>
      <div ref={box} className="ddcq-chart gc-chart" tabIndex={0} role="group" aria-label={`${title}. The arrow keys read the values.`} onPointerMove={drawn ? point : undefined} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}
        dangerouslySetInnerHTML={{ __html: drawn?.svg ?? '' }} />
      <div className="field-hint" role="status">{at === null || !points[at] ? note : read(points[at])}</div>
    </>
  )
}
