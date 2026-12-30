import test from 'node:test'
import assert from 'node:assert/strict'
import { isCommentHour, isBonusCommentHour, recentComments, prepareCommentSpotlight, prepareScheduledTwitterPost, publishScheduledTwitterPosts, rememberPublishedSpotlight, spotlightMessages } from './socialSpotlight.js'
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
      const prompt = JSON.parse(opts.body).messages[0].content
      assert.match(prompt, /Choose the best acceptable excerpt/)
      assert.match(prompt, /controversial or startling claims/)
      assert.match(prompt, /Downzaps are a moderation signal/)
      assert.match(prompt, /Do not maximize outrage/)
      assert.match(prompt, /Return null only when every candidate is genuinely unsuitable/)
      assert.match(prompt, /Never create, shorten or rewrite a quote/)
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
  assert.equal(post.message, 'bob weighs in on “Wallet recovery”\n\n⚡310 sats zapped\n\nhttps://stacker.news/items/456')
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
  for (const rows of [[], [{ ...comment, msats: 0n }], [{ ...comment, downMsats: comment.msats }], [{ ...comment, downMsats: comment.msats + 1n }], [{ ...comment, user: { name: 'anon' } }], [{ ...comment, root: null }]]) {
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
    const p = spotlightMessages(card, { ...comment, msats: 1234000n, root: { title } })
    assert.equal(p.message, 'bob weighs in on Stacker News.\n\n⚡1,234 sats zapped\n\nhttps://stacker.news/items/456')
    for (const text of Object.values(p)) assert.equal(fits(text.split('\n\nhttps://')[0]), true)
  }
})
test('preparing a spotlight alone does not start the cooldown', async () => {
  const args = { models, now, env, log: quiet, fetcher: async url => url.includes('m.stacker.news') ? new Response('bad', { status: 404 }) : answer('q1'), renderCard: async () => ({ bytes: png, mime: 'image/png' }) }
  assert.deepEqual(await prepareCommentSpotlight(args), await prepareCommentSpotlight(args))
})

