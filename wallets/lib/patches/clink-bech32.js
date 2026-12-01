import { bech32, hex } from '@scure/base'

const CLINK_MAX_BECH32_SIZE = 5000
const CLINK_BECH32_REGEXP = /^(noffer|ndebit)1[02-9ac-hj-np-z]+$/
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

export function clinkDecodeBech32 (str) {
  if (typeof str !== 'string' || !CLINK_BECH32_REGEXP.test(str)) {
    throw new Error('Invalid CLINK bech32')
  }
  const { prefix: type, words } = bech32.decode(str, CLINK_MAX_BECH32_SIZE)
  const bytes = bech32.fromWords(words)
  const elements = extractElements(bytes)
  let data
  switch (type) {
    case 'ndebit':
      data = toNDebit(elements)
      break
    case 'noffer':
      data = toNOffer(elements)
      break
  }
  return { type, data }
}

function extractElements (bytes) {
  const elements = new Map()
  let i = 0
  while (i < bytes.length) {
    if (i + 2 > bytes.length) {
      throw new Error('truncated TLV header')
    }

    const tag = bytes[i]
    const len = bytes[i + 1]

    if (typeof len !== 'number' || !Number.isFinite(len) || len < 0 || len > 255) {
      throw new Error('invalid length')
    }
    if (i + 2 + len > bytes.length) {
      throw new Error('tried to read past end of buffer')
    }

    const val = bytes.slice(i + 2, i + 2 + len)
    i += 2 + len

    // we only need the first occurrence of each tag as we
    // do not process currency (5)
    if (!elements.has(tag)) {
      elements.set(tag, val)
    }
  }
  return elements
}

function getElementBytes (elements, tag, tagname, size = -1) {
  if (!elements.has(tag)) {
    throw new Error(`Missing required element ${tagname}(${tag})`)
  }
  const bytes = elements.get(tag)
  if (size !== -1 && bytes.length !== size) {
    throw new Error(`invalid size for ${tagname}(${tag})`)
  }
  return bytes
}

function getElementUTF8 (elements, tag, tagname) {
  const bytes = getElementBytes(elements, tag, tagname, -1)
  try {
    return utf8Decoder.decode(bytes)
  } catch {
    throw new Error(`failed to decode ${tagname}(${tag})`)
  }
}

function getElementHex (elements, tag, tagname, size = -1) {
  const bytes = getElementBytes(elements, tag, tagname, size)
  try {
    return hex.encode(bytes)
  } catch {
    throw new Error(`failed to encode ${tagname}(${tag})`)
  }
}

function extractPubkeyAndRelay (elements) {
  return {
    pubkey: getElementHex(elements, 0, 'pubkey', 32),
    relay: getElementUTF8(elements, 1, 'relay')
  }
}

function toNDebit (elements) {
  const { pubkey, relay } = extractPubkeyAndRelay(elements)
  let pointer
  if (elements.has(2)) {
    pointer = getElementUTF8(elements, 2, 'pointer')
  }
  let k1
  if (elements.has(3)) {
    k1 = getElementHex(elements, 3, 'k1', 32)
  }
  return { pubkey, relay, pointer, k1 }
}

function toNOffer (elements) {
  const { pubkey, relay } = extractPubkeyAndRelay(elements)
  const offer = getElementUTF8(elements, 2, 'offer')
  const priceType = getElementBytes(elements, 3, 'priceType', 1)[0] // strict: only accept 1 byte, no trailing data
  let price
  if (elements.has(4)) {
    const priceBytes = getElementBytes(elements, 4, 'price', -1)
    if (priceBytes.length > 4) {
      // strict: no more than 4 bytes (but accept less, including 0)
      throw new Error('price can at most be 4 bytes')
    } else if (priceBytes.length === 0) {
      // strict: this would upstream return NaN, we error out
      throw new Error('price cannot be 0 bytes')
    } else {
      price = priceBytes.reduce((n, b) => n * 256 + b, 0)
    }
  }
  return { pubkey, relay, offer, priceType, price }
}
