// Only fixed public image services. No arbitrary site requests or model-supplied URLs.
const MEDIA = 'https://m.stacker.news'
const LIMIT = 4 * 1024 * 1024
const UA = 'SN-SocialPoster/0.14 (https://stacker.news)'
const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const platforms = new Set(['substack', 'medium', 'github', 'youtube', 'twitter', 'x', 'wordpress'])

export async function boundedBody (response, limit) {
  try {
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    if (Number(response.headers.get('content-length')) > limit || !response.body) throw new Error('Response too large or empty')
    const reader = response.body.getReader()
    const chunks = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) throw new Error('Response too large')
        chunks.push(Buffer.from(value))
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    return Buffer.concat(chunks, size)
  } finally {
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {})
  }
}

export function rasterMime (bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

// Before decoding a user avatar, check dimensions as well as compressed size.
export function boundedAvatar (image) {
  if (!image || !Buffer.isBuffer(image.bytes) || image.bytes.length > LIMIT || rasterMime(image.bytes) !== image.mime) return false
  const b = image.bytes
  let width, height
  if (image.mime === 'image/png' && b.length >= 24 && b.toString('ascii', 12, 16) === 'IHDR') {
    width = b.readUInt32BE(16)
    height = b.readUInt32BE(20)
  } else if (image.mime === 'image/jpeg') {
    let i = 2
    while (i + 8 < b.length && b[i] === 255) {
      while (i < b.length && b[i] === 255) i++
      const marker = b[i++]
      if (marker === 0xda || marker === 0xd9 || i + 2 > b.length) break
      const n = b.readUInt16BE(i)
      if (n < 2 || i + n > b.length) break
      if ([0xc0, 0xc1, 0xc2].includes(marker) && n >= 8) {
        height = b.readUInt16BE(i + 3)
        width = b.readUInt16BE(i + 5)
        break
      }
      i += n
    }
  } else if (image.mime === 'image/webp' && b.length >= 30) {
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8X') {
      width = b.readUIntLE(24, 3) + 1
      height = b.readUIntLE(27, 3) + 1
    } else if (chunk === 'VP8L' && b[20] === 0x2f) {
      width = (b.readUInt32LE(21) & 0x3fff) + 1
      height = ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1
    } else if (chunk === 'VP8 ' && b.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
      width = b.readUInt16LE(26) & 0x3fff
      height = b.readUInt16LE(28) & 0x3fff
    }
  }
  return width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 8 * 1024 * 1024
}

export async function downloadRaster (url, { fetcher = fetch, avatar = false } = {}) {
  const u = new URL(url)
  const sn = u.origin === MEDIA && /^\/\d+$/.test(u.pathname)
  const commons = u.origin === 'https://upload.wikimedia.org' && u.pathname.startsWith('/wikipedia/commons/')
  if (u.username || u.password || u.search || u.hash || !(sn || (!avatar && commons))) throw new Error('Unexpected image URL')
  const response = await fetcher(u.href, { redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Accept: 'image/png,image/jpeg,image/webp', 'User-Agent': UA } })
  const bytes = await boundedBody(response, LIMIT)
  const mime = rasterMime(bytes)
  const declared = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  // Avatar URLs sometimes return a different raster MIME than their headers.
  if (!mime || (!avatar && mime !== declared)) throw new Error('Unsupported image or MIME mismatch')
  return { bytes, mime }
}

export async function downloadAvatar (photoId, fetcher = fetch) {
  if (!/^[1-9]\d{0,14}$/.test(String(photoId))) return null
  return downloadRaster(`${MEDIA}/${photoId}`, { fetcher, avatar: true })
}

// Ground the model's requested subject in the title, not in publisher URLs.
function subjectPlan (raw, item, type) {
  const entity = raw?.entity
  const context = raw?.context
  if (typeof entity !== 'string' || typeof context !== 'string' || entity.length > 80 || context.length > 100 || !/^[\p{L}\p{N} ._-]+$/u.test(entity) || !/^[\p{L}\p{N} ._-]+$/u.test(context) || norm(entity).length < 2) return null
  const title = String(item.title || '').replace(/https?:\/\/\S+/gi, '')
  const words = entity.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  if (!new RegExp(`(?:^|[^\\p{L}\\p{N}])${words}(?:$|[^\\p{L}\\p{N}])`, 'iu').test(title)) return null
  // The model must explicitly classify the main subject, not an incidental host.
  if (raw.type !== type) return null
  if (platforms.has(norm(entity)) && !new RegExp(`^${words}(?:$|\\s|:)`, 'iu').test(title.trim())) return null
  return { entity, context }
}

