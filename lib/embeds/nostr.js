import https from 'https'
import WebSocket from 'ws'
import { nip19 } from 'nostr-tools'
import { SimplePool } from 'nostr-tools/pool'
import { parse } from 'nostr-tools/nip27'
import { normalizeURL } from 'nostr-tools/utils'
import { userAgent } from '@/lib/fetch'
import { embedAvatar, embedPicture } from './images'

const NJUMP_URL = 'https://njump.me'
// we ask these relays for every lookup
const READ_RELAYS = [
  'wss://nostr.mom',
  'wss://relay.ditto.pub',
  'wss://nostr.wine',
  'wss://nos.lol'
]
// primal's cache has the most notes, but it only answers lookups by id
const NOTE_CACHE = 'wss://cache2.primal.net/v1'
// nevent, nprofile and naddr links can include relays where the event was seen (relay hints).
// like njump, we ask the first few along with our own relays, because a hint can be out of date
const MAX_RELAY_HINTS = 3
const RELAY_TIMEOUT_MS = 2500
const MAX_PROFILES = 10
const MAX_IMAGES = 4
// relays can send events of any size, so we skip an event with more characters than this.
// otherwise one huge event could fill the cache, the database and the page
const MAX_EVENT_LENGTH = 64 * 1024
// a name is repeated in every mention, so a long one would make a card huge
const MAX_NAME_LENGTH = 50
// the event size is checked before we convert old #[n] mentions, and each one grows from
// a few characters to a whole link, so we limit how many we convert
const MAX_OLD_MENTIONS = 100

const KIND_PROFILE = 0
const KIND_NOTE = 1
const KIND_ARTICLE = 30023
const HEX_ID = /^[0-9a-f]{64}$/

// nostr-tools 2.16 gives up on a relay that doesn't connect in time, but leaves its socket connecting.
// if the relay connects later, the socket stays open where pool.destroy() can't reach it, so we close
// a socket that is still connecting at the pool's timeout. versions 2.25.2 and later do this themselves
const CONNECT_TIMEOUT_MS = Math.max(RELAY_TIMEOUT_MS * 0.8, RELAY_TIMEOUT_MS - 1000) // how the pool derives it from maxWait

// relays and link hints are anyone's servers, and nostr-tools parses and verifies every event before our size check,
// so we use ws, which can refuse compressed messages (they can inflate to many megabytes) and cap each message's bytes.
// the cap counts a whole message's bytes and MAX_EVENT_LENGTH an event's characters: a relay can send one character
// as up to 6 bytes (an escape like \u0026), so the cap leaves room for any event we'd keep
class RelayWebSocket extends WebSocket {
  constructor (url) {
    super(url, {
      perMessageDeflate: false,
      maxPayload: 8 * MAX_EVENT_LENGTH,
      // ws makes its own connection, so it only uses the egress proxy through node's global agent,
      // which follows HTTPS_PROXY when NODE_USE_ENV_PROXY is set, like the built-in WebSocket
      agent: https.globalAgent,
      // Cloudflare in front of some relays refuses a handshake without one
      headers: { 'User-Agent': userAgent() }
    })
    // the pool starts its timer before it creates the socket, so it has given up when this runs
    setTimeout(() => {
      if (this.readyState === WebSocket.CONNECTING) this.close()
    }, CONNECT_TIMEOUT_MS)
  }
}

// one pool for all lookups, so links fetched at the same time share the relay connections.
// relays refuse connections when every link opens its own connection
const pool = new SimplePool({ websocketImplementation: RelayWebSocket })
// how many lookups are running
let fetching = 0

/** decodes a nostr id into the relay filter that finds it, null if the id is invalid */
export function nostrFilter (id) {
  try {
    const { type, data } = nip19.decode(id)
    switch (type) {
      case 'note':
        return { ids: [data] }
      case 'nevent':
        return { ids: [data.id] }
      case 'npub':
        return { kinds: [KIND_PROFILE], authors: [data] }
      case 'nprofile':
        return { kinds: [KIND_PROFILE], authors: [data.pubkey] }
      case 'naddr':
        return { kinds: [data.kind], authors: [data.pubkey], '#d': [data.identifier] }
      default:
        return null
    }
  } catch {
    return null
  }
}

