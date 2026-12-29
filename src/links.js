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

// Long values travel compressed: tool=<id>&z=<deflate, base64url>.
const UNPACKED_MAX = 1_000_000   // a made-up link must not be able to fill the memory

const pipe = (bytes, through) => new Blob([bytes]).stream().pipeThrough(through)

/** The compressed query, or '' when it would be too long to be read again. */
export async function packQuery(query) {
  const q = new URLSearchParams(query)
  const tool = q.get('tool')
  q.delete('tool')
  const plain = q.toString()
  if (plain.length > UNPACKED_MAX) return ''
  const bytes = new Uint8Array(await new Response(pipe(plain, new CompressionStream('deflate-raw'))).arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return new URLSearchParams({ tool, z: btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }).toString()
}

/** The plain query behind a compressed one, or null if it cannot be read. */
export async function unpackQuery(query) {
  try {
    const q = new URLSearchParams(query)
    const binary = atob(q.get('z').replace(/-/g, '+').replace(/_/g, '/'))
    const reader = pipe(Uint8Array.from(binary, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw')).getReader()
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
      if (text.length > UNPACKED_MAX) return null
    }
    const plain = new URLSearchParams(text + decoder.decode())
    plain.delete('tool')
    plain.delete('z')
    return new URLSearchParams([['tool', q.get('tool')], ...plain]).toString()
  } catch {
    return null
  }
}