// Bonus slots do not replace the original hourly post or alter the Nostr job.
const bonusNow = new Date('2026-12-29T13:00:00Z') // 07:00 Central
function bonusFixture ({ selection = 'q1', rejectTweet = 0, rejectRender = false, config = env, date = bonusNow } = {}) {
  const calls = []; const tweets = []; const warnings = []
  const client = {
    v1: { uploadMedia: async () => 'media-id' },
    v2: {
      tweet: async (text, options) => {
        tweets.push({ text, options })
        if (tweets.length === rejectTweet) throw Error('ambiguous tweet failure')
      }
    }
  }
  const args = {
    item,
    message,
    now: date,
    env: config,
    cooldown: new Map(),
    models: { item: { findFirst: async () => item, findMany: async () => [comment] } },
    log: { log () {}, warn: m => warnings.push(m) },
    fetcher: async (url, opts) => {
      if (url === 'https://m.stacker.news/987') return new Response(png, { headers: { 'content-type': 'image/png' } })
      assert.equal(url, 'https://api.ppq.ai/v1/chat/completions')
      const source = JSON.parse(JSON.parse(opts.body).messages[1].content)
      const primary = Object.hasOwn(source, 'author')
      calls.push(primary ? 'primary' : 'bonus')
      return primary ? Response.json({ choices: [{ message: { content: '{"text":"alice discusses another topic."}' } }] }) : answer(selection)
    },
    renderCard: async () => {
      if (rejectRender) throw Error('render failure')
      return { bytes: png, mime: 'image/png' }
    }
  }
  return { client, args, calls, tweets, warnings }
}
test('four additional Central slots without replacing primary slots, in either offset', () => {
  for (const [day, offset] of [['2026-12-29', '-06:00'], ['2026-07-29', '-05:00']]) {
    const hours = Array.from({ length: 24 }, (_, h) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00${offset}`))
    assert.deepEqual(hours.flatMap((d, h) => isBonusCommentHour(d) ? [h] : []), [1, 7, 13, 19])
    assert.equal(hours.filter(d => isCommentHour(d) || isBonusCommentHour(d)).length, 8)
    assert.ok(hours.every(d => !(isCommentHour(d) && isBonusCommentHour(d))))
  }
})
test('bonus hour sends primary first, then selected quote card; two provider calls', async () => {
  const f = bonusFixture()
  await publishScheduledTwitterPosts(f.client, f.args)
  assert.deepEqual(f.calls, ['primary', 'bonus'])
  assert.equal(f.tweets.length, 2)
  assert.ok(f.tweets[0].text.endsWith('/123'))
  assert.ok(f.tweets[1].text.endsWith('/456'))
  assert.deepEqual(f.tweets[1].options, { media: { media_ids: ['media-id'] } })
})
test('bonus null, unknown ID or render failure skips extra publication', async () => {
  for (const options of [{ selection: null }, { selection: 'unknown' }, { rejectRender: true }]) {
    const f = bonusFixture(options)
    await publishScheduledTwitterPosts(f.client, f.args)
    assert.deepEqual(f.calls, ['primary', 'bonus'])
    assert.equal(f.tweets.length, 1)
  }
})
test('no API key means no bonus call or post; non-bonus slot has one call', async () => {
  const disabled = bonusFixture({ config: {} })
  await publishScheduledTwitterPosts(disabled.client, { ...disabled.args, models: null, fetcher: noFetch })
  assert.deepEqual(disabled.tweets, [{ text: message, options: undefined }])
  assert.deepEqual(disabled.calls, [])
  const ordinary = bonusFixture({ date: new Date('2026-12-29T17:00:00Z') })
  await publishScheduledTwitterPosts(ordinary.client, ordinary.args)
  assert.deepEqual(ordinary.calls, ['primary'])
  assert.equal(ordinary.tweets.length, 1)
})
test('ambiguous primary failure stops bonus; bonus failure never retries', async () => {
  const primary = bonusFixture({ rejectTweet: 1 })
  await assert.rejects(publishScheduledTwitterPosts(primary.client, primary.args), /ambiguous tweet failure/)
  assert.deepEqual(primary.calls, ['primary'])
  assert.equal(primary.tweets.length, 1)
  const bonus = bonusFixture({ rejectTweet: 2 })
  await publishScheduledTwitterPosts(bonus.client, bonus.args)
  assert.equal(bonus.tweets.length, 2)
  assert.deepEqual(bonus.calls, ['primary', 'bonus'])
  assert.ok(bonus.warnings.some(w => w.includes('not retrying')))
})

test('positive net comment remains eligible and net zaps caption is accurate', async () => {
  const contested = { ...comment, downMsats: 120000n }
  let calls = 0
  const post = await prepareCommentSpotlight({
    models: { item: { findMany: async () => [contested] } },
    now,
    env,
    log: quiet,
    fetcher: async (url, opts) => {
      if (url.includes('m.stacker.news')) return new Response('bad', { status: 404 })
      calls++
      const source = JSON.parse(JSON.parse(opts.body).messages[1].content)
      assert.equal(source.candidates[0].sats, '310')
      assert.equal(source.candidates[0].downSats, '120')
      assert.equal(source.candidates[0].quote, quote)
      return answer('q1')
    },
    renderCard: async card => {
      assert.equal(card.quote, quote)
      return { bytes: png, mime: 'image/png', alt: quote }
    }
  })
  assert.equal(calls, 1)
  assert.equal(post.format, 'comment-spotlight')
  assert.ok(post.message.includes('⚡190 sats zapped'))
  assert.ok(post.fallbackMessage.includes('⚡190 sats zapped'))
})
test('lightning caption uses singular sat and stays within X budget', () => {
  const p = spotlightMessages({ author: 'bob', quote, sats: '2' }, { ...comment, msats: 2900n, downMsats: 1100n })
  assert.ok(p.message.includes('⚡1 sat zapped'))
  assert.ok(p.fallbackMessage.includes('⚡1 sat zapped'))
  for (const text of Object.values(p)) assert.equal(fits(text.split('\n\nhttps://')[0]), true)
})

test('published comment is excluded before query limit and from PPQ, then eligible after 24 hours', async () => {
  const cooldown = new Map()
  const second = { ...comment, id: 789 }
  const queries = []
  const args = {
    now,
    env,
    cooldown,
    log: quiet,
    models: { item: { findMany: async q => { queries.push(q); return [comment, second] } } },
    fetcher: async (url, opts) => {
      if (url.includes('m.stacker.news')) return new Response('bad', { status: 404 })
      const source = JSON.parse(JSON.parse(opts.body).messages[1].content)
      assert.ok(source.candidates.every(q => !cooldown.has(Number(q.commentId))))
      return answer('q1')
    },
    renderCard: async () => ({ bytes: png, mime: 'image/png' })
  }
  const first = await prepareCommentSpotlight(args)
  assert.equal(first.spotlightCommentId, 456)
  assert.equal(cooldown.size, 0)
  rememberPublishedSpotlight(first, now, cooldown)
  const next = await prepareCommentSpotlight({ ...args, now: new Date(+now + 3 * 3600000) })
  assert.deepEqual(queries[1].where.id, { notIn: [456] })
  assert.equal(queries[1].take, 20)
  assert.equal(next.spotlightCommentId, 789)
  const expired = await prepareCommentSpotlight({ ...args, now: new Date(+now + 24 * 3600000) })
  assert.equal(expired.spotlightCommentId, 456)
  assert.equal(cooldown.size, 0)
  assert.equal(queries[2].where.id, undefined)
})
test('all comments cooling down means no PPQ request', async () => {
  const cooldown = new Map()
  rememberPublishedSpotlight({ spotlightCommentId: 456 }, now, cooldown)
  let calls = 0
  assert.equal(await prepareCommentSpotlight({ models, now, env, cooldown, log: quiet, fetcher: async () => { calls++; return answer('q1') } }), null)
  assert.equal(calls, 0)
})
test('successful bonus publication starts cooldown, suppresses repeats at next spotlight hour', async () => {
  const f = bonusFixture()
  await publishScheduledTwitterPosts(f.client, f.args)
  assert.equal(f.args.cooldown.size, 1)
  assert.equal(f.args.cooldown.get(456), +bonusNow + 24 * 3600000)
  await publishScheduledTwitterPosts(f.client, { ...f.args, now })
  assert.deepEqual(f.calls, ['primary', 'bonus'])
  assert.equal(f.tweets.length, 3)
  assert.equal(f.tweets[2].text, message)
})
test('primary spotlight text fallback is remembered after successful publication', async () => {
  const f = bonusFixture({ date: now, rejectRender: true })
  await publishScheduledTwitterPosts(f.client, f.args)
  assert.equal(f.tweets.length, 1)
  assert.ok(f.tweets[0].text.includes(quote))
  assert.ok(f.args.cooldown.has(456))
})
test('successful media upload fallback counts as a spotlight publication', async () => {
  const f = bonusFixture({ date: now })
  f.client.v1.uploadMedia = async () => { throw Error('upload') }
  await publishScheduledTwitterPosts(f.client, f.args)
  assert.equal(f.tweets.length, 1)
  assert.ok(f.tweets[0].text.includes(quote))
  assert.ok(f.args.cooldown.has(456))
})
test('failed publication and skipped bonus do not start cooldown', async () => {
  for (const opts of [{ rejectTweet: 2 }, { rejectRender: true }, { selection: null }]) {
    const f = bonusFixture(opts)
    await publishScheduledTwitterPosts(f.client, f.args)
    assert.equal(f.args.cooldown.size, 0)
  }
  const primary = bonusFixture({ date: now, rejectTweet: 1 })
  await assert.rejects(publishScheduledTwitterPosts(primary.client, primary.args), /ambiguous tweet failure/)
  assert.equal(primary.args.cooldown.size, 0)
})