// the first usable relay hints of a nostr id. note and npub ids have none.
// fetchNostr checks the id with nostrFilter first, so decode doesn't throw here
function relayHints (id) {
  const { data } = nip19.decode(id)
  return (data.relays ?? []).filter(isRelayUrl).slice(0, MAX_RELAY_HINTS)
}

// the pool throws on a url it can't normalize, which would fail the whole lookup,
// so we check hints with the same function. we also only connect to secure websockets
function isRelayUrl (url) {
  try {
    return normalizeURL(url).startsWith('wss://')
  } catch {
    return false
  }
}

/** fetches the event of a nostr id and the profiles needed to show it.
 * null if no relay has the event, throws if no relay answered
 */
export async function fetchNostr (id) {
  const filter = nostrFilter(id)
  if (!filter) return null

  fetching++
  try {
    const { events: [event], answered } = await query(filter, relayHints(id))
    if (!event) {
      // if no relay answered, we don't know if the event exists
      if (!answered) throw new Error('no nostr relay answered')
      return null
    }
    if (event.kind === KIND_PROFILE) return { event, profiles: [event] }

    // the profiles of the author and of the people a note mentions, to show their names
    const pubkeys = new Set([event.pubkey])
    if (event.kind === KIND_NOTE) {
      for (const block of parse(noteText(event))) {
        if (block.type === 'reference' && isProfilePointer(block.pointer)) pubkeys.add(block.pointer.pubkey)
      }
    }
    const { events: profiles, answered: profilesAnswered } = await query({ kinds: [KIND_PROFILE], authors: [...pubkeys].slice(0, MAX_PROFILES) })
    // without the profiles the note would be saved with npubs instead of names
    if (!profilesAnswered) throw new Error('no nostr relay answered the profile lookup')
    return { event, profiles }
  } finally {
    // when the last running lookup is done, destroy closes every connection and empties the pool's relay list.
    // this way no connection stays open unused, and a relay that refused the connection is tried again
    // on the next lookup. a relay that timed out is tried again even without destroy.
    // the pool stays usable and connects again when needed.
    // this is a workaround for nostr-tools 2.16, versions 2.24 and later do both by default
    if (--fetching === 0) pool.destroy()
  }
}

// subscribeEose gives this close reason for a relay that sent all it has.
// a relay that refused the lookup or couldn't be reached gives its own reason.
// note: a relay that timed out also gives this reason, so it counts as answered
const ANSWERED_REASON = 'closed automatically on eose'

// queries our relays and the given hints, and returns the newest event of each author and whether any relay answered.
// if a relay answered, an empty result means the relays don't have the event
function query (filter, hints = []) {
  return new Promise(resolve => {
    const newest = new Map()
    // the pool asks each relay once, also when a hint is one of our relays
    const relays = filter.ids ? [NOTE_CACHE, ...READ_RELAYS, ...hints] : [...READ_RELAYS, ...hints]
    pool.subscribeEose(relays, filter, {
      maxWait: RELAY_TIMEOUT_MS,
      onevent (event) {
        if (JSON.stringify(event).length > MAX_EVENT_LENGTH) return

        // an event id has no newer version, the first result is enough
        if (filter.ids) {
          resolve({ events: [event], answered: true })
          return
        }

        const current = newest.get(event.pubkey)
        if (!current || event.created_at > current.created_at) newest.set(event.pubkey, event)
      },
      onclose: reasons => resolve({ events: [...newest.values()], answered: reasons.includes(ANSWERED_REASON) })
    })
  })
}

// old notes mention profiles and events as #[n], the index of a tag (NIP-08).
// we convert them to nostr: references, so they are parsed like the current ones (NIP-27).
// the parser skips nostr:note1 references, so we convert those to nevent too
function noteText ({ content, tags }) {
  let oldMentions = 0
  return content
    .replace(/#\[(\d+)\]/g, (match, index) => {
      const [name, value] = tags[index] ?? []
      if (!HEX_ID.test(value) || ++oldMentions > MAX_OLD_MENTIONS) return match
      if (name === 'p') return `nostr:${nip19.npubEncode(value)}`
      if (name === 'e') return `nostr:${nip19.neventEncode({ id: value })}`
      return match
    })
    .replace(/nostr:(note1[02-9ac-hj-np-z]+)/g, (match, note) => {
      try {
        return `nostr:${nip19.neventEncode({ id: nip19.decode(note).data })}`
      } catch {
        return match
      }
    })
}

