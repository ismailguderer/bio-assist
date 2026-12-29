import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { toolHref, linkQuery, cleanHref, packQuery, unpackQuery } from './links.js'

const q = 'tool=protein&text=MK'
const at = (url) => new URL(url, 'https://example.org')

test('shared values go after the #, never in the ?query', () => {
  for (const href of [toolHref('protein', q, '/bio-assist/'), toolHref('protein', q, undefined, '/app/')]) {
    assert.equal(at(href).search, '', href)
    assert.equal(linkQuery(at(href)), q, href)
  }
  assert.equal(toolHref('primers', '', '/bio-assist/'), '/bio-assist/primers/')
  assert.equal(toolHref('primers', '', undefined, '/app/'), '/app/#primers')
})

test('values in the ?query are not read', () => {
  assert.equal(linkQuery(at(`/bio-assist/protein/?${q}`)), '')
  assert.equal(linkQuery(at(`/app/?${q}#protein`)), '')
})

test('the address is cleaned after reading', () => {
  assert.equal(cleanHref(at(`/bio-assist/protein/#${q}`)), '/bio-assist/protein/')
  assert.equal(cleanHref(at(`/app/#protein?${q}`)), '/app/#protein')
})

test('a compressed link gives the same values back, and a damaged one gives nothing', async () => {
  const query = new URLSearchParams({ tool: 'ddcq', data: 'Sample\tTarget\tCq\nWT µ_1\tIL6\t24,5\n'.repeat(200), refs: '["GAPDH"]' }).toString()
  const packed = await packQuery(query)
  assert.ok(packed.startsWith('tool=ddcq&z=') && packed.length < query.length / 5)
  assert.equal(await unpackQuery(packed), query)
  assert.equal(await unpackQuery('tool=ddcq&z=not-deflate'), null)
})

test('no compressed link is made that could not be opened', async () => {
  const round = async (fields) => {
    const query = new URLSearchParams({ tool: 'seqtools', ...fields }).toString()
    const packed = await packQuery(query)
    return packed && (await unpackQuery(packed)) === query
  }
  assert.equal(await round({ text: '配'.repeat(100_000) }), true)
  assert.equal(await round({ components: JSON.stringify([{ name: 'é'.repeat(8500), kind: 'fixed', vol: '1' }]) }), true)
  assert.equal(await packQuery(new URLSearchParams({ tool: 'seqtools', text: '配'.repeat(115_000) }).toString()), '')
  // one made by hand
  assert.equal(await unpackQuery(`tool=ddcq&z=${deflateRawSync(`data=${'a'.repeat(1_100_000)}`).toString('base64url')}`), null)
})
