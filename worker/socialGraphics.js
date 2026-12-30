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

export async function renderQuoteCard (card, avatar, { imageResponse: ImageResponse } = {}) {
  // Next.js is already a direct SN dependency. Load only when generating a card.
  if (!ImageResponse) {
    const mod = await import('next/og.js')
    ImageResponse = mod.ImageResponse || mod.default?.ImageResponse
  }
  const render = async (photo) => {
    const response = new ImageResponse(cardElement(card, photo), { width: CARD_WIDTH, height: CARD_HEIGHT, renderer: 'resvg' })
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

const num = n => n.toLocaleString('en-US', { maximumFractionDigits: 1 })
const compact = n => n >= 1e9 ? `${num(n / 1e9)}B` : n >= 1e6 ? `${num(n / 1e6)}M` : n >= 1000 ? `${num(n / 1000)}k` : num(n)
const shortDate = d => d.slice(5).replace('-', '/')
const textAt = (x, y, width, size, text, style = {}) => box({ position: 'absolute', left: x, top: y, width, fontSize: size, lineHeight: 1.12, ...style }, text)
const amountAt = (x, y, width, value, unit, maxSize) => {
  const label = num(value)
  const size = Math.min(maxSize, Math.floor(width / (label.length * 0.69 + (unit ? 2.0 : 0))))
  return box({ position: 'absolute', left: x, top: y, width, alignItems: 'baseline', gap: 12, fontWeight: 700 },
    box({ fontSize: size, lineHeight: 1 }, label),
    ...(unit ? [box({ fontSize: Math.round(size * 0.48), lineHeight: 1 }, unit)] : []))
}

export function statsElement (story) {
  const { series, kind, unit } = story
  if (!Array.isArray(series) || series.length < 1 || series.length > 31 || series.some(p => !Number.isSafeInteger(p.value) || p.value < 0) || !Number.isFinite(story.headline) || story.headline < 0) throw Error('Invalid statistics')
  const money = unit === 'sats'
  const parts = [
    el('svg', { width: 1080, height: 1350, viewBox: '0 0 1080 1350', style: absolute(0, 0, 1080, 1350) }, el('path', { d: 'M0 0H385L0 210Z M1080 1180V1350H795Z', fill: '#ffcc00' })),
    el('svg', { width: 62, height: 62, viewBox: '0 0 256 256', style: absolute(70, 48, 62, 62) }, el('path', { d: logo, fill: '#191919', fillRule: 'evenodd' })),
    textAt(150, 65, 850, 29, 'STACKER NEWS IN NUMBERS', { fontWeight: 700 }),
    textAt(70, 172, 940, 48, story.title, { fontWeight: 700 }),
    textAt(70, 242, 940, 28, `${story.period} · Central time`, { color: '#555555' }),
    amountAt(70, 300, 940, story.headline, money ? 'sats' : unit === 'zaps' ? 'zaps' : '', 112),
    textAt(73, 420, 930, 32, story.detail, { color: '#555555' }),
    box({ ...absolute(70, 480, 940, 2), backgroundColor: '#e1e1e1' })
  ]
  if (kind === 'number') {
    for (const [i, fact] of story.facts.entries()) {
      const y = 535 + 166 * i
      parts.push(amountAt(80, y, 920, fact.value, fact.unit === 'sats' ? 'sats' : '', 72),
        textAt(82, y + 80, 920, 29, fact.label, { color: '#555555' }),
        box({ ...absolute(80, y + 137, 920, 2), backgroundColor: '#e1e1e1' }))
    }
  } else {
    const x = 190; const y = 550; const w = 790; const h = 420
    const max = Math.max(1, ...series.map(p => p.value))
    const step = Math.max(1, 10 ** Math.floor(Math.log10(max / 4)))
    const top = Math.ceil(max / (step * 4)) * step * 4
    const py = value => h * (1 - value / top)
    const paths = []
    for (let i = 0; i <= 4; i++) {
      const value = top * i / 4
      const yy = py(value)
      paths.push(el('path', { d: `M0 ${yy}H${w}`, stroke: i === 0 ? '#777777' : '#e1e1e1', strokeWidth: 2 }))
      parts.push(textAt(20, y + yy - 14, x - 35, 23, `${compact(value)}${money ? ' sats' : ''}`, { justifyContent: 'flex-end', color: '#555555' }))
    }
    if (!money) parts.push(textAt(x, y - 36, w, 24, unit, { color: '#555555' }))
    if (kind === 'compare' || kind === 'bar') {
      const stride = w / series.length
      const bw = Math.min(230, stride * 0.62)
      series.forEach((p, i) => {
        const cx = stride * (i + 0.5)
        const yy = py(p.value)
        paths.push(el('rect', { x: cx - bw / 2, y: yy, width: bw, height: h - yy, fill: kind === 'compare' && i === 0 ? '#888888' : '#ffcc00' }))
        if (kind === 'compare') parts.push(textAt(x + cx - stride / 2, y + yy - 37, stride, 24, `${num(p.value)}${money ? ' sats' : ''}`, { justifyContent: 'center', fontWeight: 700 }))
        parts.push(textAt(x + cx - stride / 2, y + h + 17, stride, 23, p.end ? `${shortDate(p.date)}–${shortDate(p.end)}` : shortDate(p.date), { justifyContent: 'center' }))
      })
    } else {
      const px = i => 15 + (w - 30) * i / Math.max(1, series.length - 1)
      const points = series.map((p, i) => `${px(i)} ${py(p.value)}`)
      const line = `M${points.join('L')}`
      if (kind === 'area') paths.push(el('path', { d: `${line}L${px(series.length - 1)} ${h}L${px(0)} ${h}Z`, fill: '#ffcc00', fillOpacity: 0.78 }))
      paths.push(el('path', { d: line, stroke: '#8a6800', strokeWidth: 6, strokeLinejoin: 'round', strokeLinecap: 'round', fill: 'none' }))
      const labels = new Set([0, Math.round((series.length - 1) / 3), Math.round((series.length - 1) * 2 / 3), series.length - 1])
      for (const i of labels) parts.push(textAt(x + px(i) - 54, y + h + 17, 108, 23, shortDate(series[i].date), { justifyContent: 'center' }))
    }
    parts.push(el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, style: absolute(x, y, w, h) }, ...paths))
    if (story.comparison) parts.push(textAt(70, 1060, 940, 34, story.comparison, { justifyContent: 'center', fontWeight: 700 }))
  }
  parts.push(box({ ...absolute(70, 1140, 940, 2), backgroundColor: '#e1e1e1' }),
    textAt(72, 1165, 920, 23, story.caveat, { color: '#555555' }),
    ...(kind === 'number' ? [textAt(72, 1228, 720, 21, 'Item creations are paid action groups; unique zappers count standard ZAP users only.', { color: '#555555' })] : []),
    textAt(72, 1300, 720, 23, 'Source: Stacker News public aggregates', { fontWeight: 700 }))
  return box({ width: CARD_WIDTH, height: CARD_HEIGHT, backgroundColor: '#ffffff', color: '#191919', position: 'relative' }, ...parts)
}

