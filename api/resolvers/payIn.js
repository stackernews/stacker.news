import { USER_ID, PAY_IN_NOTIFICATION_TYPES, WALLET_MAX_RETRIES, WALLET_RETRY_BEFORE_MS } from '@/lib/constants'
import { GqlAuthenticationError, GqlInputError } from '@/lib/error'
import { verifyHmac } from './wallet'
import { payInCancel, payInFailed } from '../payIn/transitions'
import { retry } from '../payIn'
import { payInTypesSql } from '../payIn/lib/sql'
import { decodeCursor, LIMIT, nextCursorEncoded } from '@/lib/cursor'
import { getItem, getItemsById } from './item'
import { getSub } from './sub'
import { parseWalletId } from '@/wallets/server/resolvers/util'
import { Prisma } from '@prisma/client'
import { claimDueExternalSendChecks, EXTERNAL_TRANSACTION_INCLUDE } from '@/wallets/server/external-transactions'
import { assertLndAvailable } from '@/api/lnd/maintenance'
import { cachedFetcher } from '@/lib/fetch'

function payInResultType (payInType) {
  switch (payInType) {
    case 'ITEM_CREATE':
    case 'ITEM_UPDATE':
    case 'BOUNTY_PAYMENT':
      return 'Item'
    case 'ZAP':
    case 'DOWN_ZAP':
    case 'BOOST':
      return 'ItemAct'
    case 'POLL_VOTE':
      return 'PollVote'
    case 'TERRITORY_CREATE':
    case 'TERRITORY_UPDATE':
    case 'TERRITORY_BILLING':
    case 'TERRITORY_UNARCHIVE':
      return 'Sub'
  }
}

function isMine (payIn, { me }) {
  const meId = me?.id ?? USER_ID.anon
  return Number(meId) === Number(payIn.userId)
}

async function hydratePayInItems (payIns, { me, models }) {
  const visibleItemPayIns = payIns.filter(payIn =>
    payIn.itemPayIn && !(!isMine(payIn, { me }) && payIn.payInType === 'DOWN_ZAP'))
  if (visibleItemPayIns.length === 0) return

  const items = await getItemsById(
    visibleItemPayIns.map(payIn => payIn.itemPayIn.itemId),
    { me, models }
  )
  const itemMap = new Map(items.map(item => [Number(item.id), item]))

  for (const payIn of visibleItemPayIns) {
    payIn.item = itemMap.get(Number(payIn.itemPayIn.itemId)) || null
  }
}