// nip27 pointers have no type: event pointers have an id, address pointers an identifier, profile pointers neither
const isProfilePointer = pointer => !('id' in pointer) && !('identifier' in pointer)

/** converts the result of fetchNostr to embed data, null for kinds we don't show */
export function normalizeNostr ({ event, profiles }) {
  const authors = new Map(profiles.map(profile => [profile.pubkey, metadata(profile)]))
  const author = toAuthor(event.pubkey, authors.get(event.pubkey))
  const tag = name => event.tags.find(([t]) => t === name)?.[1] ?? null

  switch (event.kind) {
    case KIND_PROFILE: {
      const about = clean(authors.get(event.pubkey).about) ?? ''
      const { text, media } = content(about, authors)
      return { href: author.href, author, text, media }
    }
    case KIND_NOTE: {
      const { text, media } = content(noteText(event), authors)
      return {
        href: `${NJUMP_URL}/${nip19.neventEncode({ id: event.id, author: event.pubkey })}`,
        createdAt: new Date(event.created_at * 1000).toISOString(),
        author,
        text,
        media
      }
    }
    case KIND_ARTICLE:
      return {
        href: `${NJUMP_URL}/${nip19.naddrEncode({ kind: event.kind, pubkey: event.pubkey, identifier: tag('d') ?? '' })}`,
        createdAt: new Date(event.created_at * 1000).toISOString(),
        author,
        title: tag('title'),
        text: tag('summary') ? [{ text: tag('summary') }] : [],
        media: [embedPicture(tag('image'))].filter(Boolean)
      }
    default:
      return null
  }
}

// profile content is JSON written by the user, it can be invalid
function metadata (profile) {
  try {
    const parsed = JSON.parse(profile.content)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const clean = value => typeof value === 'string' && value.trim() ? value.trim() : null
const short = bech32 => `${bech32.slice(0, 12)}…`

function toAuthor (pubkey, profile = {}) {
  const npub = nip19.npubEncode(pubkey)
  const name = clean(profile.display_name) ?? clean(profile.name) ?? short(npub)
  return {
    // Array.from splits by code points, so the cut never leaves half of an emoji
    name: Array.from(name).slice(0, MAX_NAME_LENGTH).join(''),
    // a profile can claim any nip05, so we show the npub
    handle: short(npub),
    href: `${NJUMP_URL}/${npub}`,
    avatar: embedAvatar(clean(profile.picture))
  }
}

// splits the text of a note or profile into plain text and links, and moves images to media
function content (text, authors) {
  const segments = []
  const media = []
  const push = segment => {
    const last = segments.at(-1)
    if (last && !last.href && !segment.href) last.text += segment.text
    else segments.push(segment)
  }

  for (const block of parse(text)) {
    switch (block.type) {
      case 'text':
        push({ text: block.text })
        break
      case 'image': {
        const image = media.length < MAX_IMAGES ? embedPicture(block.url) : null
        if (image) media.push(image)
        else push({ text: block.url, href: block.url })
        break
      }
      case 'reference':
        push(reference(block.pointer, authors))
        break
      case 'relay':
        // a browser can't open a relay url, so it stays plain text
        push({ text: block.url })
        break
      case 'url':
      case 'video':
      case 'audio':
        push({ text: block.url, href: block.url })
        break
    }
  }

  // trim the blank lines left where images at the end of the text were moved to media
  const last = segments.at(-1)
  if (last && !last.href) last.text = last.text.trimEnd()
  return { text: segments.filter(s => s.text), media }
}

function reference (pointer, authors) {
  if (isProfilePointer(pointer)) {
    const author = toAuthor(pointer.pubkey, authors.get(pointer.pubkey))
    return { text: `@${author.name}`, href: author.href }
  }
  const bech32 = 'id' in pointer
    ? nip19.neventEncode({ id: pointer.id })
    : nip19.naddrEncode({ kind: pointer.kind, pubkey: pointer.pubkey, identifier: pointer.identifier })
  return { text: short(bech32), href: `${NJUMP_URL}/${bech32}` }
}
