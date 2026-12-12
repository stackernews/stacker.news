import { nip19 } from 'nostr-tools'
import { DEFAULT_CROSSPOSTING_RELAYS } from './nostr'

export function ensureProtocol (value) {
  if (!value) return value
  value = value.trim()
  let url

  try {
    url = new URL(value)
  } catch {
    try {
      url = new URL('http://' + value)
    } catch {
      return value
    }
  }

  // remove trailing slash if new URL() added it
  if (url.href.endsWith('/') && !value.endsWith('/')) {
    return url.href.slice(0, -1)
  }
  return url.href
}

export function isExternal (url) {
  if (url.startsWith('/')) {
    if (!url.startsWith('//')) return false
    // a network-path reference ('//host/path') names its own authority,
    // so the leading slash alone does not make it local
    const origins = [process.env.NEXT_PUBLIC_URL, typeof window !== 'undefined' ? window.location.origin : null]
    for (const origin of origins) {
      if (!origin) continue
      try {
        if (new URL(url, origin).origin === new URL(origin).origin) return false
      } catch {
        // malformed network-path reference: not assumed internal
      }
    }
    return true
  }
  if (url.startsWith(process.env.NEXT_PUBLIC_URL + '/')) return false
  if (typeof window !== 'undefined' && url.startsWith(window.location.origin + '/')) return false
  return true
}

export function isHashLink (url) {
  return url?.startsWith('#')
}

export function isInternalLink (url) {
  return isHashLink(url) || !isExternal(url)
}

const LINK_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'sms:', 'tel:'])
const MEDIA_URL_PROTOCOLS = new Set(['http:', 'https:'])

/**
 * collapses a URL to about:blank unless its scheme is allowed.
 * relative URLs keep their form, scheme is always checked with URL parser.
 * @param {string} url
 * @param {Set<string>} allowedProtocols - default to LINK_URL_PROTOCOLS
 * @returns {string} the original url, or 'about:blank'
 */
export function sanitizeUrl (url, allowedProtocols = LINK_URL_PROTOCOLS) {
  if (!url) return ''
  try {
    const parsed = new URL(url, process.env.NEXT_PUBLIC_URL || 'https://stacker.news')
    if (!allowedProtocols.has(parsed.protocol)) return 'about:blank'
  } catch {
    return 'about:blank'
  }
  return url
}

export function isSafeMediaUrl (url) {
  return !!url && sanitizeUrl(url, MEDIA_URL_PROTOCOLS) !== 'about:blank'
}

export function getLinkAttributes (url, { target, rel } = {}) {
  const internal = isInternalLink(url)
  return {
    target: internal ? '' : (target ?? '_blank'),
    rel: internal ? '' : (rel ?? 'noopener nofollow noreferrer')
  }
}