// Page lightweight keys across both tables before hydrating either row shape.
function walletActivityTimelineQuery ({
  userId,
  time,
  offset,
  limit,
  authorizedProtocolIds,
  walletIdNumber
}) {
  const sourceLimit = limit + offset
  const walletSendFilter = authorizedProtocolIds
    ? Prisma.sql`
        AND EXISTS (
          SELECT 1
          FROM "PayInBolt11"
          WHERE "PayInBolt11"."payInId" = "PayIn"."id"
          AND "PayInBolt11"."protocolId" IN (${Prisma.join(authorizedProtocolIds)})
        )`
    : Prisma.empty
  const walletReceiveFilter = authorizedProtocolIds
    ? Prisma.sql`
        AND EXISTS (
          SELECT 1
          FROM "PayOutBolt11"
          WHERE "PayOutBolt11"."payInId" = "PayIn"."id"
          AND "PayOutBolt11"."protocolId" IN (${Prisma.join(authorizedProtocolIds)})
        )`
    : Prisma.empty
  const receivePredicate = authorizedProtocolIds
    ? Prisma.sql`AND "PayIn"."payInState" = 'PAID'`
    : Prisma.sql`
        AND (
          EXISTS (
            SELECT 1
            FROM "RefundCustodialToken"
            WHERE "RefundCustodialToken"."payInId" = "PayIn"."id"
              AND "PayIn"."userId" = ${userId}
          ) OR
          EXISTS (
            SELECT 1
            FROM "PayOutBolt11"
            WHERE "PayOutBolt11"."payInId" = "PayIn"."id"
              AND "PayOutBolt11"."userId" = ${userId}
              AND "PayIn"."payInState" = 'PAID'
          ) OR
          EXISTS (
            SELECT 1
            FROM "PayOutCustodialToken"
            WHERE "PayOutCustodialToken"."payInId" = "PayIn"."id"
              AND "PayOutCustodialToken"."userId" = ${userId}
              AND "PayIn"."payInState" = 'PAID'
          ) OR
          EXISTS (
            SELECT 1
            FROM "PayIn" donation
            WHERE donation."benefactorId" = "PayIn"."id"
              AND donation."userId" = ${userId}
              AND donation."payInType" = 'DONATE'
              AND donation."payInState" = 'PAID'
              AND "PayIn"."payInType" = 'ZAP'
              AND "PayIn"."payInState" = 'PAID'
          )
        )`
  const externalWalletFilter = walletIdNumber !== null
    ? Prisma.sql`AND "walletId" = ${walletIdNumber}`
    : Prisma.empty

  // Each leg's ORDER BY must match the merged ORDER BY restricted to that leg,
  // or its LIMIT can cut a row that belonged on the page.
  return Prisma.sql`
    SELECT src, id, "sortTime", "isSend"
    FROM (
      (
        SELECT 'PAYIN' AS src, "PayIn".id, "PayIn"."created_at" AS "sortTime", true AS "isSend"
        FROM "PayIn"
        WHERE "PayIn"."userId" = ${userId}
          AND "PayIn"."benefactorId" IS NULL
          AND "PayIn"."mcost" > 0
          AND "PayIn"."payInType" NOT IN ('PROXY_PAYMENT')
          AND "PayIn"."created_at" <= ${time}
          ${walletSendFilter}
        ORDER BY "sortTime" DESC, "PayIn"."id" DESC
        LIMIT ${sourceLimit}
      )
      UNION ALL
      (
        SELECT 'PAYIN' AS src, "PayIn".id, "PayIn"."payInStateChangedAt" AS "sortTime", false AS "isSend"
        FROM "PayIn"
        WHERE "PayIn"."benefactorId" IS NULL
          AND "PayIn"."mcost" > 0
          AND "PayIn"."payInStateChangedAt" <= ${time}
          ${walletReceiveFilter}
          ${receivePredicate}
        ORDER BY "sortTime" DESC, "PayIn"."id" DESC
        LIMIT ${sourceLimit}
      )
      UNION ALL
      (
        SELECT 'EXT' AS src, "ExternalTransaction".id,
               "created_at" AS "sortTime", "direction" = 'SEND' AS "isSend"
        FROM "ExternalTransaction"
        WHERE "userId" = ${userId}
          ${externalWalletFilter}
          AND "created_at" <= ${time}
        ORDER BY "sortTime" DESC, "isSend" ASC, "id" DESC
        LIMIT ${sourceLimit}
      )
    ) merged
    ORDER BY "sortTime" DESC, "isSend" ASC, id DESC, src DESC
    OFFSET ${offset}
    LIMIT ${limit}`
}

// Hydrate both tables, then replay the sort keys to preserve UNION order.
async function hydrateWalletActivity (keys, { me, models }) {
  const payInIds = keys.filter(({ src }) => src === 'PAYIN').map(({ id }) => id)
  const extIds = keys.filter(({ src }) => src === 'EXT').map(({ id }) => id)

  const [payIns, exts] = await Promise.all([
    payInIds.length
      ? getPayInFull({ models, query: Prisma.sql`SELECT * FROM "PayIn" WHERE "id" IN (${Prisma.join(payInIds)})` })
      : [],
    extIds.length
      ? models.externalTransaction.findMany({ where: { id: { in: extIds } }, include: EXTERNAL_TRANSACTION_INCLUDE })
      : []
  ])

  await hydratePayInItems(payIns, { me, models })

  const rowByKey = new Map()
  for (const payIn of payIns) rowByKey.set(`PAYIN:${payIn.id}`, { ...payIn, __typename: 'PayIn' })
  for (const tx of exts) rowByKey.set(`EXT:${tx.id}`, { ...tx, __typename: 'ExternalTransaction' })

  return keys
    .map(({ src, id, isSend }) => {
      const row = rowByKey.get(`${src}:${id}`)
      return row && { ...row, isSend }
    })
    .filter(Boolean)
}

function walletInfoFromProtocol (protocol, role) {
  return {
    walletId: protocol.wallet.id,
    walletName: protocol.wallet.template.name,
    protocolId: protocol.id,
    protocolName: protocol.name,
    role
  }
}

