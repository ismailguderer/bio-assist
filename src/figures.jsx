import { useEffect, useRef, useState } from 'react'

export function save(blob, name) {
  const url = URL.createObjectURL(blob)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function toPng(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = img.width > 4000 ? 1 : 2
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width * scale, height: img.height * scale })
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
    if (!blob) throw new Error('no image')
    return blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

// line icons in the manner of the site's own
const Icon = ({ d }) => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
export const DOWNLOAD = 'M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10'
export const COPY = 'M6 5.5h7.5V14H6zM3.5 10.5h-1V2H10v1'
const CARET = 'm4.5 6.5 3.5 3.5 3.5-3.5'

/** A button that asks which gene first; with one gene it acts at once. `run` gets the chosen figures. */
export function FigureMenu({ icon, text, label, done, figures, run }) {
  const box = useRef(null)
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState('')
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!box.current.contains(e.target)) setOpen(false) }
    const escape = (e) => { if (e.key === 'Escape') { setOpen(false); box.current.querySelector('button').focus() } }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape) }
  }, [open])
  const pick = async (chosen) => {
    if (box.current.contains(document.activeElement)) box.current.querySelector('button').focus()
    setOpen(false)
    try {
      await run(chosen)
      setResult(done)
    } catch {
      setResult('Failed')
    }
    setTimeout(() => setResult(''), 1500)
  }
  const single = figures.length === 1
  return (
    <div className="ddcq-menu" ref={box} onBlur={(e) => { if (e.relatedTarget && !box.current.contains(e.relatedTarget)) setOpen(false) }}>
      <button type="button" className="ddcq-action" title={label} aria-label={label} aria-expanded={single ? undefined : open} onClick={() => (single ? pick(figures) : setOpen(!open))}>
        <Icon d={icon} />
        <span>{result || text}</span>
        {!single && <Icon d={CARET} />}
      </button>
      <span className="ddcq-sr" role="status">{result}</span>
      {open && !single && (
        <ul>
          {figures.length > 1 && <li><button type="button" onClick={() => pick(figures)}>All</button></li>}
          {figures.map((x) => <li key={x.target}><button type="button" onClick={() => pick([x])}>{x.target}</button></li>)}
        </ul>
      )}
    </div>
  )
}
