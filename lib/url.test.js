import { describe, test } from 'node:test'
import { expect } from 'expect'

import { parseInternalLinks, isMisleadingLink, parseEmbedUrl, isExternal, getLinkAttributes } from './url.js'

const internalLinkCases = [
  ['https://stacker.news/items/123', '#123'],
  ['https://stacker.news/items/123/related', '#123/related'],
  // invalid links should not be parsed so user can spot error
  ['https://stacker.news/items/123foobar', undefined],
  // Invalid origin should not be parsed so no malicious links
  ['https://example.com/items/123', undefined],
  // parse referral links
  ['https://stacker.news/items/123/r/ekzyis', '#123'],
  // use comment id if available
  ['https://stacker.news/items/123?commentId=456', '#456'],
  // comment id + referral link
  ['https://stacker.news/items/123/r/ekzyis?commentId=456', '#456'],
  // multiple params
  ['https://stacker.news/items/123?commentId=456&parentId=789', '#456']
]

describe('internal links', () => {
  for (const [href, expected] of internalLinkCases) {
    test(`parses ${href} as ${expected}`, () => {
      process.env.NEXT_PUBLIC_URL = 'https://stacker.news'
      const { linkText: actual } = parseInternalLinks(href)
      expect(actual).toBe(expected)
    })
  }
})

const misleadingLinkCases = [
  // if text is the same as the link, it's not misleading
  ['https://stacker.news/items/1234', 'https://stacker.news/items/1234', false],
  // same origin is not misleading
  ['https://stacker.news/items/1235', 'https://stacker.news/items/1234', false],
  ['www.google.com', 'https://www.google.com', false],
  ['stacker.news', 'https://stacker.news', false],
  // if text is obviously not a link, it's not misleading
  ['innocent text', 'https://stacker.news/items/1234', false],
  ['innocenttext', 'https://stacker.news/items/1234', false],
  // if text might be a link to a different origin, it's misleading
  ['innocent.text', 'https://stacker.news/items/1234', true],
  ['https://google.com', 'https://bing.com', true],
  ['www.google.com', 'https://bing.com', true],
  ['s-tacker.news', 'https://snacker.news', true],
  // don't catch edge cases with spaces
  ['11.1 percent', 'https://example.com', false],
  ['for 11.1 percent', 'https://example.com', false],
  ['v11.1', 'https://example.com', false],
  // don't catch numeric-only, except for IP addresses
  ['11.1', 'https://example.com', false],
  ['11.1.0', 'https://example.com', false],
  ['11.1.0.0', 'https://example.com', true]
]

describe('misleading links', () => {
  for (const [text, href, expected] of misleadingLinkCases) {
    test(`identifies [${text}](${href}) as misleading: ${expected}`, () => {
      const actual = isMisleadingLink(text, href)
      expect(actual).toBe(expected)
    })
  }
})

const nostrEmbedUrlCases = [
  ['https://njump.me/nprofile1qqsfy7f8d0lms08wxw2xu4jvxcq2x2zqy6dgypksrh05p3jr9w4qhjc2xjd74', true],
  ['https://yakihonne.com/note/nevent1qgsfy7f8d0lms08wxw2xu4jvxcq2x2zqy6dgypksrh05p3jr9w4qhjcppemhxue69uhkummn9ekx7mp0qy2hwumn8ghj7un9d3shjtnyv9kh2uewd9hj7qpqa56frq6ljgdeh85rntn50yv3c9u5ffkd26nzs698h9xuljtezljs98kq07', true],
  ['https://npub1nsyte9neefm3jle7dg5gw6mhchxyk75a6f5dng70l4l3a2mx0nashqv2jk.nsite.lol/', false],
  ['https://njump.me/nevent1qgsfy7f8d0lms08wxw2xu4jvxcq2x2zqy6dgypksrh05p3jr9w4qhjcppemhxue69uhkummn9ekx7mp0qy2hwumn8ghj7un9d3shjtnyv9kh2uewd9hj7qpqa56frq6ljgdeh85rntn50yv3c9u5ffkd26nzs698h9xuljtezljs98kq07', true],
  ['https://primal.net/p/npub1jfujw6llhq7wuvu5detycdsq5v5yqf56sgrdq8wlgrryx2a2p09svwm0gx', true]
]

describe('embed nostr links', () => {
  for (const [url, expectedEmbed] of nostrEmbedUrlCases) {
    test(`identifies ${url} as embed ${expectedEmbed}`, () => {
      const actual = parseEmbedUrl(url)
      if (expectedEmbed) {
        expect(actual).toMatchObject({ provider: 'nostr' })
      } else {
        expect(actual).toBeNull()
      }
    })
  }
})

const externalLinkCases = [
  // ordinary root-relative paths stay internal
  ['/items/123', false],
  ['/wallet', false],
  // absolute same-origin stays internal, off-origin stays external
  ['https://stacker.news/items/123', false],
  ['https://example.com/items/123', true],
  // network-path references name their own authority
  ['//example.com/items/123', true],
  // same-origin network-path reference stays internal
  ['//stacker.news/items/123', false],
  // a different port is off-origin
  ['//stacker.news:8443/items/123', true],
  // a different host is off-origin, even when it contains the origin
  ['//stacker.news.example.com/items/123', true],
  // userinfo does not make the origin match (host here is example.com)
  ['//stacker.news@example.com/items/123', true],
  // malformed network-path references are not assumed internal
  ['//', true],
  ['///items/123', true]
]

describe('external links', () => {
  test('env origin is set for these cases', () => {
    process.env.NEXT_PUBLIC_URL = 'https://stacker.news'
    expect(process.env.NEXT_PUBLIC_URL).toBe('https://stacker.news')
  })

  for (const [url, expected] of externalLinkCases) {
    test(`isExternal(${url}) === ${expected}`, () => {
      process.env.NEXT_PUBLIC_URL = 'https://stacker.news'
      const actual = isExternal(url)
      expect(actual).toBe(expected)
    })
  }

  test('getLinkAttributes marks off-origin network-path references external', () => {
    process.env.NEXT_PUBLIC_URL = 'https://stacker.news'
    expect(getLinkAttributes('//example.com/items/123')).toEqual({ target: '_blank', rel: 'noopener nofollow noreferrer' })
  })

  test('getLinkAttributes keeps same-origin network-path references internal', () => {
    process.env.NEXT_PUBLIC_URL = 'https://stacker.news'
    expect(getLinkAttributes('//stacker.news/items/123')).toEqual({ target: '', rel: '' })
  })
})
