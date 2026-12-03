import test from 'node:test'
import assert from 'node:assert/strict'
import { toolHref, linkQuery, cleanHref } from './links.js'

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
