import test from 'node:test'
import assert from 'node:assert/strict'
import { logoPlan, matchEntity, reusableLogo, discoverLogo, photoPlan, discoverPhoto, downloadAvatar, boundedAvatar } from './socialImages.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64')
const plan = { entity: 'Phoenix', context: 'Bitcoin Lightning wallet' }
const imageURL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Phoenix.svg/800px-Phoenix.svg.png'
const info = { thumburl: imageURL, thumbmime: 'image/png', mime: 'image/svg+xml', extmetadata: { LicenseShortName: { value: 'Public domain' }, AttributionRequired: { value: 'false' } } }
const entity = { id: 'Q42', label: 'Phoenix', description: 'Bitcoin Lightning wallet' }

test('logo must match principal title subject, never a passing Substack link', () => {
  assert.deepEqual(logoPlan({ ...plan, type: 'logo' }, { title: 'Phoenix 2.9.0 released' }), plan)
  for (const name of ['Substack', 'GitHub', 'YouTube']) assert.equal(logoPlan({ type: 'logo', entity: name, context: 'publisher' }, { title: 'Paying bills with Bitcoin', text: `Shared on ${name}`, url: 'https://example.substack.com/p/post' }), null)
  assert.ok(logoPlan({ type: 'logo', entity: 'Substack', context: 'publishing platform' }, { title: 'Substack introduces a new feature' }))
  assert.equal(logoPlan({ ...plan, type: 'photograph' }, { title: 'Phoenix release' }), null)
})
test('entity disambiguation rejects weak and tied matches', () => {
  assert.deepEqual(matchEntity([{ id: 'Q2', label: 'Phoenix', description: 'city in Arizona' }, entity], plan), entity)
  assert.equal(matchEntity([{ ...entity, id: 'Q2' }, entity], plan), null)
  assert.equal(matchEntity([{ ...entity, description: 'city' }], plan), null)
})
test('only explicit public-domain or CC0 reuse metadata and approved raster URL', () => {
  assert.equal(reusableLogo(info), imageURL)
  for (const change of [{ LicenseShortName: { value: 'CC BY-SA 4.0' } }, { AttributionRequired: { value: 'true' } }, { Restrictions: { value: 'trademark' } }, { AttributionRequired: undefined }]) assert.equal(reusableLogo({ ...info, extmetadata: { ...info.extmetadata, ...change } }), null)
  assert.equal(reusableLogo({ ...info, thumburl: 'https://upload.wikimedia.org.evil.test/image.png' }), null)
  assert.equal(reusableLogo({ ...info, thumburl: 'https://upload.wikimedia.org/wikipedia/commons/image.svg', thumbmime: 'image/svg+xml' }), null)
})
test('logo discovery makes bounded requests only to fixed services', async () => {
  const calls = []
  const result = await discoverLogo(plan, async (url, opts) => {
    calls.push(url)
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.headers.Authorization, undefined)
    assert.ok(opts.headers['User-Agent'].includes('stacker.news'))
    if (url === imageURL) return new Response(png, { headers: { 'content-type': 'image/png' } })
    const u = new URL(url)
    if (u.hostname === 'www.wikidata.org' && u.searchParams.get('action') === 'wbsearchentities') return Response.json({ search: [entity] })
    if (u.hostname === 'www.wikidata.org') return Response.json({ entities: { Q42: { claims: { P154: [{ mainsnak: { datavalue: { value: 'Phoenix.svg' } } }] } } } })
    assert.equal(u.hostname, 'commons.wikimedia.org')
    return Response.json({ query: { pages: { 1: { imageinfo: [info] } } } })
  })
  assert.equal(calls.length, 4)
  assert.equal(result.alt, 'Phoenix logo')
  assert.deepEqual(result.bytes, png)
  assert.equal(await discoverLogo(null, () => assert.fail('unexpected network')), null)
})
test('avatar MIME mismatch uses raster signature, blocks non-raster and oversized decoded dimensions', async () => {
  const a = await downloadAvatar(42, async (url, opts) => {
    assert.equal(url, 'https://m.stacker.news/42')
    assert.equal(opts.redirect, 'error')
    return new Response(png, { headers: { 'content-type': 'image/jpeg' } })
  })
  assert.equal(a.mime, 'image/png')
  assert.equal(boundedAvatar(a), true)
  const large = Buffer.from(png); large.writeUInt32BE(100000, 16)
  assert.equal(boundedAvatar({ ...a, bytes: large }), false)
  await assert.rejects(downloadAvatar(42, async () => new Response('<svg/>', { headers: { 'content-type': 'image/png' } })), /Unsupported/)
  assert.equal(await downloadAvatar('https://other.test', () => assert.fail('unexpected network')), null)
})