export async function getPayIn (parent, { id }, { me, models }) {
  const payIn = (await getPayInFull({
    models,
    // Donation children are funded by their zap, not a separate wallet payment.
    // Resolve child links to that zap without a second fetch.
    query: Prisma.sql`
      SELECT * FROM "PayIn" WHERE id = (
        SELECT COALESCE(zap.id, requested.id)
        FROM "PayIn" requested
        LEFT JOIN "PayIn" zap ON zap.id = requested."benefactorId"
          AND requested."payInType" = 'DONATE' AND zap."payInType" = 'ZAP'
        WHERE requested.id = ${id}
      )`
  }))[0]

  if (!payIn) {
    throw new Error('PayIn not found')
  }

  const meId = me?.id ?? USER_ID.anon
  if (Number(payIn.userId) !== Number(meId) &&
    !payIn.payOutCustodialTokens.some(token => Number(token.userId) === Number(meId)) &&
    Number(payIn.payOutBolt11?.userId) !== Number(meId) &&
    !(me && payIn.payInType === 'ZAP' && payIn.beneficiaries.some(child =>
      child.payInType === 'DONATE' && isMine(child, { me })))) {
    throw new GqlAuthenticationError()
  }
  return payIn
}

export default {
  Query: {
    payIn: getPayIn,
    // public feed of recently completed zaps, boosts and downzaps without any
    // payer, payee or item details; consumers poll and dedupe by id
    zapFeed: cachedFetcher(async function fetchZapFeed (parent, args, { models }) {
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
    }),
    satistics: async (parent, { cursor, walletId }, { models, me }) => {
      if (!me) {
        throw new GqlAuthenticationError()
      }
      const userId = me.id
      const walletIdNumber = walletId != null ? parseWalletId(walletId) : null

      // When filtering by wallet, pre-resolve the wallet's protocol IDs once
      // (with explicit ownership)
      let authorizedProtocolIds = null
      if (walletIdNumber !== null) {
        const protocols = await models.walletProtocol.findMany({
          where: { walletId: walletIdNumber, wallet: { userId } },
          select: { id: true }
        })
        if (protocols.length === 0) {
          // Wallet does not exist, is not owned by the caller, or has no
          // protocols. Either way, there is no activity to surface.
          return { txs: [], cursor: null }
        }
        authorizedProtocolIds = protocols.map(p => p.id)
      }

      const decodedCursor = decodeCursor(cursor)
      const keys = await models.$queryRaw(walletActivityTimelineQuery({
        userId,
        time: decodedCursor.time,
        offset: decodedCursor.offset,
        limit: LIMIT,
        authorizedProtocolIds,
        walletIdNumber
      }))

      const txs = await hydrateWalletActivity(keys, { me, models })

      return {
        txs,
        // A row can vanish during hydration without ending pagination early.
        cursor: keys.length === LIMIT ? nextCursorEncoded(decodedCursor) : null
      }
    },
    failedPayIns: async (parent, args, { me, models }) => {
      if (!me) {
        throw new GqlAuthenticationError()
      }
      return await models.$queryRaw`
          -- payIns whose most recent attempt failed, are not retried enough times yet,
          -- are not too old, and weren't manually cancelled
          SELECT "PayIn".*
          FROM "PayIn"
          WHERE "PayIn"."payInState" = 'FAILED'
          AND "PayIn"."payInType" IN (${payInTypesSql(PAY_IN_NOTIFICATION_TYPES)})
          AND "PayIn"."userId" = ${me.id}
          AND "PayIn"."successorId" IS NULL
          AND "PayIn"."benefactorId" IS NULL
          AND "PayIn"."payInFailureReason" <> 'USER_CANCELLED'
          AND "PayIn"."payInStateChangedAt" > now() - ${`${WALLET_RETRY_BEFORE_MS} milliseconds`}::interval
          AND "PayIn"."retryCount" < ${WALLET_MAX_RETRIES}
          ORDER BY "PayIn"."payInStateChangedAt" ASC`
    },
    pendingExternalSendTransactions: async (parent, args, { me, models }) => {
      if (!me) throw new GqlAuthenticationError()
      return await claimDueExternalSendChecks(models, {
        userId: me.id
      })
    }
  },
  Mutation: {
    cancelPayInBolt11: async (parent, { hash, hmac, userCancel }, { models, me, boss, lnd }) => {
      assertLndAvailable()
      const payInBolt11 = await models.PayInBolt11.findUnique({ where: { hash } })
      if (me && !hmac) {
        if (!payInBolt11) throw new GqlInputError('bolt11 not found')
        if (payInBolt11.userId !== me.id) throw new GqlInputError('not ur bolt11')
      } else {
        verifyHmac(hash, hmac)
      }
      await payInCancel({
        data: {
          payInId: payInBolt11.payInId,
          payInFailureReason: userCancel ? 'USER_CANCELLED' : 'SYSTEM_CANCELLED'
        },
        models,
        me,
        boss,
        lnd
      })
      return await payInFailed({
        data: {
          payInId: payInBolt11.payInId
        },
        models,
        me,
        boss,
        lnd
      })
    },
    retryPayIn: async (parent, { payInId, sendProtocolId }, { models, me }) => {
      return await retry(payInId, { me, sendProtocolId })
    }
  },
  ExternalTransaction: {
    providerRequestId: transaction => transaction.direction === 'SEND'
      ? transaction.verificationContext?.providerRequestId
      : null,
    status: transaction => transaction.outcome ?? (
      transaction.direction !== 'SEND' &&
        Date.now() >= new Date(transaction.invoiceExpiresAt).getTime()
        ? 'EXPIRED'
        : 'PENDING'
    ),
    statusChangedAt: transaction => {
      if (transaction.outcome == null) {
        return transaction.direction !== 'SEND' &&
          Date.now() >= new Date(transaction.invoiceExpiresAt).getTime()
          ? transaction.invoiceExpiresAt
          : transaction.createdAt
      }
      return transaction.outcome === 'EXPIRED'
        ? transaction.invoiceExpiresAt
        : transaction.updatedAt
    },
    walletInfo: (transaction, args, { me }) => {
      if (!me || Number(me.id) === USER_ID.anon) {
        return null
      }
      const { protocol } = transaction
      if (!protocol) return null

      return walletInfoFromProtocol(protocol, transaction.direction)
    }
  },
  PayIn: {
    isSend: (payIn, args, { me }) => payIn.isSend ??
      (payIn.payInType === 'PROXY_PAYMENT' ? false : isMine(payIn, { me })),
    // Statistics/detail reads already load children. Never expose another viewer's attribution.
    beneficiaries: (payIn, args, { me }) => me && Number(me.id) !== USER_ID.anon
      ? (payIn.beneficiaries ?? []).filter(child => isMine(child, { me }))
      : [],
    payerPrivates: (payIn, args, { models, me }) => {
      if (!isMine(payIn, { me })) {
        return null
      }
      return payIn
    },
    payInBolt11Public: (payIn, args, { models, me }) => {
      if (!payIn.payInBolt11) {
        return null
      }
      return { msats: payIn.payInBolt11?.msatsReceived ?? payIn.payInBolt11?.msatsRequested }
    },
    payOutBolt11Public: (payIn, args, { models, me }) => {
      if (!payIn.payOutBolt11) {
        return null
      }
      return { msats: payIn.payOutBolt11?.msats }
    },
    payeePrivates: (payIn, args, { models, me }) => {
      // if I'm logged in, and the payOutBolt11 is mine, let them see it
      if (!me || !payIn.payOutBolt11 || Number(payIn.payOutBolt11.userId) !== Number(me.id)) {
        return null
      }
      return payIn
    },
    item: async (payIn, args, { models, me }) => {
      // downzaps are private to the payer
      if (!payIn.itemPayIn || (!isMine(payIn, { me }) && payIn.payInType === 'DOWN_ZAP')) {
        return null
      }
      if (typeof payIn.item !== 'undefined') {
        return payIn.item
      }
      return await getItem(payIn, { id: payIn.itemPayIn.itemId }, { me, models })
    },
    walletInfo: async (payIn, args, { models, me }) => {
      if (typeof payIn.walletInfo !== 'undefined') {
        return payIn.walletInfo
      }
      if (!me || Number(me.id) === USER_ID.anon) {
        return null
      }

      const protocolCandidates = [
        { protocolId: payIn.payInBolt11?.protocolId, role: 'SEND' },
        { protocolId: payIn.payOutBolt11?.protocolId, role: 'RECEIVE' }
      ]
        .filter(({ protocolId }) => protocolId)
        .map(({ protocolId, role }) => ({ protocolId: Number(protocolId), role }))

      if (!protocolCandidates.length) {
        return null
      }

      const protocols = await models.walletProtocol.findMany({
        where: {
          id: {
            in: protocolCandidates.map(({ protocolId }) => protocolId)
          },
          wallet: {
            userId: Number(me.id)
          }
        },
        include: {
          wallet: {
            include: {
              template: true
            }
          }
        }
      })

      for (const { protocolId, role } of protocolCandidates) {
        const protocol = protocols.find(protocol => protocol.id === protocolId)
        if (!protocol) continue

        return walletInfoFromProtocol(protocol, role)
      }

      return null
    },
    payOutCustodialTokens: async (payIn, args, { models, me }) => {
      const loaded = Array.isArray(payIn.payOutCustodialTokens) &&
        Array.isArray(payIn.beneficiaries) &&
        payIn.beneficiaries.every(b => Array.isArray(b.payOutCustodialTokens))
      let payOutCustodialTokens = loaded
        ? [...payIn.payOutCustodialTokens, ...payIn.beneficiaries.flatMap(b => b.payOutCustodialTokens)]
        : await models.payOutCustodialToken.findMany({
          where: { OR: [{ payInId: payIn.id }, { payIn: { benefactorId: payIn.id } }] },
          orderBy: { id: 'asc' }
        })

      // obscure rewards if they are not mine
      if (payIn.payInType === 'REWARDS') {
        const meId = Number(me.id)
        const myReward = payOutCustodialTokens.find(t => t.payOutType === 'REWARD' && Number(t.userId) === Number(meId))
        const remainingOtherReward = payOutCustodialTokens.find(t => t.payOutType === 'REWARD' && Number(t.userId) !== Number(meId))
        const visibleRewards = myReward ? [myReward] : []
        if (remainingOtherReward) {
          const remainingRewardMtokens = BigInt(payIn.mcost) - BigInt(myReward?.mtokens ?? 0)
          if (remainingRewardMtokens > 0) {
            visibleRewards.push({
              id: remainingOtherReward.id,
              payOutType: 'REWARD',
              mtokens: remainingRewardMtokens,
              custodialTokenType: 'SATS'
            })
          }
        }
        return visibleRewards
      }

      // if this is a zap, we can see the routing fee and rewards pool
      if (!payIn.payOutBolt11 || isMine(payIn.payOutBolt11, { me })) {
        return payOutCustodialTokens
      }

      // if it's not mine, we need to hide the routing fee
      // by removing the routing fee and adding the amount to the rewards pool
      const routingFee = payOutCustodialTokens.find(t => t.payOutType === 'ROUTING_FEE')
      const rewardsPool = payOutCustodialTokens.find(t => t.payOutType === 'REWARDS_POOL' && t.payInId === payIn.id)
      if (routingFee && rewardsPool) {
        // Mask the fee on a copy of the parent's reward, never the donation.
        payOutCustodialTokens = payOutCustodialTokens
          .filter(t => t.payOutType !== 'ROUTING_FEE')
          .map(t => t === rewardsPool ? { ...t, mtokens: BigInt(t.mtokens) + BigInt(routingFee.mtokens) } : t)
      }

      return payOutCustodialTokens
    }
  },
  PayInBolt11: {
    preimage: (payInBolt11, args, { models, me }) => {
      // do not reveal the preimage if the invoice is not confirmed
      if (!payInBolt11.confirmedAt) {
        return null
      }
      return payInBolt11.preimage
    }
  },
  PayOutCustodialToken: {
    privates: (payOutCustodialToken, args, { models, me }) => {
      if (!isMine(payOutCustodialToken, { me })) {
        return null
      }
      return payOutCustodialToken
    },
    sometimesPrivates: (payOutCustodialToken, args, { models, me }) => {
      if (!isMine(payOutCustodialToken, { me }) && payOutCustodialToken.payOutType !== 'ZAP') {
        return null
      }
      return payOutCustodialToken
    },
    sub: async (payOutCustodialToken, args, { models }) => {
      if (payOutCustodialToken.sub) {
        return payOutCustodialToken.sub
      }
      if (payOutCustodialToken.subPayOutCustodialToken) {
        return payOutCustodialToken.subPayOutCustodialToken.sub
      }
      if (payOutCustodialToken.subId == null) {
        return null
      }
      return await models.sub.findUnique({ where: { id: payOutCustodialToken.subId } })
    }
  },
  PayerPrivates: {
    payInBolt11: async (payIn, args, { models, me }) => {
      if (typeof payIn.payInBolt11 !== 'undefined') {
        return payIn.payInBolt11
      }
      return await models.payInBolt11.findUnique({ where: { payInId: payIn.id } })
    },
    payInCustodialTokens: async (payIn, args, { models, me }) => {
      let payInCustodialTokens = payIn.payInCustodialTokens
      if (typeof payInCustodialTokens === 'undefined') {
        payInCustodialTokens = await models.payInCustodialToken.findMany({ where: { payInId: payIn.id } })
      }
      return payInCustodialTokens.map(token => ({
        ...token,
        mtokensAfter: isMine(payIn, { me }) ? token.mtokensAfter : null
      }))
    },
    refundCustodialTokens: async (payIn, args, { models, me }) => {
      let refundCustodialTokens = payIn.refundCustodialTokens
      if (typeof refundCustodialTokens === 'undefined') {
        refundCustodialTokens = await models.refundCustodialToken.findMany({ where: { payInId: payIn.id } })
      }
      return refundCustodialTokens.map(token => ({
        ...token,
        mtokensAfter: isMine(payIn, { me }) ? token.mtokensAfter : null
      }))
    },
    pessimisticEnv: async (payIn, args, { models, me }) => {
      if (typeof payIn.pessimisticEnv !== 'undefined') {
        return payIn.pessimisticEnv
      }
      return await models.pessimisticEnv.findUnique({ where: { payInId: payIn.id } })
    },
    result: (payIn, args, { models, me }) => {
      // if the payIn was paid pessimistically, the result is permanently in the pessimisticEnv
      const result = payIn.result || payIn.pessimisticEnv?.result
      if (result) {
        const __typename = payInResultType(payIn.payInType)
        if (payIn.payInType === 'BOUNTY_PAYMENT' && __typename === 'Item') {
          // Bounty result items should not carry item-creation payIn metadata.
          return { ...result, payIn: null, __typename }
        }
        if (payIn.payInType === 'ITEM_CREATE' && payIn.payInState === 'PAID') {
          return { ...result, paidAt: payIn.payInStateChangedAt, __typename }
        }
        return { ...result, __typename }
      }
      return null
    },
    invite: async (payIn, args, { models, me }) => {
      return payIn.payOutCustodialTokens.find(token => token.payOutType === 'INVITE_GIFT')?.user?.invite
    },
    sub: async (payIn, args, { models, me }) => {
      if (!payIn.subPayIn) {
        return null
      }
      return await getSub(payIn, { name: payIn.subPayIn.subName }, { models, me })
    }
  },
  PayeePrivates: {
    payOutBolt11: async (payIn, args, { models, me }) => {
      if (typeof payIn.payOutBolt11 !== 'undefined') {
        return payIn.payOutBolt11
      }
      return await models.payOutBolt11.findUnique({ where: { payInId: payIn.id } })
    }
  }
}

