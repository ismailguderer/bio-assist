// The decimal separator the user types and reads: 'point' (0.5) or 'comma' (0,5).
// Saved values and share links always use the point form; only inputs and printed results follow this setting.

const KEY = 'ba-decimal'
const EVENT = 'ba-decimal-change'
let memory = null // used when storage is blocked

/** The user's explicit choice, or null if they never made one. */
export function storedDecimal() {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'point' || v === 'comma' ? v : null
  } catch {
    return memory
  }
}

export const getDecimal = () => storedDecimal() ?? 'point'

export function setDecimal(mode) {
  memory = mode
  try { localStorage.setItem(KEY, mode) } catch {}
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT))
}

/** Runs `fn` when the setting changes, here or in another tab. Returns the unsubscribe function. */
export function onDecimalChange(fn) {
  const fromOtherTab = (e) => { if (e.key === KEY || e.key === null) fn() }
  window.addEventListener(EVENT, fn)
  window.addEventListener('storage', fromOtherTab)
  return () => {
    window.removeEventListener(EVENT, fn)
    window.removeEventListener('storage', fromOtherTab)
  }
}

/** What the browser's preferred language uses. Only a guess, so it suggests and never switches by itself. */
export function browserDecimal(language = globalThis.navigator?.languages?.[0] ?? globalThis.navigator?.language) {
  try {
    const parts = new Intl.NumberFormat(language).formatToParts(1.5)
    return parts.find((p) => p.type === 'decimal')?.value === ',' ? 'comma' : 'point'
  } catch {
    return 'point'
  }
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d*)?$/i // point form, possibly still being typed
const COMMA_GROUPED = /^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/ // 10,000 or 1,500.5
const POINT_GROUPED = /^[-+]?[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/ // 10.000 or 1.500,5

/** Typed text -> point form without thousands separators. Text that is not a number is returned unchanged. */
export function toCanonical(text, mode) {
  const raw = String(text).trim()
  let out
  if (mode === 'comma' && POINT_GROUPED.test(raw)) out = raw.replace(/\./g, '').replace(',', '.')
  else if (mode === 'point' && COMMA_GROUPED.test(raw)) out = raw.replace(/,/g, '')
  else out = raw.replace(',', '.')
  return NUMBER.test(out) ? out : text
}

/** Saved or linked value -> what the input shows. Older values may still carry commas. */
export function toDisplay(value, mode) {
  const raw = String(value ?? '')
  if (mode !== 'comma') return raw
  const plain = COMMA_GROUPED.test(raw) ? raw.replace(/,/g, '') : raw
  return NUMBER.test(plain) ? plain.replace('.', ',') : raw
}

/** A note for text that could be read two ways, such as 50.000. Returns null when the reading is clear. */
export function inputNote(text, mode) {
  const raw = String(text ?? '').trim()
  const m = raw.match(/^([-+]?[1-9]\d{0,2})([.,])(\d{3})$/)
  if (!m) return null
  const [, head, separator, tail] = m
  const asThousands = `${head}${tail}`
  const asDecimal = String(Number(`${head}.${tail}`))
  const shownDecimal = mode === 'comma' ? asDecimal.replace('.', ',') : asDecimal
  const groupSeparator = mode === 'comma' ? '.' : ','
  if (separator === groupSeparator) return `Read "${raw}" as ${asThousands}.\nFor a decimal, type ${shownDecimal}.`
  // the decimal separator followed by three digits ending in 0 is how thousands look elsewhere
  return tail.endsWith('0') ? `Read "${raw}" as ${shownDecimal}.\nFor thousands, type ${asThousands}.` : null
}

/** Applies the setting to an already formatted number, such as "1.50" or "pI 6.79". */
export const dec = (value, mode = getDecimal()) => (mode === 'comma' ? String(value).replace(/(\d)\.(\d)/g, '$1,$2') : String(value))

/** Whole numbers with thousands separators: 1,234 or 1.234. */
export const group = (n, mode = getDecimal()) => n.toLocaleString(mode === 'comma' ? 'de-DE' : 'en-US')
