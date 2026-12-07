import { createHmac } from 'node:crypto'
import models from '@/api/models'

const TYPES = { ZAP: 'zap', BOOST: 'boost', DOWN_ZAP: 'downzap' }
const BUCKET_MS = 10_000
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_EVENTS = 100

function parseSince (value) {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(value)
  if (!match) return NaN
  const iso = `${match[1]}.${(match[2] || '').padEnd(3, '0')}Z`
  const time = Date.parse(iso)
  return Number.isFinite(time) && new Date(time).toISOString() === iso ? time : NaN
}

export default async function recentZaps (req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }

  const { limit = '50', since } = req.query
  const end = Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS
  const start = end - DAY_MS
  const sinceMs = since === undefined ? start : parseSince(since)
  if (Object.keys(req.query).some(key => key !== 'limit' && key !== 'since') ||
      typeof limit !== 'string' || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > MAX_EVENTS ||
      !Number.isFinite(sinceMs)) {
    return res.status(400).json({ error: 'Expected limit (1–100) and/or since (UTC ISO timestamp)' })
  }

  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) return res.status(503).json({ error: 'Feed unavailable' })

  // Filter on published bucket times so polling cannot probe an exact settlement time.
  const from = Math.max(start, Math.ceil(sinceMs / BUCKET_MS) * BUCKET_MS)
  try {
    const rows = from >= end
      ? []
      : await models.payIn.findMany({
        where: {
          payInState: 'PAID',
          payInType: { in: Object.keys(TYPES) },
          payInStateChangedAt: { gte: new Date(from), lt: new Date(end) }
        },
        orderBy: [{ payInStateChangedAt: 'desc' }, { id: 'desc' }],
        take: MAX_EVENTS,
        select: { id: true, mcost: true, payInType: true, payInStateChangedAt: true }
      })
    const events = rows.map(({ id, mcost, payInType, payInStateChangedAt }) => ({
      id: createHmac('sha256', secret).update(`recent-zaps:v1:${id}`).digest('hex'),
      msats: mcost.toString(),
      timestamp: new Date(Math.floor(payInStateChangedAt.getTime() / BUCKET_MS) * BUCKET_MS).toISOString(),
      type: TYPES[payInType]
    }))
    // Apply limit after sorting so smaller requests do not reveal settlement order inside a bucket.
    events.sort((a, b) => b.timestamp.localeCompare(a.timestamp) || a.id.localeCompare(b.id))
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cache-Control', 'public, max-age=5, s-maxage=10, stale-while-revalidate=10')
    return res.status(200).json(events.slice(0, Number(limit)))
  } catch {
    return res.status(500).json({ error: 'Feed unavailable' })
  }
}
