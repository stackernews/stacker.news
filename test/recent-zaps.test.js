import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const findMany = mock.fn()
mock.module('../api/models/index.js', { defaultExport: { payIn: { findMany } } })
const { default: handler } = await import('../pages/api/zaps/recent.js')

const bucket = '2026-01-02T12:00:20.000Z'

beforeEach(t => {
  findMany.mock.resetCalls()
  findMany.mock.mockImplementation(async () => [])
  t.mock.method(Date, 'now', () => Date.parse('2026-01-02T12:00:38.456Z'))
  process.env.NEXTAUTH_SECRET = 'unit-test-key'
})

async function request (query = {}, method = 'GET') {
  const res = {
    headers: {},
    setHeader (key, value) { this.headers[key] = value },
    status (code) { this.code = code; return this },
    json (value) { this.body = value },
    end () {}
  }
  await handler({ method, query }, res)
  return res
}

test('allows GET only', async () => {
  for (const method of ['POST', 'HEAD', 'DELETE']) {
    const res = await request({}, method)
    assert.equal(res.code, 405)
    assert.equal(res.headers.Allow, 'GET')
  }
  assert.equal(findMany.mock.callCount(), 0)
})

test('rejects invalid and repeated parameters before querying', async () => {
  for (const limit of ['', '0', '-1', '101', '1.5', '1e2', ['1', '2']]) {
    assert.equal((await request({ limit })).code, 400)
  }
  for (const since of ['', 'yesterday', '2026-02-30T00:00:00Z', '2026-01-02', [bucket]]) {
    assert.equal((await request({ since })).code, 400)
  }
  assert.equal((await request({ itemId: '1' })).code, 400)
  assert.equal(findMany.mock.callCount(), 0)
})

test('bounds a cached empty snapshot to completed activity in the past day', async () => {
  const res = await request()
  assert.equal(res.code, 200)
  assert.deepEqual(res.body, [])
  assert.equal(res.headers['Access-Control-Allow-Origin'], '*')
  assert.match(res.headers['Cache-Control'], /public,.*s-maxage=10\b/)
  const [args] = findMany.mock.calls[0].arguments
  assert.equal(args.take, 100)
  assert.deepEqual(args.orderBy, [{ payInStateChangedAt: 'desc' }, { id: 'desc' }])
  assert.deepEqual(args.where, {
    payInState: 'PAID',
    payInType: { in: ['ZAP', 'BOOST', 'DOWN_ZAP'] },
    payInStateChangedAt: {
      gte: new Date('2026-01-01T12:00:30Z'), lt: new Date('2026-01-02T12:00:30Z')
    }
  })
  assert.deepEqual(args.select, { id: true, mcost: true, payInType: true, payInStateChangedAt: true })
})

test('applies inclusive since to published buckets and accepts both limit bounds', async () => {
  for (const [limit, since, lower] of [
    ['1', bucket, bucket],
    ['100', '2026-01-02T12:00:19.001Z', bucket],
    ['1', '2025-01-01T00:00:00Z', '2026-01-01T12:00:30Z']
  ]) {
    assert.equal((await request({ limit, since })).code, 200)
    const [args] = findMany.mock.calls.at(-1).arguments
    assert.equal(args.take, 100)
    assert.equal(+args.where.payInStateChangedAt.gte, Date.parse(lower))
  }
})

test('returns an empty snapshot without querying an open or future bucket', async () => {
  for (const since of ['2026-01-02T12:00:29.001Z', '2026-01-03T00:00:00Z']) {
    const res = await request({ since })
    assert.equal(res.code, 200)
    assert.deepEqual(res.body, [])
  }
  assert.equal(findMany.mock.callCount(), 0)
})

test('applies the response limit after ordering events within public time buckets', async () => {
  const rows = Array.from({ length: 100 }, (_, id) => ({
    id,
    mcost: 1000n,
    payInType: 'ZAP',
    payInStateChangedAt: new Date(id < 10 ? '2026-01-02T12:00:11Z' : bucket)
  }))
  findMany.mock.mockImplementation(async ({ take }) => rows.slice(0, take))
  const { body: all } = await request({ limit: '100' })
  assert.equal(all.length, 100)
  assert.deepEqual(all.slice(0, 90).map(event => event.timestamp), Array(90).fill(bucket))
  assert.deepEqual(all.slice(0, 90).map(event => event.id), all.slice(0, 90).map(event => event.id).sort())
  assert.deepEqual((await request()).body, all.slice(0, 50))
  assert.deepEqual((await request({ limit: '1' })).body, all.slice(0, 1))
})

test('publishes only opaque IDs, gross msats, bucket times and activity types', async () => {
  const rows = ['ZAP', 'BOOST', 'DOWN_ZAP'].map((payInType, i) => ({
    id: 41 + i,
    payInType,
    mcost: 9007199254740993n + BigInt(i),
    payInStateChangedAt: new Date('2026-01-02T12:00:24.567Z'),
    userId: 1,
    itemId: 2,
    subName: 'private',
    paymentHash: 'private'
  }))
  findMany.mock.mockImplementation(async () => rows)
  const { body } = await request()
  assert.deepEqual(body, (await request()).body)
  assert.equal(body.length, rows.length)
  assert.equal(new Set(body.map(event => event.id)).size, rows.length)
  for (const [i, type] of ['zap', 'boost', 'downzap'].entries()) {
    const event = body.find(event => event.type === type)
    assert.match(event.id, /^[\da-f]{64}$/)
    assert.deepEqual(event, { id: event.id, msats: String(rows[i].mcost), timestamp: bucket, type })
  }
  process.env.NEXTAUTH_SECRET = 'rotated-test-key'
  const rotated = await request()
  assert.ok(rotated.body.every(event => !body.some(previous => previous.id === event.id)))
})

test('does not cache or expose configuration and database errors', async () => {
  delete process.env.NEXTAUTH_SECRET
  const unavailable = await request()
  assert.equal(unavailable.code, 503)
  assert.equal(unavailable.headers['Cache-Control'], 'no-store')
  assert.equal(findMany.mock.callCount(), 0)
  process.env.NEXTAUTH_SECRET = 'unit-test-key'
  findMany.mock.mockImplementation(async () => { throw new Error('private database detail') })
  const failed = await request()
  assert.equal(failed.code, 500)
  assert.equal(failed.headers['Cache-Control'], 'no-store')
  assert.doesNotMatch(JSON.stringify(failed.body), /private database detail/)
})