export async function renderStatsCard (story, { imageResponse: ImageResponse } = {}) {
  if (!ImageResponse) {
    const mod = await import('next/og.js')
    ImageResponse = mod.ImageResponse || mod.default?.ImageResponse
  }
  const response = new ImageResponse(statsElement(story), { width: CARD_WIDTH, height: CARD_HEIGHT, renderer: 'resvg' })
  if (!response.ok) throw Error('Statistics renderer failed')
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > 4 * 1024 * 1024 || bytes.length < 24 || rasterMime(bytes) !== 'image/png' || bytes.readUInt32BE(16) !== CARD_WIDTH || bytes.readUInt32BE(20) !== CARD_HEIGHT) throw Error('Invalid statistics PNG')
  const headline = `${story.title}: ${num(story.headline)} ${story.unit}; ${story.detail}. ${story.period}. ${story.caveat}`
  const details = story.facts ? story.facts.map(f => `${f.label}: ${num(f.value)}`).join('; ') : story.series.map(p => `${p.date}${p.end ? `–${p.end}` : ''}: ${num(p.value)}${story.unit === 'sats' ? ' sats' : ''}`).join('; ')
  // Alt text has a 1000-character limit. Keep the entire summary; include
  // all exact chart points only when they fit (never truncate a number).
  return { bytes, mime: 'image/png', alt: `${headline} ${details}`.length <= 1000 ? `${headline} ${details}` : headline }
}
