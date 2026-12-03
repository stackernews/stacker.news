import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import * as cookie from 'cookie'
import { encode as encodeJWT } from 'next-auth/jwt'
import {
  buildMultiAuthCookies,
  setMultiAuthCookies,
  multiAuthMiddleware,
  MULTI_AUTH_ANON,
  MULTI_AUTH_JWT,
  MULTI_AUTH_LIST,
  MULTI_AUTH_POINTER,
  SESSION_COOKIE
} from '@/lib/auth'

const SECRET = 'test-nextauth-secret-for-multiauth-unit-tests'

const b64Encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')
const b64Decode = str => JSON.parse(Buffer.from(str, 'base64').toString('utf8'))

function makeMockRes () {
  const headers = []
  return {
    headers,
    appendHeader (name, value) {
      headers.push({ name, value })
    },
    parsedCookies () {
      const map = {}
      for (const { name, value } of headers) {
        if (name.toLowerCase() !== 'set-cookie') continue
        const parsed = cookie.parse(value.split(';')[0])
        Object.assign(map, parsed)
      }
      return map
    }
  }
}

describe('multi-auth cookies and @anon switching flow', () => {
  let prevSecret

  before(() => {
    prevSecret = process.env.NEXTAUTH_SECRET
    process.env.NEXTAUTH_SECRET = SECRET
  })

  after(() => {
    if (prevSecret === undefined) {
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.NEXTAUTH_SECRET = prevSecret
    }
  })

  it('buildMultiAuthCookies adds initial account, appends new account, and avoids duplicates', () => {
    const first = buildMultiAuthCookies(undefined, { id: 1, jwt: 'jwt-1', name: 'alice', photoId: null })
    const firstByName = Object.fromEntries(first.map(c => [c.name, c]))

    assert.equal(firstByName[MULTI_AUTH_JWT(1)].value, 'jwt-1')
    assert.equal(firstByName[MULTI_AUTH_JWT(1)].options.httpOnly, true)
    assert.equal(firstByName[MULTI_AUTH_POINTER].value, '1')
    assert.equal(firstByName[MULTI_AUTH_POINTER].options.httpOnly, false)
    assert.deepEqual(b64Decode(firstByName[MULTI_AUTH_LIST].value), [{ id: 1, name: 'alice', photoId: null }])

    const second = buildMultiAuthCookies(
      firstByName[MULTI_AUTH_LIST].value,
      { id: 2, jwt: 'jwt-2', name: 'bob', photoId: 42 }
    )
    const secondByName = Object.fromEntries(second.map(c => [c.name, c]))

    assert.equal(secondByName[MULTI_AUTH_JWT(2)].value, 'jwt-2')
    assert.equal(secondByName[MULTI_AUTH_POINTER].value, '2')
    assert.deepEqual(b64Decode(secondByName[MULTI_AUTH_LIST].value), [
      { id: 1, name: 'alice', photoId: null },
      { id: 2, name: 'bob', photoId: 42 }
    ])

    const duplicate = buildMultiAuthCookies(
      secondByName[MULTI_AUTH_LIST].value,
      { id: 1, jwt: 'jwt-1-new', name: 'alice', photoId: null }
    )
    assert.equal(duplicate.some(c => c.name === MULTI_AUTH_LIST), false)
    assert.equal(duplicate.find(c => c.name === MULTI_AUTH_POINTER).value, '1')
    assert.equal(duplicate.find(c => c.name === MULTI_AUTH_JWT(1)).value, 'jwt-1-new')
  })

  it('multiAuthMiddleware strips session cookie when switched to @anon while preserving account list', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    const jwt1 = await encodeJWT({ token: { id: 1, sub: 1, name: 'alice', exp }, secret: SECRET })
    const list = b64Encode([{ id: 1, name: 'alice', photoId: null }])

    const req = {
      headers: {},
      cookies: {
        [SESSION_COOKIE]: jwt1,
        [MULTI_AUTH_LIST]: list,
        [MULTI_AUTH_JWT(1)]: jwt1,
        [MULTI_AUTH_POINTER]: MULTI_AUTH_ANON
      }
    }
    const res = makeMockRes()

    const updatedReq = await multiAuthMiddleware(req, res)

    // downstream NextAuth callbacks see no active session so login/signup does not link to account 1
    assert.equal(updatedReq.cookies[SESSION_COOKIE], undefined)
    // existing multi_auth cookies remain intact on req and refreshed in response headers
    assert.equal(updatedReq.cookies[MULTI_AUTH_LIST], list)
    const setCookies = res.parsedCookies()
    assert.equal(setCookies[MULTI_AUTH_POINTER], MULTI_AUTH_ANON)
    assert.equal(setCookies[MULTI_AUTH_LIST], list)
    assert.ok(setCookies[MULTI_AUTH_JWT(1)])
    assert.ok(setCookies[SESSION_COOKIE])
  })

  it('logging in or signing up as a second account after switching to @anon appends the account and switches pointer', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600
    const jwt1 = await encodeJWT({ token: { id: 1, sub: 1, name: 'alice', exp }, secret: SECRET })
    const jwt2 = await encodeJWT({ token: { id: 2, sub: 2, name: 'bob', exp }, secret: SECRET })
    const list = b64Encode([{ id: 1, name: 'alice', photoId: null }])

    const req = {
      headers: {},
      cookies: {
        [SESSION_COOKIE]: jwt1,
        [MULTI_AUTH_LIST]: list,
        [MULTI_AUTH_JWT(1)]: jwt1,
        [MULTI_AUTH_POINTER]: MULTI_AUTH_ANON
      }
    }
    const res = makeMockRes()

    await multiAuthMiddleware(req, res)
    setMultiAuthCookies(req, res, { id: 2, jwt: jwt2, name: 'bob', photoId: null })

    const finalCookies = res.parsedCookies()
    assert.equal(finalCookies[MULTI_AUTH_POINTER], '2')
    assert.equal(finalCookies[MULTI_AUTH_JWT(2)], jwt2)
    assert.deepEqual(b64Decode(finalCookies[MULTI_AUTH_LIST]), [
      { id: 1, name: 'alice', photoId: null },
      { id: 2, name: 'bob', photoId: null }
    ])
  })
})
