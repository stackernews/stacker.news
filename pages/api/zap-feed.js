import models from '@/api/models'
import { cachedFetcher } from '@/lib/fetch'

// public feed of recently completed zaps, boosts and downzaps without any
// payer, payee or item details; consumers poll and dedupe by id
const fetchZapFeed = cachedFetcher(async function fetchZapFeed () {
  return await models.$queryRaw`
    SELECT id, "payInType" AS type, (mcost / 1000)::INTEGER AS sats,
      "payInStateChangedAt" AS "paidAt"
    FROM "PayIn"
    WHERE "payInState" = 'PAID'
    AND "payInType" IN ('ZAP', 'BOOST', 'DOWN_ZAP')
    ORDER BY "payInStateChangedAt" DESC, id DESC
    LIMIT 100`
}, {
  maxSize: 1,
  cacheExpiry: 5 * 1000,
  forceRefreshThreshold: 0, // serve stale while refreshing in the background
  keyGenerator: () => 'zapFeed'
})

export default async function handler (_req, res) {
  return res.status(200).json(await fetchZapFeed())
}
