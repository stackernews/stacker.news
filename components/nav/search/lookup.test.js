import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { queryParts } from '@/lib/search'
import { toLookup } from './lookup.js'

describe('search phrase completion', () => {
  function checkPhrase (text, token) {
    const start = text.indexOf(token)
    const lookup = toLookup(text, start + 2)
    assert.ok(queryParts(text).quotes.some(phrase => phrase.includes(token)))
    assert.equal(lookup.mode, 'search')
    assert.equal(lookup.text, text)
  }

  test('leaves a quoted username in the query', () => {
    checkPhrase('"hello @alice today"', '@alice')
  })

  test('leaves a territory in a Japanese quoted phrase', () => {
    checkPhrase('「旅の ~tokyo 記録」', '~tokyo')
  })

  test('supports a phrase with curly quotes after a different scope', () => {
    checkPhrase('~photos “hello @alice today”', '@alice')
  })

  test('uses the caret position for two occurrences of the same token', () => {
    const text = '"first @alice here" and @alice now'
    checkPhrase(text, '@alice')
    const outside = toLookup(text, text.lastIndexOf('@alice') + 2)
    assert.equal(outside.mode, 'name')
    assert.equal(outside.type, 'user')
    assert.equal(outside.name, 'alice')
  })

  test('keeps territory completion outside the second phrase', () => {
    const text = '"one" and 「two」 ~tokyo'
    const lookup = toLookup(text, text.length)
    assert.equal(lookup.mode, 'name')
    assert.equal(lookup.type, 'sub')
    assert.equal(lookup.name, 'tokyo')
  })

  test('keeps bare prefixes and unfinished phrases consistent with the parser', () => {
    for (const text of ['~', '@', '"hello @ali']) {
      assert.equal(toLookup(text, text.length).mode, 'name')
    }
  })

  test('keeps empty and unquoted text modes', () => {
    assert.equal(toLookup('', 0).mode, 'browse')
    assert.equal(toLookup('hello', 5).mode, 'search')
  })
})
