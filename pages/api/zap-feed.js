import models from '@/api/models'
import { cachedFetcher } from '@/lib/fetch'

// public feed of recently completed payIns without any payer, payee or item
// details; consumers poll and dedupe by id
// - beneficiaries are skipped because their sats are already in their parent's
// - free payIns are skipped because nothing was paid
// - withdrawals are skipped because amount + time would let whoever was paid
//   tell the payer used an SN balance
const fetchZapFeed = cachedFetcher(async function fetchZapFeed () {
  return await models.$queryRaw`
    SELECT id, "payInType" AS type, (mcost / 1000)::INTEGER AS sats,
      "payInStateChangedAt" AS "paidAt"
    FROM "PayIn"
    WHERE "payInState" = 'PAID'
    AND "benefactorId" IS NULL
    AND mcost > 0
    AND "payInType" NOT IN ('WITHDRAWAL', 'AUTO_WITHDRAWAL')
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
