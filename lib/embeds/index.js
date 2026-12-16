import { cachedFetcher } from '@/lib/fetch'
import { embedKey, parseEmbedUrl } from '@/lib/url'
import { fetchTweet, normalizeTweet } from './twitter'
import { fetchNostr, normalizeNostr } from './nostr'

/**
 * data of an embed, every provider normalizes to this shape
 * @typedef {Object} EmbedData
 * @property {string} href - link to the original
 * @property {Object} author - name, handle, href, avatar
 * @property {string} [createdAt] - ISO date
 * @property {Object} [replyTo] - who the post replies to
 * @property {string} [title] - title of a nostr article
 * @property {Object[]} text - plain text and links, in order
 * @property {boolean} [truncated] - X only, the text is cut and the rest is on X
 * @property {boolean} [poll] - X only, the tweet has a poll
 * @property {Object[]} media - pictures, a video has its mp4 url and the picture is the poster
 * @property {Object} [preview] - link preview
 * @property {EmbedData} [quote] - quoted post
 */

const PROVIDERS = {
  twitter: { fetch: fetchTweet, normalize: normalizeTweet },
  nostr: { fetch: fetchNostr, normalize: normalizeNostr }
}

/** provider and id of a tweet or nostr link, null for any other url */
export function fetchableEmbed (url) {
  const embed = parseEmbedUrl(url)
  if (!embed || !PROVIDERS[embed.provider]) return null
  return embed
}

// provider data is cached in memory, "not found" too, so we don't ask X or the relays on every view
const providerDataCache = cachedFetcher(async function fetchProviderData ({ provider, id }) {
  return await PROVIDERS[provider].fetch(id)
}, {
  // an entry can be large (a nostr event and up to 10 profiles of up to 64k characters each), so we keep only a few
  maxSize: 50,
  cacheExpiry: 60 * 60 * 1000, // 1 hour
  keyGenerator: embedKey
})

// the cache saves a link only after its fetch is done.
// requests for the same link that come in before that share the running fetch,
// so we don't send the provider the same request many times
const inFlight = new Map()

async function cachedProviderData (embed) {
  const key = embedKey(embed)
  const running = inFlight.get(key)
  if (running) return await running

  const promise = providerDataCache(embed).finally(() => inFlight.delete(key))
  inFlight.set(key, promise)
  return await promise
}

/** the provider data of a tweet or nostr link, as X or the relays return it.
 * null if the post is not found or the url is another kind of link, throws if X or the relays can't be reached
 */
export async function getProviderData (url) {
  const embed = fetchableEmbed(url)
  if (!embed) return null
  return await cachedProviderData(embed)
}

/** converts the provider data of an embed to embed data, null if there is nothing to show */
export function normalizeEmbed ({ provider, id }, providerData) {
  // provider data we can't read is not an outage, retrying won't change it, so we show a plain link
  try {
    return PROVIDERS[provider].normalize(providerData)
  } catch (err) {
    console.error('error reading embed:', provider, id, err)
    return null
  }
}

/** the embed data of a tweet or nostr link, null if the post is not found or the url is another kind of link.
 * throws if X or the relays can't be reached
 */
export async function getEmbedData (url) {
  const embed = fetchableEmbed(url)
  if (!embed) return null

  const providerData = await cachedProviderData(embed)
  if (!providerData) return null

  return normalizeEmbed(embed, providerData)
}
