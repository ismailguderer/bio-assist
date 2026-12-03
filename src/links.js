/** Share links keep their values in the #fragment, which browsers do not send to the server. */

/** Address of a tool: /base/<id>/#<query>, or #<id>?<query> where tools are addressed by hash. */
export function toolHref(id, query = '', base, pathname) {
  if (base) return `${base}${id}/${query ? `#${query}` : ''}`
  return `${pathname}#${id}${query ? `?${query}` : ''}`
}

/** The tool=…&field=value part of an address, or ''. */
export function linkQuery({ hash }) {
  const h = hash.slice(1)
  if (h.startsWith('tool=')) return h
  const i = h.indexOf('?tool=')
  return i >= 0 ? h.slice(i + 1) : ''
}

/** The address without the shared values. */
export function cleanHref({ pathname, hash }) {
  return pathname + (hash.startsWith('#tool=') ? '' : hash.split('?')[0])
}
