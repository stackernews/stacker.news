import test from 'node:test'
import assert from 'node:assert/strict'
import { isCommentHour, recentComments, prepareCommentSpotlight, prepareScheduledTwitterPost, spotlightMessages } from './socialSpotlight.js'
import { fits, sendTwitterPost } from './socialEditorial.js'

const now = new Date('2026-12-29T16:00:00Z') // 10:00 Central
const env = { SOCIAL_LLM_API_KEY: 'test-key', SOCIAL_LLM_MODEL: 'test-model' }
const quiet = { warn () {} }
const quote = 'The security of the device is not the same as the security of the person using it.'
const comment = { id: 456, text: quote, msats: 310000n, downMsats: 0n, user: { name: 'bob', photoId: 987 }, root: { id: 111, title: 'Wallet recovery' }, parent: { id: 222, text: 'What about the user?' } }
const item = { id: 123, title: 'Another discussion', userName: 'alice', ncomments: 0 }
const message = 'Legacy popular post'
const models = { item: { findMany: async () => [comment] } }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64')
const answer = candidateId => Response.json({ choices: [{ message: { content: JSON.stringify({ candidateId, quote: 'invented', text: 'invented' }) } }] })
const noFetch = () => assert.fail('unexpected fetch')

test('four Central slots per normal day; summer offset and midnight correct', () => {
  for (const day of ['2026-12-29', '2026-07-29']) {
    const offset = day.includes('-12-') ? '-06:00' : '-05:00'
    assert.deepEqual(Array.from({ length: 24 }, (_, h) => h).filter(h => isCommentHour(new Date(`${day}T${String(h).padStart(2, '0')}:00:00${offset}`))), [4, 10, 16, 22])
  }
  assert.equal(isCommentHour(new Date('2026-12-29T10:59:59-06:00')), true)
})
test('query is site-wide, bounded, paid, ranked, and excludes inactive/deleted/NSFW context', async () => {
  await recentComments({
    item: {
      findMany: async q => {
        assert.equal(q.take, 20)
        assert.deepEqual(q.orderBy, [{ ranktop: 'desc' }, { id: 'desc' }])
        assert.deepEqual(q.where.createdAt, { gte: new Date('2026-12-28T16:00:00Z'), lte: now })
        assert.deepEqual(q.where.parentId, { not: null })
        assert.deepEqual(q.where.paidAt, { not: null })
        assert.equal(q.where.deletedAt, null)
        assert.equal(q.where.status, 'ACTIVE')
        assert.equal(q.where.root.is.subs.none.sub.nsfw, true)
        assert.equal(q.where.parent.is.status, 'ACTIVE')
        assert.ok(q.where.Ancestors.none.AncestorItem.OR)
        assert.equal(q.select.user.select.photoId, true)
        assert.equal(q.select.user.select.email, undefined)
        return []
      }
    }
  }, now)
})
test('slot uses independent comment, exact quote, matching avatar and one PPQ request', async () => {
  let calls = 0
  const post = await prepareScheduledTwitterPost({
    models,
    item,
    message,
    env,
    now,
    log: quiet,
    fetcher: async (url, opts) => {
      if (url === 'https://m.stacker.news/987') return new Response(png, { headers: { 'content-type': 'image/png' } })
      assert.equal(url, 'https://api.ppq.ai/v1/chat/completions')
      calls++
      const input = JSON.parse(JSON.parse(opts.body).messages[1].content)
      assert.equal(input.candidates[0].quote, quote)
      assert.equal(input.candidates[0].sats, '310')
      assert.equal(input.comments[0].rootTitle, comment.root.title)
      assert.equal(input.comments[0].parentText, comment.parent.text)
      assert.ok(!opts.body.includes('photoId'))
      assert.ok(!opts.body.includes('test-key'))
      return answer('q1')
    },
    renderCard: async (card, avatar) => {
      assert.equal(card.quote, quote)
      assert.equal(card.author, 'bob')
      assert.deepEqual(avatar.bytes, png)
      return { bytes: png, mime: 'image/png', alt: quote }
    }
  })
  assert.equal(calls, 1)
  assert.equal(post.format, 'comment-spotlight')
  assert.equal(post.message, 'bob weighs in on “Wallet recovery”\n\n310 sats on this comment so far.\n\nhttps://stacker.news/items/456')
  assert.ok(post.fallbackMessage.includes(quote))
  assert.ok(!post.message.includes('/123'))
})
test('no key preserves legacy behavior without DB or PPQ even during comment slots', async () => {
  assert.deepEqual(await prepareScheduledTwitterPost({ item, message, now, env: {}, models: null, fetcher: noFetch }), { message, format: 'original' })
})
test('non-comment slots use existing editorial pipeline', async () => {
  const post = await prepareScheduledTwitterPost({ item, message, now: new Date('2026-12-29T17:00:00Z'), env, models: { item: { findFirst: async ({ where }) => { assert.equal(where.id, item.id); assert.deepEqual(where.paidAt, { not: null }); return item } } }, fetcher: async () => Response.json({ choices: [{ message: { content: '{"text":"alice discusses another topic."}' } }] }), log: quiet })
  assert.equal(post.format, 'editorial')
  assert.ok(post.message.endsWith('/123'))
})
test('empty shortlist, invalid ID and provider errors fall back without second request', async () => {
  for (const rows of [[], [{ ...comment, msats: 0n }], [{ ...comment, downMsats: comment.msats }], [{ ...comment, user: { name: 'anon' } }], [{ ...comment, root: null }]]) {
    assert.deepEqual(await prepareScheduledTwitterPost({ item, message, now, env, models: { item: { findMany: async () => rows } }, fetcher: noFetch, log: quiet }), { message, format: 'original' })
  }
  for (const response of [() => answer('invented'), () => answer(null), () => { throw Error('network') }]) {
    let calls = 0
    const result = await prepareScheduledTwitterPost({ item, message, now, env, models, fetcher: async () => { calls++; return response() }, renderCard: () => assert.fail('invalid candidate'), log: quiet })
    assert.equal(calls, 1)
    assert.deepEqual(result, { message, format: 'original' })
  }
})
test('render failure preserves exact text spotlight, and upload failure uses same text', async () => {
  const args = { models, now, env, log: quiet, fetcher: async url => url.includes('m.stacker.news') ? new Response('bad', { status: 404 }) : answer('q1') }
  const fallback = await prepareCommentSpotlight({ ...args, renderCard: async (card, avatar) => { assert.equal(avatar, null); throw Error('renderer') } })
  assert.equal(fallback.format, 'comment-spotlight-text')
  assert.ok(fallback.message.includes(quote))
  const card = await prepareCommentSpotlight({ ...args, renderCard: async () => ({ bytes: png, mime: 'image/png' }) })
  const tweets = []
  await sendTwitterPost({ v1: { uploadMedia: async () => { throw Error('upload') } }, v2: { tweet: async text => tweets.push(text) } }, card, quiet)
  assert.deepEqual(tweets, [fallback.message])
})
test('unsafe or long root titles use a generic caption, exact quote and one canonical link', () => {
  const card = { author: 'bob', quote, sats: '1234' }
  for (const title of ['https://example.com', 'A #tag', 'Hello @bob', 'x'.repeat(300), 'example.com news']) {
    const p = spotlightMessages(card, { ...comment, root: { title } })
    assert.equal(p.message, 'bob weighs in on Stacker News.\n\n1,234 sats on this comment so far.\n\nhttps://stacker.news/items/456')
    for (const text of Object.values(p)) assert.equal(fits(text.split('\n\nhttps://')[0]), true)
  }
})
test('repeat spotlight allowed: no persistence or history needed', async () => {
  const args = { models, now, env, log: quiet, fetcher: async url => url.includes('m.stacker.news') ? new Response('bad', { status: 404 }) : answer('q1'), renderCard: async () => ({ bytes: png, mime: 'image/png' }) }
  assert.deepEqual(await prepareCommentSpotlight(args), await prepareCommentSpotlight(args))
})
