import { describe, test } from 'node:test'
import { expect } from 'expect'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { toString } from 'mdast-util-to-string'
import { visit } from 'unist-util-visit'
import { fediverseHandleTransform } from './links.js'

// same syntax and mdast extensions $markdownToLexical uses, so the tree under
// test is the tree the editor and the renderer actually get
function parse (markdown) {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()]
  })
  fediverseHandleTransform(tree)
  return tree
}

function links (tree) {
  const found = []
  visit(tree, 'link', node => { found.push(node) })
  return found
}

const handleCases = [
  '@Cointastical@BitcoinHackers.org',
  '!announcements@lemmy.world',
  'follow @alice@example.org for updates',
  '(@alice@example.org)',
  '@alice@example.org.',
  'both @alice@example.org and !news@lemmy.world here',
  '@Alice@Example.ORG',
  '**@alice@example.org**'
]

describe('fediverse handles', () => {
  for (const markdown of handleCases) {
    test(`does not link ${markdown}`, () => {
      const tree = parse(markdown)
      expect(links(tree)).toHaveLength(0)
      expect(toString(tree)).toBe(markdown.replaceAll('*', ''))
    })
  }
})

const emailCases = [
  ['contact@example.org', 'mailto:contact@example.org'],
  ['email me at contact@example.org please', 'mailto:contact@example.org'],
  ['(contact@example.org)', 'mailto:contact@example.org'],
  ['see <alice@example.org> now', 'mailto:alice@example.org'],
  // a sigil ending an email local part does not start a handle
  ['x@alice@example.org', 'mailto:alice@example.org']
]

describe('ordinary email autolinks', () => {
  for (const [markdown, url] of emailCases) {
    test(`still links ${markdown}`, () => {
      const found = links(parse(markdown))
      expect(found).toHaveLength(1)
      expect(found[0].url).toBe(url)
    })
  }
})

describe('explicit links', () => {
  test('a labelled mailto link after an @ keeps its link', () => {
    const found = links(parse('@[write to me](mailto:contact@example.org)'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('mailto:contact@example.org')
    expect(toString(found[0])).toBe('write to me')
  })

  test('a titled mailto link keeps its link', () => {
    const found = links(parse('@[alice@example.org](mailto:alice@example.org "mail")'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('mailto:alice@example.org')
  })

  test('an explicit mailto link with the address as text keeps its link', () => {
    const found = links(parse('@[alice@example.org](mailto:alice@example.org)'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('mailto:alice@example.org')
  })

  test('an angle autolink after an @ keeps its link', () => {
    const found = links(parse('@<alice@example.org>'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('mailto:alice@example.org')
  })

  test('a sigil after a non-ascii letter does not start a handle', () => {
    const found = links(parse('é@alice@example.org'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('mailto:alice@example.org')
  })

  test('an https link with a handle as text keeps its link', () => {
    const found = links(parse('[@alice@example.org](https://example.org/@alice)'))
    expect(found).toHaveLength(1)
    expect(found[0].url).toBe('https://example.org/@alice')
  })
})
