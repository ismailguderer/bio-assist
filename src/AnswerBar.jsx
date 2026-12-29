import { useEffect, useRef, useState } from 'react'

const text = (box) => {
  if (box.dataset.answer) return box.dataset.answer.split('|')
  const value = box.querySelector('.result-value')
  if (value) {
    // one of several values is named by its row
    const row = value.closest('.result-rows') && value.parentElement.querySelector('dt')
    return [[box.querySelector('.result-label'), row].filter(Boolean).map((x) => x.textContent).join(' · '), value.textContent]
  }
  const first = [...(box.querySelector('.result-body')?.childNodes ?? [])].filter((n) => n.nodeType === Node.TEXT_NODE)
  return ['', first.map((n) => n.textContent).join('').trim()]
}

/** Phones: the answer stays at the foot of the screen, above the keyboard, while its box is still further down the page. */
export default function AnswerBar() {
  const bar = useRef(null)
  const target = useRef(null)
  const [shown, setShown] = useState('')
  const [lift, setLift] = useState(0)

  useEffect(() => {
    const root = bar.current.closest('.ba')
    const phone = matchMedia('screen and (max-width: 47.99rem)')
    const view = window.visualViewport
    let frame = 0
    const update = () => {
      frame = 0
      if (!phone.matches) return setShown('')
      const bottom = view ? view.offsetTop + view.height : innerHeight
      setLift(Math.max(0, Math.round(document.documentElement.clientHeight - bottom)))
      const boxes = [...root.querySelectorAll('.result-box, [data-answer]')].map((box) => {
        const r = (box.querySelector('.result-value') ?? box).getBoundingClientRect()
        return { box, top: r.top, end: r.bottom }
      })
      const visible = boxes.some((b) => b.end > 0 && b.top < bottom - 24)
      const next = visible ? null : boxes.find((b) => b.top >= bottom - 24)
      target.current = next?.box ?? null
      setShown(next ? text(next.box).join('|') : '')
    }
    const queue = () => { if (!frame) frame = requestAnimationFrame(update) }
    const changes = new MutationObserver(queue)
    changes.observe(root, { childList: true, subtree: true, characterData: true, attributeFilter: ['data-answer'] })
    addEventListener('scroll', queue, { passive: true })
    addEventListener('resize', queue)
    view?.addEventListener('resize', queue)
    view?.addEventListener('scroll', queue)
    queue()
    return () => {
      cancelAnimationFrame(frame)
      changes.disconnect()
      removeEventListener('scroll', queue)
      removeEventListener('resize', queue)
      view?.removeEventListener('resize', queue)
      view?.removeEventListener('scroll', queue)
    }
  }, [])

  const [label, value] = shown.split('|')
  const go = () => {
    document.activeElement?.blur()
    target.current?.scrollIntoView({ block: 'center' })
  }
  // a copy of a result that is announced and reachable in its own place, so it is left out for screen readers and Tab
  return (
    <button ref={bar} type="button" className={`answer-bar${value ? ' on' : ''}`} style={{ bottom: lift }} tabIndex={-1} aria-hidden="true" onClick={go}>
      <span className="answer-text">{label && <span className="answer-label">{label}</span>}<strong>{value}</strong></span>
      <span>↓</span>
    </button>
  )
}
