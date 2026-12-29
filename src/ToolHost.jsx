import { Component, useEffect, useMemo, useRef, useState } from 'react'
import { browserDecimal, getDecimal, onDecimalChange, setDecimal, storedDecimal } from './decimal'
import { PANELS } from './registry'
import { toolHref, linkQuery, cleanHref, unpackQuery } from './links'
import AnswerBar from './AnswerBar'
import { BenchContext, HANDOFF, LinkNoticeContext, Msg, Toolbar, ToolContext, userData } from './shared'

/** A stale saved value or an edited link must not blank the page: offer to reset the tool instead. */
class ToolBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { console.error(error) }
  reset = () => {
    try {
      // keep what the user made (saved templates, rotors); drop the fields that may have broken the tool
      const key = `ba:${this.props.id}`
      const keep = userData(JSON.parse(localStorage.getItem(key) || '{}'))
      if (Object.keys(keep).length) localStorage.setItem(key, JSON.stringify(keep))
      else localStorage.removeItem(key)
    } catch {
      try { localStorage.removeItem(`ba:${this.props.id}`) } catch {}
    }
    try { history.replaceState(null, '', cleanHref(location)) } catch {}
    this.setState({ failed: false })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div>
        <Msg kind="error">This tool could not read its saved values or the link you opened.</Msg>
        <button type="button" className="btn" onClick={this.reset}>Reset Tool</button>
      </div>
    )
  }
}

/** Enter in a text field moves focus to the next text field; selects are skipped because Enter does nothing there. */
function nextFieldOnEnter(e) {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.defaultPrevented || e.nativeEvent.isComposing) return
  const fields = [...e.currentTarget.querySelectorAll('input')].filter((el) => !el.disabled && el.offsetParent !== null)
  const i = fields.indexOf(e.target)
  if (i >= 0 && i < fields.length - 1) {
    e.preventDefault()
    fields[i + 1].focus()
  }
}

/** Marks a click on a link into another tool, so that its values do not arrive as a shared link. */
function noteHandoff(e) {
  const link = e.target.closest('a[href*="tool="]')
  if (!link || link.target === '_blank') return
  try { sessionStorage.setItem(HANDOFF, linkQuery(new URL(link.href))) } catch {}
}

/**
 * One tool, ready to embed. `base` set: tools live at <base><id>/ (e.g. /bio-assist/molarity/);
 * not set: tools are addressed by #id on the current page. Shared values follow the #, see links.js.
 */
export default function ToolHost({ id, base }) {
  const Panel = PANELS[id]
  const link = useMemo(() => ({
    hrefFor: (toolId, query = '') => toolHref(toolId, query, base, location.pathname),
  }), [base])
  // reload the tool when a link to it is opened on this page
  const [opened, setOpened] = useState(0)
  useEffect(() => {
    const onHash = () => {
      if (new URLSearchParams(linkQuery(location)).get('tool') !== id) return
      setBroken(false)
      setOpened((n) => n + 1)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [id])
  // a compressed link is written out in full before the tool mounts and reads it
  const query = linkQuery(location)
  const params = new URLSearchParams(query)
  const packed = params.get('tool') === id && params.has('z') ? query : ''
  const [broken, setBroken] = useState(false)
  const [, setUnpacked] = useState(0)
  useEffect(() => {
    if (!packed) return
    let live = true
    unpackQuery(packed).then((plain) => {
      if (!live) return
      history.replaceState(null, '', plain ? location.hash.replace(packed, () => plain) : cleanHref(location))
      setBroken(!plain)
      setUnpacked((n) => n + 1)
    })
    return () => { live = false }
  }, [packed])
  const [linkNotice, setLinkNotice] = useState(null)
  const openTool = useRef(null)
  const [undo, setUndo] = useState(null)
  // Delete Saved Data in another tab: the tool starts empty here too, or its next change would write everything back
  useEffect(() => {
    const forget = () => {
      setUndo(null)
      if (openTool.current?.held) return
      try { localStorage.removeItem(`ba:${id}`) } catch {}
      setOpened((n) => n + 1)
    }
    const onStorage = (e) => { if (e.key === null || (e.key === 'ba-recent' && e.newValue === null) || (e.key === 'ba-wiped' && e.newValue !== null)) forget() }
    const onShow = (e) => { try { if (e.persisted && localStorage.getItem(`ba:${id}`) === null) forget() } catch {} }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onShow)
    }
  }, [id])
  const [unsaved, setUnsaved] = useState('')
  const bench = useMemo(() => ({ tool: openTool, undo, setUndo, setBroken, setUnsaved }), [undo])
  // a change of the decimal setting re-renders the tool, which then formats everything again
  const [, setSetting] = useState(() => `${getDecimal()} ${storedDecimal()}`)
  useEffect(() => onDecimalChange(() => setSetting(`${getDecimal()} ${storedDecimal()}`)), [])
  const suggestComma = storedDecimal() === null && browserDecimal() === 'comma'
  if (!Panel) return null
  return (
    <ToolContext.Provider value={link}>
      <LinkNoticeContext.Provider value={setLinkNotice}>
        <div className="ba" onKeyDown={nextFieldOnEnter} onClickCapture={noteHandoff}>
          <AnswerBar />
          {linkNotice && (
            <div>
              <Msg kind="warn">Opened from a shared link. These values are not saved yet.</Msg>
              <Toolbar>
                <button type="button" className="btn" onClick={linkNotice.keep}>Keep These Values</button>
                <button type="button" className="btn" onClick={linkNotice.restore}>Restore Mine</button>
              </Toolbar>
            </div>
          )}
          {suggestComma && (
            <div style={{ marginBottom: 24 }}>
              <Msg>Your browser writes decimals as 0,5.</Msg>
              <Toolbar>
                <button type="button" className="btn" onClick={() => setDecimal('comma')}>Use Comma</button>
                <button type="button" className="btn" onClick={() => setDecimal('point')}>Keep Point</button>
              </Toolbar>
            </div>
          )}
          {broken && <Msg kind="error">The link could not be read.</Msg>}
          {unsaved && <Msg kind="warn">{unsaved}</Msg>}
          {!packed && <BenchContext.Provider value={bench}><ToolBoundary key={opened} id={id}><Panel /></ToolBoundary></BenchContext.Provider>}
        </div>
      </LinkNoticeContext.Provider>
    </ToolContext.Provider>
  )
}