/*
  getPayInFull mimics a Prisma query with the same includes, but uses raw SQL
  so we can do more complex selection of payIns

  const INCLUDE_PAYOUT_CUSTODIAL_TOKENS = {
    include: {
      user: {
        include: {
          invite: true
        }
      },
      subPayOutCustodialToken: {
        include: {
          sub: true
        }
      }
    }
  }

  const INCLUDE = {
    payInBolt11: {
      include: {
        lud18Data: true,
        nostrNote: true,
        comment: true
      }
    },
    payOutBolt11: {
      include: {
        user: true
      }
    },
    pessimisticEnv: true,
    payInCustodialTokens: true,
    payOutCustodialTokens: INCLUDE_PAYOUT_CUSTODIAL_TOKENS,
    beneficiaries: {
      include: {
        payOutCustodialTokens: INCLUDE_PAYOUT_CUSTODIAL_TOKENS
      }
    },
    itemPayIn: true,
    subPayIn: true
  }
*/

async function getPayInFull ({ models, query, orderBy = Prisma.empty }) {
  return await models.$queryRaw`
    WITH payins AS (
      ${query}
    )
    SELECT
      p.*,
      p.created_at AS "createdAt",
      p.updated_at AS "updatedAt",
      pe."pessimisticEnv",
      ip."itemPayIn",
      sp."subPayIn",
      pib."payInBolt11",
      pob."payOutBolt11",
      pic."payInCustodialTokens",
      poct."payOutCustodialTokens",
      b."beneficiaries",
      rct."refundCustodialTokens"
    FROM payins p
    LEFT JOIN LATERAL (
      SELECT to_jsonb(x.*) AS "pessimisticEnv"
      FROM "PessimisticEnv" x
      WHERE x."payInId" = p.id
      ORDER BY x.id
      LIMIT 1
    ) pe ON true
    LEFT JOIN LATERAL (
      SELECT to_jsonb(x.*) AS "itemPayIn"
      FROM "ItemPayIn" x
      WHERE x."payInId" = p.id
      ORDER BY x.id
      LIMIT 1
    ) ip ON true
    LEFT JOIN LATERAL (
      SELECT to_jsonb(x.*) AS "subPayIn"
      FROM "SubPayIn" x
      WHERE x."payInId" = p.id
      ORDER BY x.id
      LIMIT 1
    ) sp ON true
    LEFT JOIN LATERAL (
      SELECT
        to_jsonb(pib.*)
        || jsonb_build_object(
            'lud18Data',  to_jsonb(pibl.*),
            'nostrNote',  to_jsonb(pin.*),
            'comment',    to_jsonb(picm.*)
          ) AS "payInBolt11"
      FROM "PayInBolt11" pib
      LEFT JOIN "PayInBolt11Lud18"     pibl ON pibl."payInBolt11Id" = pib.id
      LEFT JOIN "PayInBolt11NostrNote" pin  ON pin."payInBolt11Id"  = pib.id
      LEFT JOIN "PayInBolt11Comment"   picm ON picm."payInBolt11Id" = pib.id
      WHERE pib."payInId" = p.id
      ORDER BY pib.id
      LIMIT 1
    ) pib ON true
    LEFT JOIN LATERAL (
      SELECT
        to_jsonb(ob.*) || jsonb_build_object('user', to_jsonb(u.*)) AS "payOutBolt11"
      FROM "PayOutBolt11" ob
      JOIN users u ON u.id = ob."userId"
      WHERE ob."payInId" = p.id
      ORDER BY ob.id
      LIMIT 1
    ) pob ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(to_jsonb(x.*) ORDER BY x.id), '[]'::jsonb) AS "payInCustodialTokens"
      FROM "PayInCustodialToken" x
      WHERE x."payInId" = p.id
    ) pic ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(
              jsonb_agg(
                to_jsonb(o.*)
                || jsonb_build_object(
                      'user',
                        to_jsonb(u.*) || jsonb_build_object('invite', to_jsonb(inv.*)),
                      'subPayOutCustodialToken',
                        (
                          SELECT to_jsonb(spo.*) || jsonb_build_object('sub', to_jsonb(s.*))
                          FROM "SubPayOutCustodialToken" spo
                          JOIN "Sub" s ON s."id" = spo."subId"
                          WHERE spo."payOutCustodialTokenId" = o.id
                          LIMIT 1
                        )
                    )
                ORDER BY o.id
              ),
              '[]'::jsonb
            ) AS "payOutCustodialTokens"
      FROM "PayOutCustodialToken" o
      LEFT JOIN users u      ON u.id = o."userId"
      LEFT JOIN "Invite" inv ON inv.id = u."inviteId"
      WHERE o."payInId" = p.id
    ) poct ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(
              jsonb_agg(
                to_jsonb(benef.*)
                || jsonb_build_object(
                      'payOutCustodialTokens',
                        (
                          SELECT COALESCE(jsonb_agg(to_jsonb(po.*)
                            || jsonb_build_object('user', to_jsonb(u.*),
                            'subPayOutCustodialToken',
                              (SELECT to_jsonb(spo.*) || jsonb_build_object('sub', to_jsonb(s.*))
                                FROM "SubPayOutCustodialToken" spo
                                JOIN "Sub" s ON s."id" = spo."subId"
                                WHERE spo."payOutCustodialTokenId" = po.id
                                LIMIT 1
                              )
                            )
                          ORDER BY po.id), '[]'::jsonb)
                          FROM "PayOutCustodialToken" po
                          LEFT JOIN users u ON u.id = po."userId"
                          WHERE po."payInId" = benef.id
                        )
                    )
                ORDER BY benef.id
              ),
              '[]'::jsonb
            ) AS "beneficiaries"
      FROM "PayIn" benef
      WHERE benef."benefactorId" = p.id
    ) b ON true
    LEFT JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(to_jsonb(x.*) ORDER BY x.id), '[]'::jsonb) AS "refundCustodialTokens"
      FROM "RefundCustodialToken" x
      WHERE x."payInId" = p.id
    ) rct ON true
    ${orderBy}`
}
