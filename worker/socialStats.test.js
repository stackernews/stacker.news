import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStats, centralDay, dailyStats, isStatsHour, loadStats, prepareStatsPost } from './socialStats.js'
import { statsElement, renderStatsCard } from './socialGraphics.js'
import { isCommentHour, prepareScheduledTwitterPost } from './socialSpotlight.js'
import { sendTwitterPost } from './socialEditorial.js'

const now = new Date('2026-12-29T14:00:00Z')
const today = '2026-12-29'
const env = { SOCIAL_LLM_API_KEY: 'test-key' }
const log = { warn () {} }
const message = 'Legacy popular post'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64')
const noFetch = () => assert.fail('unexpected provider request')
function fixture () {
  const payins = []; const payouts = []
  for (let i = 1; i <= 29; i++) {
    const timeBucket = new Date(`2026-12-${String(i).padStart(2, '0')}T06:00:00Z`)
    const types = [
      ['ZAP', BigInt(i * 100000 + 900), BigInt(i * 10), 5n],
      ['BOOST', 1900n, 2n, 1n], ['DOWN_ZAP', 900n, 1n, 1n], ['ITEM_CREATE', 5000n, 9n, 3n], ['DONATE', 100000n, 1n, 1n]
    ].map(([payInType, sumMcost, countGroup, countUsers]) => ({ timeBucket, slice: 'GLOBAL_BY_TYPE', payInType, sumMcost, countGroup, countUsers }))
    payins.push(...types, { timeBucket, slice: 'GLOBAL', payInType: null, sumMcost: types.reduce((n, r) => n + r.sumMcost, 0n), countGroup: types.reduce((n, r) => n + r.countGroup, 0n), countUsers: 6n })
    payouts.push({ timeBucket, sumMtokens: BigInt(i * 100000 + 999) })
  }
  return { payins, payouts }
}
const { payins, payouts } = fixture()
const models = { aggPayIn: { findMany: async () => payins }, aggPayOut: { findMany: async () => payouts } }
const stories = () => buildStats(payins, payouts, today)
const answer = storyId => Response.json({ choices: [{ message: { content: JSON.stringify({ storyId, message: 'invented', headline: 999 }) } }] })

