import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { truncateString } from './format.js'

describe('truncateString', () => {
  test('keeps an exact fit unchanged, including an emoji', () => {
    const title = 'StackerNew🌏'
    assert.equal(truncateString(title, 12, ''), title)
  })

  test('keeps a branded manifest title well formed at the 12-unit cut', () => {
    assert.equal(truncateString('StackerNews🌏', 12, ''), 'StackerNews')
    assert.equal(truncateString('StackerNew🌏s', 12, ''), 'StackerNew🌏')
  })

  test('preserves complete code points before the suffix', () => {
    assert.equal(truncateString('東京の夜🌏東京の夜', 9), '東京の夜 ...')
  })

  test('counts blank lines against the territory preview limit', () => {
    const first = 'a'.repeat(120)
    const second = 'b'.repeat(156)
    const desc = [first, second, 'footer'].join('\n\n')
    assert.equal(truncateString(desc, 280), first + ' ...')
  })

  test('includes a paragraph when both the separator and suffix fit', () => {
    assert.equal(truncateString('1234\n\n5678\n\nfooter', 14), '1234\n\n5678 ...')
  })

  test('does not take a repeated sentence break outside the budget', () => {
    assert.equal(truncateString('1234567. Abc. Abcdefg', 16), '1234567. ...')
  })

  test('keeps word breaks and ordinary character cuts', () => {
    assert.equal(truncateString('one two three', 11), 'one two ...')
    assert.equal(truncateString('abcdefghijklmn', 12, ''), 'abcdefghijkl')
  })
})
