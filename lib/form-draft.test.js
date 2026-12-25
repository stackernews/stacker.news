import { beforeEach, describe, test } from 'node:test'
import { expect } from 'expect'

import { clearFieldDrafts, fieldDraftKey, getArrayDraftLength } from './form-draft.js'

function createMockLocalStorage () {
  const store = new Map()
  return {
    get length () {
      return store.size
    },
    key (index) {
      return Array.from(store.keys())[index] ?? null
    },
    getItem (key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem (key, value) {
      store.set(key, String(value))
    },
    removeItem (key) {
      store.delete(key)
    },
    clear () {
      store.clear()
    }
  }
}

describe('form-draft', () => {
  beforeEach(() => {
    global.window = { localStorage: createMockLocalStorage() }
  })

  test('computes array draft length for extra poll choices (#3404)', () => {
    window.localStorage.setItem(fieldDraftKey('poll', 'title'), 'Fruit')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[0]'), 'Apple')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[1]'), 'Pear')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[2]'), 'Plum')

    expect(getArrayDraftLength('poll', 'options', { max: 10 })).toBe(3)
  })

  test('handles sparse array drafts, nested object keys, whitespace, and max cap', () => {
    window.localStorage.setItem(fieldDraftKey('poll', 'options[0]'), 'Apple')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[2]'), '   ')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[3]'), 'Date')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[12]'), 'OverMax')
    window.localStorage.setItem(fieldDraftKey('poll', 'optionsExtra[5]'), 'Unrelated')

    expect(getArrayDraftLength('poll', 'options', { max: 10 })).toBe(4)
    expect(getArrayDraftLength(undefined, 'options', { max: 10 })).toBe(0)

    window.localStorage.setItem(fieldDraftKey('discussion', 'forward[2].nym'), 'satoshi')
    expect(getArrayDraftLength('discussion', 'forward', { max: 5 })).toBe(3)
  })

  test('clears all indexed array draft keys on submit even if submitted array is shorter (#3404)', () => {
    window.localStorage.setItem(fieldDraftKey('poll', 'title'), 'Fruit')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[0]'), 'Apple')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[1]'), 'Pear')
    window.localStorage.setItem(fieldDraftKey('poll', 'options[2]'), 'Plum')
    window.localStorage.setItem(fieldDraftKey('poll', 'forward[2].nym'), 'alice')
    window.localStorage.setItem(fieldDraftKey('poll', 'optionsExtra[0]'), 'KeepSamePrefixDifferentField')
    window.localStorage.setItem(fieldDraftKey('discussion', 'options[2]'), 'KeepOtherPrefix')

    clearFieldDrafts('poll', {
      title: 'Fruit',
      options: ['Apple', 'Pear'],
      forward: [{ nym: '', pct: '' }]
    })

    expect(window.localStorage.getItem(fieldDraftKey('poll', 'title'))).toBeNull()
    expect(window.localStorage.getItem(fieldDraftKey('poll', 'options[0]'))).toBeNull()
    expect(window.localStorage.getItem(fieldDraftKey('poll', 'options[1]'))).toBeNull()
    expect(window.localStorage.getItem(fieldDraftKey('poll', 'options[2]'))).toBeNull()
    expect(window.localStorage.getItem(fieldDraftKey('poll', 'forward[2].nym'))).toBeNull()
    expect(window.localStorage.getItem(fieldDraftKey('poll', 'optionsExtra[0]'))).toBe('KeepSamePrefixDifferentField')
    expect(window.localStorage.getItem(fieldDraftKey('discussion', 'options[2]'))).toBe('KeepOtherPrefix')
  })
})
