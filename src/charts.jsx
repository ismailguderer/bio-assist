import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Width of the element in pixels, kept current. The charts draw at that width so text keeps its size on a phone.
 * Measured before the first paint too: a chart opened for printing has no time to wait for the observer.
 */
export function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const set = () => setW(Math.round(el.getBoundingClientRect().width))
    set()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** A collapsible plot. Its content is built only while open, so many records do not each draw a chart. */
export function Plot({ title, defaultOpen = false, force = false, children }) {
  // the reader's own choice wins; until then the default decides, so it can change when the number of records does
  const [choice, setChoice] = useState(null)
  const open = force || (choice ?? defaultOpen)
  return (
    <details className="seq-details" open={open} onToggle={(e) => { if (e.currentTarget.open !== open) setChoice(e.currentTarget.open) }}>
      <summary>{title}</summary>
      {open && children}
    </details>
  )
}