const photoURL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Capitol.jpg/800px-Capitol.jpg'
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL+AD//Z', 'base64')
const photoSubject = { entity: 'United States Capitol', context: 'Washington legislative building' }
const photoInfo = { ...info, thumburl: photoURL, thumbmime: 'image/jpeg', mime: 'image/jpeg' }

test('photo plan requires a title-grounded named subject, not a URL or incidental publisher', () => {
  const p = { ...photoSubject, type: 'photograph' }
  assert.deepEqual(photoPlan(p, { title: 'Debate at the United States Capitol' }), photoSubject)
  assert.equal(photoPlan(p, { title: 'A debate in Congress', text: photoSubject.entity }), null)
  assert.equal(photoPlan({ ...p, entity: 'https://evil.test' }, { title: 'https://evil.test' }), null)
  assert.equal(photoPlan({ ...p, type: 'logo' }, { title: photoSubject.entity }), null)
  assert.equal(photoPlan({ type: 'photograph', entity: 'Substack', context: 'publishing platform' }, { title: 'An essay on Substack' }), null)
})

test('photographs use only P18, existing licensed raster checks and four fixed-host requests', async () => {
  const calls = []
  const result = await discoverPhoto(photoSubject, async (url, opts) => {
    calls.push(url)
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.headers.Authorization, undefined)
    if (url === photoURL) return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
    const u = new URL(url)
    if (u.hostname === 'www.wikidata.org' && u.searchParams.get('action') === 'wbsearchentities') return Response.json({ search: [{ id: 'Q1', label: photoSubject.entity, description: photoSubject.context }] })
    if (u.hostname === 'www.wikidata.org') return Response.json({ entities: { Q1: { claims: { P154: [{ mainsnak: { datavalue: { value: 'Logo.svg' } } }], P18: [{ mainsnak: { datavalue: { value: 'Capitol.jpg' } } }] } } } })
    assert.equal(u.hostname, 'commons.wikimedia.org')
    assert.equal(u.searchParams.get('titles'), 'File:Capitol.jpg')
    return Response.json({ query: { pages: { 1: { imageinfo: [photoInfo] } } } })
  })
  assert.equal(calls.length, 4)
  assert.equal(result.alt, 'Illustrative image of United States Capitol (Wikimedia Commons)')
  assert.deepEqual(result.bytes, jpeg)
})

test('photographs reject attribution-required images, missing P18, unsafe URLs and non-JPEG originals', async () => {
  for (const change of [{ extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, AttributionRequired: { value: 'true' } } }, { thumburl: 'https://evil.test/photo.jpg' }, { mime: 'image/svg+xml' }, null]) {
    let calls = 0
    const result = await discoverPhoto(photoSubject, async url => {
      calls++
      const u = new URL(url)
      if (calls === 1) return Response.json({ search: [{ id: 'Q1', label: photoSubject.entity, description: photoSubject.context }] })
      if (calls === 2) return Response.json({ entities: { Q1: { claims: change ? { P18: [{ mainsnak: { datavalue: { value: 'Capitol.jpg' } } }] } : {} } } })
      assert.equal(u.hostname, 'commons.wikimedia.org')
      return Response.json({ query: { pages: { 1: { imageinfo: [{ ...photoInfo, ...change }] } } } })
    })
    assert.equal(result, null)
    assert.equal(calls, change ? 3 : 2)
  }
})