test('two stats slots, four comments, 18 ordinary slots in both Central offsets', () => {
  for (const offset of ['-06:00', '-05:00']) {
    const hours = Array.from({ length: 24 }, (_, h) => new Date(`${offset === '-06:00' ? '2026-12-29' : '2026-07-29'}T${String(h).padStart(2, '0')}:00:00${offset}`))
    assert.deepEqual(hours.map((d, h) => isStatsHour(d) ? h : null).filter(h => h !== null), [8, 20])
    assert.equal(hours.filter(d => !isStatsHour(d) && !isCommentHour(d)).length, 18)
  }
  assert.equal(centralDay(new Date('2026-03-08T05:59:59Z')), '2026-03-07')
  assert.equal(centralDay(new Date('2026-03-08T06:00:00Z')), '2026-03-08')
  assert.equal(centralDay(new Date('2026-03-09T05:00:00Z')), '2026-03-09')
  assert.equal(centralDay(new Date('2026-11-02T06:00:00Z')), '2026-11-02')
})
test('query reads only bounded global daily aggregates, no current day, no writes or identities', async () => {
  let calls = 0
  const assertCommon = q => {
    calls++
    assert.equal(q.where.granularity, 'DAY')
    assert.equal(q.where.userId, null)
    assert.equal(q.where.subId, null)
    assert.equal(q.where.timeBucket.gte.toISOString(), '2026-11-28T00:00:00.000Z')
    assert.equal(q.where.timeBucket.lt.toISOString(), '2026-12-29T00:00:00.000Z')
    assert.equal(q.select.userId, undefined)
  }
  const result = await loadStats({ aggPayIn: { findMany: async q => { assertCommon(q); assert.deepEqual(q.where.slice.in, ['GLOBAL', 'GLOBAL_BY_TYPE']); return payins } }, aggPayOut: { findMany: async q => { assertCommon(q); assert.equal(q.where.payOutType, 'REWARD'); assert.equal(q.where.payInType, null); return payouts } } }, now, log)
  assert.equal(calls, 2)
  assert.equal(result.length, 9)
})
test('nine exact stories: public API rounds per type, boosts/downzaps included, unique zappers not summed', () => {
  const all = stories()
  assert.equal(all.length, 9)
  const daily = all.find(s => s.id === 'daily')
  assert.equal(daily.headline, 2801)
  assert.deepEqual(daily.facts.map(f => f.value), [283, 9, 5])
  assert.equal(daily.period, '2026-12-28')
  assert.match(daily.message, /2,801 sats/)
  const compare = all.find(s => s.id === 'compare-sats')
  assert.deepEqual(compare.series.map(p => p.value), [12607, 17507])
  assert.equal(compare.comparison, '38.9% higher than prior 7 days')
  assert.equal(all.find(s => s.id === 'month-sats').headline, 40628)
  assert.equal(all.find(s => s.id === 'trend-zappers').headline, 5)
  assert.equal(all.find(s => s.id === 'reward').headline, 17500)
  assert.equal(all.find(s => s.id === 'reward').series.length, 7)
})
test('sparse types are zero only with a matching global total; duplicate and incomplete buckets rejected', () => {
  const last = payins.filter(r => centralDay(r.timeBucket) === '2026-12-28')
  const removed = last.find(r => r.payInType === 'DOWN_ZAP')
  const sparse = last.filter(r => r !== removed).map(r => r.slice === 'GLOBAL' ? { ...r, sumMcost: r.sumMcost - removed.sumMcost, countGroup: r.countGroup - removed.countGroup } : r)
  assert.equal(dailyStats(sparse, today).get('2026-12-28').zaps, 282)
  for (const rows of [last.filter(r => r.slice !== 'GLOBAL'), last.filter(r => r !== removed), [...last, last[0]], last.map(r => r === removed ? { ...r, countUsers: -1n } : r)]) assert.equal(dailyStats(rows, today).size, 0)
})
test('missing latest day suppresses all stories; gaps suppress affected windows and missing rewards are never zero filled', () => {
  const omit = date => payins.filter(r => centralDay(r.timeBucket) !== date)
  assert.deepEqual(buildStats(omit('2026-12-28'), payouts, today), [])
  const incomplete = buildStats(omit('2026-12-20'), payouts, today)
  assert.deepEqual(incomplete.map(s => s.id), ['daily', 'reward'])
  for (const rows of [payouts.filter(r => centralDay(r.timeBucket) !== '2026-12-25'), [...payouts, payouts[25]]]) assert.ok(!buildStats(payins, rows, today).some(s => s.id === 'reward'))
})
test('stats selection uses one PPQ call, only aggregate captions, exact selected story, repeatable without history', async () => {
  let calls = 0
  const args = {
    models,
    message,
    now,
    env,
    log,
    fetcher: async (url, opts) => {
      assert.equal(url, 'https://api.ppq.ai/v1/chat/completions')
      calls++
      const input = JSON.parse(JSON.parse(opts.body).messages[1].content)
      assert.equal(input.length, 9)
      assert.deepEqual(Object.keys(input[0]), ['id', 'message'])
      return answer('compare-sats')
    },
    renderStats: async story => { assert.deepEqual(story, stories().find(s => s.id === 'compare-sats')); return { bytes: png, mime: 'image/png' } }
  }
  const post = await prepareScheduledTwitterPost(args)
  assert.equal(post.format, 'statistics')
  assert.equal(post.message, stories().find(s => s.id === 'compare-sats').message)
  assert.deepEqual(post, await prepareScheduledTwitterPost(args))
  assert.equal(calls, 2)
})
test('disabled, missing, invalid, provider error all fall back; no extra model call', async () => {
  const args = { now, env, models, log, message, fetcher: noFetch }
  const original = { message, format: 'original' }
  assert.deepEqual(await prepareScheduledTwitterPost({ ...args, env: {}, models: null }), original)
  assert.deepEqual(await prepareScheduledTwitterPost({ ...args, models: { aggPayIn: { findMany: async () => [] }, aggPayOut: { findMany: async () => [] } } }), original)
  assert.deepEqual(await prepareScheduledTwitterPost({ ...args, models: null }), original)
  for (const response of [() => answer('invented'), () => answer(null), () => { throw Error('provider') }]) {
    let calls = 0
    assert.deepEqual(await prepareScheduledTwitterPost({ ...args, fetcher: async () => { calls++; return response() }, renderStats: () => assert.fail('invalid selection') }), original)
    assert.equal(calls, 1)
  }
})
test('reward query failure does not suppress payment stories; render and upload failures preserve accurate text', async () => {
  const partial = await loadStats({ ...models, aggPayOut: { findMany: async () => { throw Error('db') } } }, now, log)
  assert.equal(partial.length, 8)
  const args = { models, now, env, log, fetcher: async () => answer('daily') }
  const post = await prepareStatsPost({ ...args, renderStats: async () => { throw Error('render') } })
  assert.equal(post.format, 'statistics-text')
  assert.equal(post.message, stories()[0].message)
  const card = await prepareStatsPost({ ...args, renderStats: async () => ({ bytes: png, mime: 'image/png' }) })
  const tweets = []
  await sendTwitterPost({ v1: { uploadMedia: async () => { throw Error('upload') } }, v2: { tweet: async text => tweets.push(text) } }, card, log)
  assert.deepEqual(tweets, [post.message])
})
test('all nine graphics use white 4:5 canvas, logo and appropriate inline monetary unit', () => {
  for (const story of stories()) {
    const tree = statsElement(story)
    assert.equal(tree.props.style.width, 1080)
    assert.equal(tree.props.style.height, 1350)
    assert.equal(tree.props.style.backgroundColor, '#ffffff')
    const json = JSON.stringify(tree)
    assert.match(json, /m46\.7 96\.4/)
    assert.doesNotMatch(json, /NaN|Infinity|https?:/)
    const amount = tree.props.children[5]
    if (story.unit === 'sats') assert.equal(amount.props.children[1].props.children, 'sats')
    else assert.doesNotMatch(JSON.stringify(amount), /"sats"/)
  }
  assert.throws(() => statsElement({ ...stories()[0], series: [{ value: -1 }] }), /Invalid statistics/)
})
test('PNG dimensions and size checked, alt text contains actual values', async () => {
  const fake = Buffer.from(png); fake.writeUInt32BE(1080, 16); fake.writeUInt32BE(1350, 20)
  class Renderer { constructor (tree, opts) { assert.equal(opts.width, 1080); assert.equal(opts.height, 1350); return new Response(fake) } }
  for (const story of stories()) {
    const result = await renderStatsCard(story, { imageResponse: Renderer })
    assert.equal(result.mime, 'image/png')
    assert.ok(result.alt.includes(story.headline.toLocaleString('en-US')))
    assert.ok(result.alt.length <= 1000)
  }
  class InvalidRenderer { constructor () { return new Response(png) } }
  await assert.rejects(renderStatsCard(stories()[0], { imageResponse: InvalidRenderer }), /Invalid statistics PNG/)
})
