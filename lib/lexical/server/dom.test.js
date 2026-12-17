import { describe, test } from 'node:test'
import { expect } from 'expect'
import { parseHTML } from 'linkedom'
import { isBlockDomNode } from 'lexical'

// Lexical's HTML export reads style.display on every element that ends in a line break,
// and linkedom before 0.18.13 returned undefined for it, which failed the whole render
describe('linkedom under Lexical', () => {
  const { document } = parseHTML('<div style="display:inline"></div>')

  test('an unset style.display is an empty string', () => {
    expect(document.createElement('p').style.display).toBe('')
  })

  test("Lexical's isBlockDomNode runs on linkedom elements", () => {
    expect(isBlockDomNode(document.createElement('p'))).toBe(true)
    expect(isBlockDomNode(document.createElement('a'))).toBe(false)
    expect(isBlockDomNode(document.querySelector('div'))).toBe(false)
  })
})
