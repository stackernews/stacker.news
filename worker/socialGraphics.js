import { rasterMime, boundedAvatar } from './socialImages.js'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1350
const logo = 'm46.7 96.4 37.858 53.837-71.787 62.934L117.5 155.4l-40.075-52.854 49.412-59.492Zm156.35 41.546-49.416-58.509-34.909 116.771 44.25-67.358 58.509 59.25L241.4 47.725Z'
// Plain React-element-shaped objects, supported by Satori. No JSX loader needed.
const el = (type, props, ...children) => ({ type, props: { ...props, ...(children.length ? { children: children.length === 1 ? children[0] : children } : {}) } })
const box = (style, ...children) => el('div', { style: { display: 'flex', ...style } }, ...children)
const absolute = (left, top, width, height) => ({ position: 'absolute', left, top, width, height })

export function cardElement (card, avatar) {
  // Restrict rendering to the bundled Latin font coverage. Avoid remote glyph or
  // emoji fetches and never silently rewrite an exact quote to make it fit.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(card.author) || typeof card.quote !== 'string' || card.quote.length < 25 || card.quote.length > 170 || /[^\x20-\x7e\u00a0-\u00ff\u2010-\u201f\u2026]/u.test(card.quote)) throw new Error('Unsupported quote-card text')
  const len = card.quote.length
  const fontSize = len <= 65 ? 58 : len <= 105 ? 49 : len <= 140 ? 42 : 36
  const avatarOK = boundedAvatar(avatar)
  const portrait = avatarOK
    ? el('img', { src: `data:${avatar.mime};base64,${avatar.bytes.toString('base64')}`, width: 442, height: 442, style: { borderRadius: 221, objectFit: 'cover' } })
    : box({ width: 442, height: 442, borderRadius: 221, backgroundColor: '#252525', color: '#ffcc00', alignItems: 'center', justifyContent: 'center', fontSize: 180, fontWeight: 700 }, card.author[0].toUpperCase())
  return box({ width: CARD_WIDTH, height: CARD_HEIGHT, backgroundColor: '#ffffff', color: '#191919', position: 'relative', fontWeight: 700 },
    el('svg', { width: 1080, height: 1350, viewBox: '0 0 1080 1350', style: absolute(0, 0, 1080, 1350) }, el('path', { d: 'M0 0H375L0 470Z M1080 1120V1350H795Z', fill: '#ffcc00' })),
    box({ ...absolute(44, 382, 466, 466), backgroundColor: '#ffcc00', borderRadius: 233, alignItems: 'center', justifyContent: 'center' }, portrait),
    box({ ...absolute(550, 205, 474, 910), flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start' },
      box({ backgroundColor: '#191919', color: '#ffffff', borderRadius: 30, padding: '12px 22px', fontSize: card.author.length > 24 ? 23 : 33, maxWidth: 474, overflowWrap: 'break-word' }, card.author),
      box({ marginTop: 35, width: 474, fontSize, lineHeight: 1.2, overflowWrap: 'break-word' }, `“${card.quote}”`)),
    el('svg', { width: 86, height: 86, viewBox: '0 0 256 256', style: absolute(497, 1232, 86, 86) }, el('path', { d: logo, fill: '#191919', fillRule: 'evenodd' })))
}

export async function renderQuoteCard (card, avatar, { imageResponse } = {}) {
  // Next.js is already a direct SN dependency. Load only when generating a card.
  if (!imageResponse) {
    const mod = await import('next/og.js')
    imageResponse = mod.ImageResponse || mod.default?.ImageResponse
  }
  const render = async (photo) => {
    const response = new imageResponse(cardElement(card, photo), { width: CARD_WIDTH, height: CARD_HEIGHT, renderer: 'resvg' })
    if (!response.ok) throw new Error('Quote-card renderer failed')
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > 4 * 1024 * 1024 || bytes.length < 24 || rasterMime(bytes) !== 'image/png' || bytes.readUInt32BE(16) !== CARD_WIDTH || bytes.readUInt32BE(20) !== CARD_HEIGHT) throw new Error('Invalid quote-card PNG')
    return { bytes, mime: 'image/png', alt: `${card.author} on Stacker News: “${card.quote}”` }
  }
  try { return await render(avatar) } catch (err) {
    if (!avatar) throw err
    return render(null) // e.g. a WebP unsupported by the bundled rasterizer
  }
}
