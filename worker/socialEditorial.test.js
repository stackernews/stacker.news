import test from 'node:test'
import assert from 'node:assert/strict'
import { candidates, fits, formatEditorial, originalImage, downloadOriginal, prepareTwitterPost, sendTwitterPost } from './socialEditorial.js'

const item = { id: 123, title: 'Wallet update', text: 'A discussion about wallet recovery.', userName: 'alice', ncomments: 2 }
const comment = { id: 456, user: { name: 'bob' }, text: 'The security of the device is not the same as the security of the person using it.', msats: 500000n, downMsats: 0n }
const original = 'Legacy message'
const env = { SOCIAL_LLM_API_KEY: 'test-key', SOCIAL_LLM_MODEL: 'test-model' }
const quiet = { warn () {} }
const models = { item: { findFirst: async () => ({ id: 123 }), findMany: async () => [comment] } }
const answer = (text = 'alice discusses the tradeoffs of wallet recovery.', candidateId = null) => Response.json({ choices: [{ message: { content: JSON.stringify({ text, candidateId }) } }] })
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64')
const attached = { ...item, text: '![wallet](https://m.stacker.news/12345)' }
const imageResponse = () => new Response(png, { headers: { 'content-type': 'image/png' } })

test('no key means no DB or network calls, exact legacy text', async () => {
  assert.deepEqual(await prepareTwitterPost({ item, message: original, env: {}, models: null, fetcher: () => assert.fail('fetch') }), { message: original, format: 'original' })
})
test('ineligible post never sent to provider', async () => {
  const m = { item: { findFirst: async ({ where }) => { assert.equal(where.subs.none.sub.nsfw, true); return null } } }
  assert.equal((await prepareTwitterPost({ item, message: original, env, models: m, fetcher: () => assert.fail('fetch') })).message, original)
})
test('exact excerpts retain community signals, exclude invalid and anonymous comments', () => {
  const options = candidates([comment, { ...comment, id: 2, downMsats: 500001n }, { ...comment, id: 3, user: { name: 'anon' } }, { ...comment, id: 4, text: '> ' + comment.text }])
  assert.equal(options.length, 1)
  assert.equal(options[0].quote, comment.text)
  assert.equal(options[0].sats, '500')
  assert.equal(options[0].rank, 1)
})
test('reject or fall back on invalid author, URLs, mentions, excessive text or unknown quote', () => {
  const options = candidates([comment])
  for (const text of ['Someone says this.', 'alice shares https://example.com', 'alice shares example.com', 'alice tags @bob', 'alice ' + 'x'.repeat(300), null]) assert.equal(formatEditorial(item, { text }, options), null)
  const formatted = formatEditorial(item, { text: 'alice discusses wallets.', candidateId: 'invented', quote: 'invented' }, options)
  assert.equal(formatted.format, 'editorial')
  assert.equal(formatted.message, 'alice discusses wallets.\n\nhttps://stacker.news/items/123')
})
test('quote integrity and character budget; too-long hybrid becomes editorial', () => {
  const options = candidates([comment])
  const p = formatEditorial(item, { text: 'alice discusses wallets.', candidateId: options[0].id }, options)
  assert.equal(p.format, 'hybrid')
  assert.ok(p.message.includes(comment.text))
  assert.equal(formatEditorial(item, { text: 'alice ' + 'x'.repeat(235), candidateId: options[0].id }, options).format, 'editorial')
  assert.equal(fits('x'.repeat(255)), true)
  assert.equal(fits('x'.repeat(256)), false)
  assert.equal(fits('é'.repeat(128)), false)
})
test('one PPQ request; only bounded public fields and shortlist, no secrets in payload', async () => {
  let calls = 0
  const result = await prepareTwitterPost({ item, message: original, env, models, log: quiet, fetcher: async (url, opts) => {
    calls++
    assert.equal(url, 'https://api.ppq.ai/v1/chat/completions')
    assert.equal(opts.redirect, 'error')
    const payload = JSON.parse(opts.body)
    assert.equal(payload.model, 'test-model')
    const source = JSON.parse(payload.messages[1].content)
    assert.equal(source.author, 'alice')
    assert.equal(source.candidates[0].sats, '500')
    assert.ok(!opts.body.includes('test-key'))
    return answer(undefined, source.candidates[0].id)
  } })
  assert.equal(calls, 1)
  assert.equal(result.format, 'hybrid')
})
test('failed or malformed PPQ response preserves original', async () => {
  for (const fetcher of [async () => { throw Error('network') }, async () => new Response('bad', { status: 503 }), async () => Response.json({}), async () => answer('bad')]) {
    assert.equal((await prepareTwitterPost({ item, message: original, env, models, log: quiet, fetcher })).message, original)
  }
})
test('original images only, never fetch linked publisher logos or arbitrary hosts', async () => {
  assert.equal(originalImage(attached), 'https://m.stacker.news/12345')
  for (const url of ['https://example.substack.com/post', 'https://m.stacker.news.evil.test/123', 'https://m.stacker.news/123?url=other', 'https://user@m.stacker.news/123', 'http://m.stacker.news/123', 'https://127.0.0.1/123']) {
    assert.equal(originalImage({ ...item, url, text: `![x](${url})` }), null)
  }
  assert.equal(await downloadOriginal(item, () => assert.fail('unexpected network')), null)
})
test('native image download requires matching raster signature, bounded response and no redirects', async () => {
  const img = await downloadOriginal(attached, async (url, opts) => { assert.equal(opts.redirect, 'error'); assert.equal(url, 'https://m.stacker.news/12345'); return imageResponse() })
  assert.equal(img.mime, 'image/png')
  assert.deepEqual(img.bytes, png)
  await assert.rejects(downloadOriginal(attached, async () => new Response('<svg/>', { headers: { 'content-type': 'image/png' } })), /MIME/)
  await assert.rejects(downloadOriginal(attached, async () => new Response(png, { headers: { 'content-type': 'image/jpeg' } })), /MIME/)
  await assert.rejects(downloadOriginal(attached, async () => new Response(Buffer.alloc(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/png' } })), /too large/)
})
test('original images beat quote selection; failed image falls back to text', async () => {
  const m = { item: { findFirst: models.item.findFirst, findMany: () => assert.fail('image should skip comments') } }
  const post = await prepareTwitterPost({ item: attached, message: original, env, models: m, log: quiet, fetcher: async url => url.includes('m.stacker.news') ? imageResponse() : answer() })
  assert.equal(post.format, 'image')
  assert.equal(post.image.mime, 'image/png')
  const fallback = await prepareTwitterPost({ item: attached, message: original, env, models, log: quiet, fetcher: async url => url.includes('m.stacker.news') ? new Response('bad') : answer() })
  assert.equal(fallback.format, 'editorial')
  assert.equal(fallback.image, undefined)
})
test('image upload uses existing client and falls back to exactly one text tweet on upload failure', async () => {
  const calls = []
  const client = { v1: { uploadMedia: async (bytes, opts) => { calls.push(['upload', bytes, opts]); return '42' } }, v2: { tweet: async (...args) => calls.push(['tweet', ...args]) } }
  const post = { message: 'hello', image: { bytes: png, mime: 'image/png' } }
  await sendTwitterPost(client, post, quiet)
  assert.deepEqual(calls, [['upload', png, { mimeType: 'image/png' }], ['tweet', 'hello', { media: { media_ids: ['42'] } }]])
  calls.length = 0
  client.v1.uploadMedia = async () => { throw Error('upload rejected') }
  await sendTwitterPost(client, post, quiet)
  assert.deepEqual(calls, [['tweet', 'hello']])
})
test('ambiguous tweet failure never retries', async () => {
  let calls = 0
  const client = { v2: { tweet: async () => { calls++; throw Error('timeout') } } }
  await assert.rejects(sendTwitterPost(client, { message: 'hello' }, quiet), /timeout/)
  assert.equal(calls, 1)
})
