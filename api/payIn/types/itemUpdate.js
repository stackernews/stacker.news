import { PAID_ACTION_PAYMENT_METHODS } from '@/lib/constants'
import { uploadFees } from '../../resolvers/upload'
import { getItemMentions, getMentions, getSubs, performBotBehavior } from '../lib/item'
import { extractMentions } from '@/lib/lexical/server/mentions'
import { notifyItemMention, notifyMention } from '@/lib/webPush'
import { getRedistributedPayOutCustodialTokens } from '../lib/payOutCustodialTokens'
import { satsToMsats, msatsToSats } from '@/lib/format'
import * as MEDIA_UPLOAD from './mediaUpload'
import { getBeneficiariesMcost } from '../lib/beneficiaries'
import { getItem } from '@/api/resolvers/item'
import { subsDiff } from '@/lib/subs'
import { getTempImgproxyUrls } from '../lib/upload'
export const anonable = true

export const paymentMethods = [
  PAID_ACTION_PAYMENT_METHODS.FEE_CREDIT,
  PAID_ACTION_PAYMENT_METHODS.REWARD_SATS,
  PAID_ACTION_PAYMENT_METHODS.PESSIMISTIC
]

async function getMcost (models, { id, uploadIds, bio, newSubs, parentId }, { me }) {
  // the only reason updating items costs anything is when it has new uploads
  const old = await models.item.findUnique({
    where: {
      id: parseInt(id)
    }
  })

  const { totalFeesMsats } = await uploadFees(uploadIds, { models, me })

  let mcost = 0n
  const addedSubs = subsDiff(newSubs, old.subNames)
  if (!parentId && addedSubs.length > 0) {
    if (old.boost > 0) {
      throw new Error('cannot move boosted items into different territories')
    }
    for (const subName of addedSubs) {
      const sub = newSubs.find(sub => sub.name === subName)
      mcost += satsToMsats(sub.baseCost)
    }
  }

  if ((mcost > 0 || totalFeesMsats > 0) && !old.paidAt) {
    throw new Error('cannot increase item cost with unpaid invoice')
  }

  return mcost
}

export async function getInitial (models, { id, uploadIds, bio, subNames }, { me }) {
  const old = await models.item.findUnique({ where: { id: parseInt(id) } })
  const subs = await getSubs(models, { subNames, parentId: old.parentId })
  const baseMcost = await getMcost(models, { id, uploadIds, bio, newSubs: subs, parentId: old.parentId }, { me })

  // for post updates, when a sub is added, it contributes to the cost
  // we populate the mcost so that the new sub gets their proportional share of the revenue
  // for reply updates, they can't change subs, so we don't populate the mcost
  const subsWithCosts = old.parentId
    ? subs
    : subs.map(sub => ({
      ...sub,
      mcost: old.subNames?.includes(sub.name) ? 0n : satsToMsats(sub.baseCost ?? 1)
    }))
  const beneficiaries = []
  if (uploadIds.length > 0) {
    beneficiaries.push(await MEDIA_UPLOAD.getInitial(models, { uploadIds }, { me, subs }))
  }
  const mcost = baseMcost + getBeneficiariesMcost(beneficiaries)
  const payOutCustodialTokens = getRedistributedPayOutCustodialTokens({ subs: subsWithCosts, mcost, beneficiaries })

  return {
    payInType: 'ITEM_UPDATE',
    userId: me?.id,
    mcost,
    payOutCustodialTokens,
    itemPayIn: { itemId: parseInt(id) },
    beneficiaries
  }
}

