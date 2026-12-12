import { describe, test } from 'node:test'
import { expect } from 'expect'

import { ensureB64, hexToB64 } from './format.js'

describe('hexToB64', () => {
  test('converts even-length hex to base64', () => {
    expect(hexToB64('deadbeef')).toBe('3q2+7w==')
    expect(hexToB64('ab')).toBe('qw==')
    expect(Buffer.from(hexToB64('deadbeef'), 'base64').toString('hex')).toBe('deadbeef')
  })

  test('rejects odd-length hex instead of silently truncating (issue #3335)', () => {
    expect(() => hexToB64('abc')).toThrow()
    expect(() => hexToB64('deadbeef0')).toThrow()
  })
})

describe('ensureB64', () => {
  test('even-length hex is interpreted as hex', () => {
    expect(ensureB64('ABCD')).toBe(hexToB64('ABCD'))
    expect(ensureB64('ab')).toBe('qw==')
    expect(Buffer.from(ensureB64('deadbeef'), 'base64').toString('hex')).toBe('deadbeef')
  })

  test('odd-length hex-looking strings are treated as base64, not truncated hex', () => {
    // issue #3335: these used to normalize to hexToB64('ab') ('qw=='),
    // silently dropping the final nibble; now they take the base64 path
    expect(ensureB64('ab0')).toBe('ab0=')
    expect(ensureB64('ab1')).toBe('ab1=')
    expect(ensureB64('abc')).toBe('abc=')
    expect(ensureB64('ab0')).not.toBe(ensureB64('ab1'))
  })

  test('odd-length strings that are not valid base64 in any reading throw', () => {
    // length 4k+1 pads to a single data char in the last group, which is
    // neither {2}== nor {3}=, so it is neither hex (odd) nor base64
    expect(() => ensureB64('a')).toThrow()
    expect(() => ensureB64('deadbeef0')).toThrow()
    expect(() => ensureB64('deadbeefa')).toThrow()
  })

  test('standard and url-safe base64 still pass through', () => {
    expect(ensureB64('qw==')).toBe('qw==')
    expect(ensureB64('AQID-_8=')).toBe('AQID+/8=')
  })
})