export function removeTracking (value) {
  if (!value) return value
  const exprs = [
    // twitter URLs
    /^(?<url>https?:\/\/(?:twitter|x)\.com\/(?:#!\/)?(?<user>\w+)\/status(?:es)?\/(?<id>\d+))/
  ]
  for (const expr of exprs) {
    value = expr.exec(value)?.groups.url ?? value
  }
  return value
}

/**
 * parse links like https://stacker.news/items/123456 as #123456
 */

export function isItemPath (pathname) {
  if (!pathname) return false

  const [page, id] = pathname.split('/').filter(part => !!part)
  return page === 'items' && /^[0-9]+$/.test(id)
}

export function parseItemUrl (url) {
  const { pathname, searchParams } = url
  if (!isItemPath(pathname)) return {}

  // ignore empty parts which exist due to pathname starting with '/'
  const parts = pathname.split('/').filter(part => !!part)
  const itemId = parts[1]
  // check for valid item page due to referral links like /items/123456/r/ekzyis
  const itemPages = ['edit', 'ots', 'related']
  const itemPage = itemPages.includes(parts[2]) ? parts[2] : null
  if (itemPage) {
    // parse   https://stacker.news/items/1/related?commentId=2
    // as      #1/related
    // and not #2
    // since commentId will be ignored anyway
    return { itemId, linkText: `#${itemId}/${itemPage}` }
  }
  const commentId = searchParams.get('commentId')
  return { itemId, commentId, linkText: `#${commentId || itemId}` }
}

export function parseInternalLinks (href) {
  const url = new URL(href)
  const internalURL = process.env.NEXT_PUBLIC_URL

  const isInternal = url.origin === internalURL ||
    (typeof window !== 'undefined' && url.origin === window.location.origin)

  if (!isInternal) return {}
  return parseItemUrl(url)
}

export function parseYoutubeStart (t) {
  // https://stackoverflow.com/questions/17379268/youtube-dropped-t-start-time-support-in-direct-url-and-embed-videos
  // https://developers.google.com/youtube/player_parameters#start
  if (!t || !t.match(/^([0-9]+[smh])+$/g)) return t
  let r = 0
  for (const m of t.matchAll(/([0-9]+)([smh])/g)) {
    r += parseInt(m[1]) * Math.pow(60, 'smh'.indexOf(m[2]))
  }
  return r.toString()
}

export function parseEmbedUrl (href) {
  if (!href) return null

  try {
    const twitter = href.match(/^https?:\/\/(?:twitter|x)\.com\/(?:#!\/)?\w+\/status(?:es)?\/(?<id>\d+)/)
    if (twitter?.groups?.id) {
      return {
        provider: 'twitter',
        id: twitter.groups.id
      }
    }

    const { hostname, pathname, searchParams } = new URL(href)

    // nostr prefixes: [npub1, nevent1, nprofile1, note1]
    const nostr = pathname.match(/\/(?<id>(?<type>npub1|nevent1|nprofile1|note1|naddr1)[02-9ac-hj-np-z]+)/)
    if (nostr?.groups?.id) {
      let id = nostr.groups.id
      if (nostr.groups.type === 'npub1') {
        const { data } = nip19.decode(id)
        id = nip19.nprofileEncode({ pubkey: data })
      }
      if (nostr.groups.type === 'note1') {
        const { data } = nip19.decode(id)
        // njump needs relays to embed
        id = nip19.neventEncode({ id: data, relays: DEFAULT_CROSSPOSTING_RELAYS, author: '' })
      }
      return {
        provider: 'nostr',
        id
      }
    }

    // https://wavlake.com/track/c0aaeff8-5a26-49cf-8dad-2b6909e4aed1
    if (hostname.endsWith('wavlake.com') && pathname.startsWith('/track')) {
      return {
        provider: 'wavlake',
        id: pathname.split('/')?.[2]
      }
    }

    if (hostname.endsWith('spotify.com') && (pathname.startsWith('/track') || pathname.startsWith('/episode'))) {
      return {
        provider: 'spotify'
      }
    }

    if (hostname.endsWith('youtube.com')) {
      if (pathname.includes('/watch')) {
        return {
          provider: 'youtube',
          id: searchParams.get('v'),
          meta: {
            href,
            start: parseYoutubeStart(searchParams.get('t'))
          }
        }
      }

      if (pathname.includes('/shorts')) {
        const id = pathname.split('/').slice(-1).join()
        return {
          provider: 'youtube',
          id
        }
      }
    }

    if (hostname.endsWith('youtu.be') && pathname.length > 1) {
      return {
        provider: 'youtube',
        id: pathname.slice(1), // remove leading slash
        meta: {
          href,
          start: parseYoutubeStart(searchParams.get('t'))
        }
      }
    }

    if (hostname.endsWith('rumble.com') && pathname.includes('/embed')) {
      return {
        provider: 'rumble',
        id: null, // not required
        meta: {
          href
        }
      }
    }

    if (hostname.endsWith('peertube.tv') || hostname.endsWith('bitcointv.com')) {
      return {
        provider: 'peertube',
        id: null,
        meta: {
          href: href.replace('/w/', '/videos/embed/')
        }
      }
    }
  } catch (err) {
    console.log('Error parsing embed URL:', href)
  }

  return null
}

export function stripTrailingSlash (uri) {
  return uri.endsWith('/') ? uri.slice(0, -1) : uri
}

export class ResponseAssertError extends Error {
  constructor (res, { message, method } = {}) {
    const urlPart = method ? `${method} ${res.url}` : res.url
    const msgPart = message ?? `${res.status} ${res.statusText}`
    super(`${urlPart}: ${msgPart}`)
    this.name = 'ResponseAssertError'
    this.status = res.status
    this.statusText = res.statusText
    // consume response body to avoid memory leaks
    // see https://github.com/nodejs/node/issues/51162
    res.text().catch(() => {})
  }
}

class ContentTypeAssertError extends ResponseAssertError {
  constructor (res, { method, expected, actual } = {}) {
    const message = `wrong content-type: expected: ${expected}, got: ${actual}`
    super(res, { method, message })
    this.name = 'ContentTypeAssertError'
  }
}

export function assertResponseOk (res, { method } = {}) {
  if (!res.ok) {
    throw new ResponseAssertError(res, { method })
  }
}

export function assertContentTypeJson (res, { method } = {}) {
  const expected = 'application/json'
  const contentType = res.headers.get('content-type') ?? ''
  // Parse the MIME type before parameters (e.g. `;charset=utf-8`) so we never
  // accept content types like `text/application/json` that happen to contain
  // the expected substring.
  const mimeType = contentType.split(';')[0].trim().toLowerCase()
  if (mimeType !== expected) {
    throw new ContentTypeAssertError(res, { method, expected, actual: mimeType || 'none' })
  }
}

export function decodeProxyUrl (imgproxyUrl) {
  const parts = imgproxyUrl.split('/')
  // base64url is not a known encoding in browsers
  // so we need to replace the invalid chars
  const b64Url = parts[parts.length - 1].replace(/-/g, '+').replace(/_/, '/')
  const originalUrl = Buffer.from(b64Url, 'base64').toString('utf-8')
  return originalUrl
}

export function isMisleadingLink (text, href) {
  let misleading = false

  // texts with non-trailing spaces are never urls
  if (/\s/.test(text.trim())) {
    return false
  }

  // numeric texts with periods that have less than 4 elements aren't hosts
  if (/^\d+\.(\d+)(\.\d)?$/.test(text.trim())) {
    return false
  }

  try {
    const hrefUrl = new URL(href)

    try {
      const textUrl = new URL(text)
      // if textUrl.origin has value 'null', it means the text is not trying to be a URL
      if (textUrl.origin !== 'null' && textUrl.origin !== hrefUrl.origin) {
        misleading = true
      }
    } catch {}

    if (/^\s*([\w-]+\.)+\w+/.test(text)) {
      if (new URL(hrefUrl.protocol + text).origin !== hrefUrl.origin) {
        misleading = true
      }
    }
  } catch {}

  return misleading
}

// eslint-disable-next-line
export const URL_REGEXP = /^((https?|ftp):\/\/)?(www.)?(((([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(%[\da-f]{2})|[!\$&'\(\)\*\+,;=]|:)*@)?(((\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])\.(\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])\.(\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])\.(\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5]))|((([a-z]|\d|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(([a-z]|\d|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])*([a-z]|\d|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])))\.)+(([a-z]|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(([a-z]|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])*([a-z]|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])))\.?)(:\d*)?)(\/((([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(%[\da-f]{2})|[!\$&'\(\)\*\+,;=]|:|@)+(\/(([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(%[\da-f]{2})|[!\$&'\(\)\*\+,;=]|:|@)*)*)?)?(\?((([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(%[\da-f]{2})|[!\$&'\(\)\*\+,;=]|:|@)|[\uE000-\uF8FF]|\/|\?)*)?(\#((([a-z]|\d|-|\.|_|~|[\u00A0-\uD7FF\uF900-\uFDCF\uFDF0-\uFFEF])|(%[\da-f]{2})|[!\$&'\(\)\*\+,;=]|:|@)|\/|\?)*)?$/i

// eslint-disable-next-line
export const WS_REGEXP = /^(wss?:\/\/)([0-9]{1,3}(?:\.[0-9]{1,3}){3}|(?=[^\/]{1,254}(?![^\/]))(?:(?=[a-zA-Z0-9-]{1,63}\.)(?:xn--+)?[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*\.)+[a-zA-Z]{2,63})(:([0-9]{1,5}))?(\/[^\s`@#$^&=.?"{}\\]+\/?)*([^\s`@#$^&=?"{}\/\\]+)?(\?[^\s`#$^"{}\\]+)*$/

export const IMGPROXY_URL_REGEXP = new RegExp(`^${process.env.NEXT_PUBLIC_IMGPROXY_URL}.*$`)
export const MEDIA_DOMAIN_REGEXP = new RegExp(`^https?://${process.env.NEXT_PUBLIC_MEDIA_DOMAIN}/.*$`)

// this regex is not a bullet proof way of checking if a url points to an image. to be sure, fetch the url and check the mimetype
export const IMG_URL_REGEXP = /^(https?:\/\/.*\.(?:png|jpg|jpeg|gif))$/

export function isOnionHost (hostname) {
  // Accept v3 onions (and their subdomains), never a substring of another domain.
  return /^(?:[a-z0-9-]+\.)*[a-z2-7]{56}\.onion$/i.test(hostname)
}