export async function onBegin (tx, payInId, args) {
  const { id, uploadIds = [], options: pollOptions = [], forwardUsers: itemForwards = [], subNames = [], ...data } = args
  const payIn = await tx.payIn.findUnique({ where: { id: payInId } })

  const old = await tx.item.findUnique({
    where: { id: parseInt(id) },
    include: {
      threadSubscriptions: true,
      mentions: true,
      itemForwards: true,
      itemReferrers: true,
      itemUploads: true
    }
  })

  // createMany is the set difference of the new - old
  // deleteMany is the set difference of the old - new
  // updateMany is the intersection of the old and new
  const difference = (a = [], b = [], key = 'userId') => a.filter(x => !b.find(y => y[key] === x[key]))
  const intersectionMerge = (a = [], b = [], key) => a.filter(x => b.find(y => y.userId === x.userId))
    .map(x => ({ [key]: x[key], ...b.find(y => y.userId === x.userId) }))

  const { userNames, itemIds } = extractMentions(args.text)
  const mentions = await getMentions(tx, { names: userNames, userId: args.userId })
  const itemMentions = await getItemMentions(tx, { itemIds, userId: args.userId })
  const itemUploads = uploadIds.map(id => ({ uploadId: id }))

  const newUploadIds = difference(itemUploads, old.itemUploads, 'uploadId').map(({ uploadId }) => uploadId)
  const imgproxyUrls = await getTempImgproxyUrls(tx, newUploadIds, old.imgproxyUrls)

  // if it has changed concurrently
  // update cost if the update has a cost (e.g., moving to new territory ... or adding images)
  const additionalCost = msatsToSats(payIn.mcost)
  await tx.item.update({
    where: { id: parseInt(id) },
    data: {
      ...data,
      ...(additionalCost > 0 && { cost: { increment: additionalCost } }),
      imgproxyUrls,
      pollOptions: {
        createMany: {
          data: pollOptions?.map(option => ({ option }))
        }
      },
      subs: {
        create: subsDiff(subNames, old.subNames).map(subName => ({ subName })),
        deleteMany: {
          subName: {
            in: subsDiff(old.subNames, subNames)
          }
        }
      },
      itemUploads: {
        create: difference(itemUploads, old.itemUploads, 'uploadId').map(({ uploadId }) => ({ uploadId })),
        deleteMany: {
          uploadId: {
            in: difference(old.itemUploads, itemUploads, 'uploadId').map(({ uploadId }) => uploadId)
          }
        }
      },
      itemForwards: {
        deleteMany: {
          userId: {
            in: difference(old.itemForwards, itemForwards).map(({ userId }) => userId)
          }
        },
        createMany: {
          data: difference(itemForwards, old.itemForwards)
        },
        update: intersectionMerge(old.itemForwards, itemForwards, 'id').map(({ id, ...data }) => ({
          where: { id },
          data
        }))
      },
      threadSubscriptions: {
        deleteMany: {
          userId: {
            in: difference(old.itemForwards, itemForwards).map(({ userId }) => userId)
          }
        },
        createMany: {
          data: difference(itemForwards, old.itemForwards).map(({ userId }) => ({ userId }))
        }
      },
      mentions: {
        deleteMany: {
          userId: {
            in: difference(old.mentions, mentions).map(({ userId }) => userId)
          }
        },
        createMany: {
          data: difference(mentions, old.mentions)
        }
      },
      itemReferrers: {
        deleteMany: {
          refereeId: {
            in: difference(old.itemReferrers, itemMentions, 'refereeId').map(({ refereeId }) => refereeId)
          }
        },
        create: difference(itemMentions, old.itemReferrers, 'refereeId')
      }
    }
  })

  // propagate additional cost to ancestors if this is a comment with increased cost
  // NOTE: ancestors are ORDER BY id for consistent lock ordering to prevent deadlocks
  if (additionalCost > 0 && old.parentId) {
    await tx.$executeRaw`
      UPDATE "Item"
      SET "commentCost" = "Item"."commentCost" + ${additionalCost}::INTEGER
      FROM (
        SELECT id FROM "Item"
        WHERE path @> (SELECT path FROM "Item" WHERE id = ${parseInt(id)}::INTEGER)
          AND id <> ${parseInt(id)}::INTEGER
        ORDER BY id
      ) AS ancestors
      WHERE "Item".id = ancestors.id`
  }

  await tx.$executeRaw`
    INSERT INTO pgboss.job (name, data, retrylimit, retrydelay, retrybackoff, startafter, keepuntil)
    VALUES ('imgproxy', jsonb_build_object('id', ${id}::INTEGER), 21, 30, true,
              now() + interval '5 seconds', now() + interval '1 day')`
  await tx.$executeRaw`
    INSERT INTO pgboss.job (name, data, retrylimit, retrydelay, retrybackoff)
    VALUES ('embeds', jsonb_build_object('id', ${id}::INTEGER), 5, 60, true)`

  await performBotBehavior(tx, args)

  return await getItem(null, { id }, { models: tx, me: { id: old.userId } })
}

export async function onPaidSideEffects (models, payInId) {
  const { item } = await models.itemPayIn.findUnique({
    where: { payInId },
    include: {
      item: {
        include: {
          mentions: true,
          itemReferrers: { include: { refereeItem: true } },
          user: true
        }
      }
    }
  })
  // compare timestamps to only notify if mention or item referral was just created to avoid duplicates on edits
  for (const { userId, createdAt } of item.mentions) {
    if (item.updatedAt.getTime() !== createdAt.getTime()) continue
    notifyMention({ models, item, userId }).catch(console.error)
  }
  for (const { refereeItem, createdAt } of item.itemReferrers) {
    if (item.updatedAt.getTime() !== createdAt.getTime()) continue
    notifyItemMention({ models, referrerItem: item, refereeItem }).catch(console.error)
  }
}

export async function describe (models, payInId) {
  const { item } = await models.itemPayIn.findUnique({ where: { payInId }, include: { item: true } })
  return `SN: update ${item.parentId ? `reply #${item.id} to #${item.parentId}` : `post #${item.id}`}`
}
