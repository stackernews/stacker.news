import test from 'node:test'
import assert from 'node:assert/strict'
import { cardElement, renderQuoteCard, CARD_WIDTH, CARD_HEIGHT } from './socialGraphics.js'

const quote = { author: 'example', quote: 'The security of the device is not the same as the security of the person using it.' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64')
const fakePNG = () => { const b = Buffer.from(png); b.writeUInt32BE(CARD_WIDTH, 16); b.writeUInt32BE(CARD_HEIGHT, 20); return b }

test('card has fixed 4:5 dimensions, white palette, official logo and embedded original avatar', () => {
  const tree = cardElement(quote, { bytes: png, mime: 'image/png' })
  assert.equal(tree.props.style.width, 1080)
  assert.equal(tree.props.style.height, 1350)
  assert.equal(tree.props.style.backgroundColor, '#ffffff')
  const json = JSON.stringify(tree)
  assert.ok(json.includes(quote.quote))
  assert.match(json, /m46\.7 96\.4/)
  assert.match(json, /data:image\/png;base64,/)
  assert.doesNotMatch(json, /https?:|From the discussion|#faf5e8/)
  assert.doesNotMatch(JSON.stringify(cardElement(quote)), /data:image/)
  assert.throws(() => cardElement({ ...quote, quote: quote.quote + ' 😀' }), /Unsupported/)
})
test('renderer verifies PNG size, preserves exact alt text and falls back if avatar cannot render', async () => {
  let calls = 0
  class MockRenderer {
    constructor (tree, options) {
      calls++
      assert.equal(options.width, 1080)
      assert.equal(options.height, 1350)
      if (JSON.stringify(tree).includes('data:image')) throw Error('bad avatar')
      return new Response(fakePNG())
    }
  }
  const image = await renderQuoteCard(quote, { bytes: png, mime: 'image/png' }, { imageResponse: MockRenderer })
  assert.equal(calls, 2)
  assert.equal(image.mime, 'image/png')
  assert.equal(image.alt, `example on Stacker News: “${quote.quote}”`)
  class InvalidRenderer { constructor () { return new Response(png) } }
  await assert.rejects(renderQuoteCard(quote, null, { imageResponse: InvalidRenderer }), /Invalid quote-card PNG/)
})
