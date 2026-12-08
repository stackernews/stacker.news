import { describe, test } from 'node:test'
import { expect } from 'expect'

import { cachedFetcher } from './fetch.js'

// #3321: a cold key must share a single in-flight fetch. Before the fix the
// pending entry was only inserted into the LRU after the fetch resolved, so
// every concurrent caller kicked off its own fetch.
describe('cachedFetcher dedupes concurrent in-flight fetches', () => {
  test('concurrent cold misses share one fetch', async () => {
    let calls = 0
    let release
    const gate = new Promise(resolve => { release = resolve })

    const f = cachedFetcher(async () => {
      calls++
      await gate
      return calls
    }, { cacheExpiry: 0, keyGenerator: () => 'k' })

    // Fire three concurrent cold misses against the same key.
    const p1 = f()
    const p2 = f()
    const p3 = f()

    // Give the in-flight request a tick so all three have registered on it,
    // then assert the dedup: only one underlying fetcher call was made.
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(calls).toBe(1)

    release()
    const results = await Promise.all([p1, p2, p3])
    expect(results).toEqual([1, 1, 1])
  })

  test('a failed fetch is not cached, so the next call refetches', async () => {
    let n = 0
    const f = cachedFetcher(async () => {
      n++
      if (n === 1) throw new Error('boom')
      return 'ok'
    }, { cacheExpiry: 0, keyGenerator: () => 'k' })

    await expect(f()).rejects.toThrow('boom')
    // Let the pending-delete settle so no rejection outlives the test.
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(await f()).toBe('ok')
  })
})