export function logoPlan (raw, item) {
  return subjectPlan(raw, item, 'logo')
}

export function photoPlan (raw, item) {
  return subjectPlan(raw, item, 'photograph')
}

async function wiki (host, params, fetcher) {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ ...params, format: 'json' })}`
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': UA } })
  const result = JSON.parse((await boundedBody(response, 256 * 1024)).toString('utf8'))
  if (result.error) throw new Error('Wikimedia lookup failed')
  return result
}

export function matchEntity (results, plan) {
  const tokens = [...new Set(plan.context.toLowerCase().match(/[a-z0-9]{4,}/g) || [])]
  const matches = results.filter(r => /^Q\d+$/.test(r.id) && [r.label, r.match?.text, ...(r.aliases || [])].some(n => norm(n) === norm(plan.entity)))
    .map(r => ({ r, score: tokens.filter(t => String(r.description || '').toLowerCase().includes(t)).length }))
    .sort((a, b) => b.score - a.score)
  if (!matches[0]?.score || matches[0].score === matches[1]?.score) return null
  return matches[0].r
}

export function reusableLogo (info) {
  const md = info?.extmetadata || {}
  // Restrict automatic use to explicit public-domain / CC0 files without
  // attribution or additional restrictions. Not a trademark clearance check.
  if (!['public domain', 'cc0', 'cc0 1.0'].includes(String(md.LicenseShortName?.value || '').toLowerCase()) || md.AttributionRequired?.value !== 'false' || md.Restrictions?.value || (md.Permission?.value && /restrict|permission required/i.test(md.Permission.value))) return null
  const url = info.thumburl || info.url
  try {
    const u = new URL(url)
    if (u.origin !== 'https://upload.wikimedia.org' || !u.pathname.startsWith('/wikipedia/commons/') || u.search || u.hash || u.username || u.password) return null
    if (!['image/png', 'image/jpeg'].includes(info.thumbmime || info.mime)) return null
    return u.href
  } catch { return null }
}

async function discoverWikimedia (plan, fetcher, property) {
  if (!plan) return null
  const results = await wiki('www.wikidata.org', { action: 'wbsearchentities', search: plan.entity, language: 'en', limit: '8', type: 'item' }, fetcher)
  const match = matchEntity(results.search || [], plan)
  if (!match) return null
  const detail = await wiki('www.wikidata.org', { action: 'wbgetentities', ids: match.id, props: 'claims' }, fetcher)
  const claim = (detail.entities?.[match.id]?.claims?.[property] || []).find(c => c.rank !== 'deprecated' && typeof c.mainsnak?.datavalue?.value === 'string')
  const filename = claim?.mainsnak?.datavalue?.value
  // eslint-disable-next-line no-control-regex -- Intentionally reject control characters.
  if (!filename || filename.length > 200 || /[|\x00-\x1f]/u.test(filename)) return null
  const data = await wiki('commons.wikimedia.org', { action: 'query', titles: `File:${filename}`, prop: 'imageinfo', iiprop: 'url|mime|thumbmime|extmetadata', iiurlwidth: '800' }, fetcher)
  const info = Object.values(data.query?.pages || {})[0]?.imageinfo?.[0]
  // Restrict illustrative photographs to JPEG originals (not SVG artwork).
  if (property === 'P18' && info?.mime !== 'image/jpeg') return null
  const url = reusableLogo(info)
  if (!url) return null
  const image = await downloadRaster(url, { fetcher })
  if (property === 'P18' && !boundedAvatar(image)) return null
  return { ...image, alt: property === 'P18' ? `Illustrative image of ${match.label} (Wikimedia Commons)` : `${match.label} logo` }
}

export function discoverLogo (plan, fetcher = fetch) {
  return discoverWikimedia(plan, fetcher, 'P154')
}

export function discoverPhoto (plan, fetcher = fetch) {
  return discoverWikimedia(plan, fetcher, 'P18')
}
