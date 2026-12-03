import { describe, test, before, after, mock } from 'node:test'
import { expect } from 'expect'
import { PrismaClient } from '@prisma/client'

mock.module('@/api/payIn', {
  namedExports: {
    retry: async () => {}
  },
  defaultExport: async () => {}
})
mock.module('@/api/lnd', {
  namedExports: {
    decodePaymentRequest: async () => {},
    payViaPaymentRequest: async () => {}
  },
  defaultExport: {}
})
mock.module('@/api/models', {
  defaultExport: {}
})
mock.module('./payIn.js', {
  namedExports: {
    getPayIn: async () => null
  },
  defaultExport: {}
})
mock.module('./wallet.js', {
  namedExports: {
    verifyHmac: () => false
  },
  defaultExport: {}
})
mock.module('@/wallets/server/external-transactions', {
  namedExports: {
    EXTERNAL_TRANSACTION_INCLUDE: {}
  }
})
mock.module('@/lib/webPush', {
  namedExports: {
    sendPushSubscriptionReply: async () => {},
    notifyTerritoryTransfer: async () => {}
  }
})
mock.module('@/lib/lexical/server/html', {
  namedExports: {
    lexicalHTMLGenerator: async () => ''
  }
})

const { default: notificationsResolver } = await import('./notifications.js')
const { default: userResolver } = await import('./user.js')

function extractItemDrivenBranches (query) {
  const unionStart = query.sql.indexOf('SELECT DISTINCT ON (id)')
  const outerSlice = query.sql.slice(unionStart)
  return {
    reply: outerSlice.split('UNION ALL').find(part => part.includes('FROM "ThreadSubscription"')),
    follow: outerSlice.split('UNION ALL').find(part => part.includes('JOIN "UserSubscription"')),
    territory: outerSlice.split('UNION ALL').find(part => part.includes('"TerritorySubscriptionBounds"')),
    mention: outerSlice.split('UNION ALL').find(part => part.includes('FROM "Mention"')),
    itemMention: outerSlice.split('UNION ALL').find(part => part.includes('FROM "ItemMention"'))
  }
}

describe('notifications SQL generation', () => {
  test('uses COALESCE(paidAt, created_at) and applies item filters before inner LIMIT', async () => {
    let capturedQuery
    const me = {
      id: 1,
      postsSatsFilter: 25,
      commentsSatsFilter: 5,
      noteAllDescendants: true,
      noteMentions: true,
      noteItemMentions: true,
      checkedNotesAt: new Date('2026-09-14T22:00:00Z')
    }

    const models = {
      $queryRaw: async (query) => {
        capturedQuery = query
        return []
      },
      user: {
        update: async () => me
      }
    }
    const ctx = {
      me: { id: me.id },
      models,
      userLoader: { load: async () => me },
      subLoader: { load: async () => null }
    }

    const cursor = Buffer.from(JSON.stringify({
      offset: 21,
      time: '2026-09-14T23:22:03.000Z'
    })).toString('base64')

    await notificationsResolver.Query.notifications(null, { cursor }, ctx)

    expect(capturedQuery).toBeDefined()
    const sql = capturedQuery.sql
    const subqueries = extractItemDrivenBranches(capturedQuery)

    // TerritoryPost uses COALESCE("Item"."paidAt", "Item".created_at) for sortTime, bounds, and ORDER BY
    expect(subqueries.territory).toBeDefined()
    expect(subqueries.territory).toContain('COALESCE("TerritoryItem"."paidAt", "TerritoryItem".created_at) AS "sortTime"')
    expect(subqueries.territory).toContain('COALESCE("Item"."paidAt", "Item".created_at) >= "SubSubscription".created_at')
    expect(subqueries.territory).toContain('COALESCE("Item"."paidAt", "Item".created_at) >= "TerritorySubscriptionBounds"."oldestCreatedAt"')
    expect(subqueries.territory).toContain('ORDER BY COALESCE("Item"."paidAt", "Item".created_at) DESC, "Item".id DESC')

    // Reply preserves r.created_at index predicates
    expect(subqueries.reply).toBeDefined()
    expect(subqueries.reply).toContain('r.created_at >= "ThreadSubscription".created_at')
    expect(subqueries.reply).toContain('r.created_at <')

    // Every item-driven subquery filters deleted, unpaid, sat-filtered, muted, and stopped items BEFORE inner LIMIT
    for (const [name, subquery] of Object.entries(subqueries)) {
      expect(subquery).toBeDefined()
      const limitIdx = subquery.lastIndexOf('LIMIT ')
      const beforeLimit = subquery.slice(0, limitIdx)
      expect(beforeLimit).toContain('"Item"."deletedAt" IS NULL')
      expect(beforeLimit).toContain('"Item"."paidAt" IS NOT NULL')
      expect(beforeLimit).toContain('"Item"."netInvestment" >=')
      expect(beforeLimit).toContain('FROM "Mute"')
      expect(beforeLimit).toContain('"Item".status <> \'STOPPED\'')
      expect(limitIdx).toBeGreaterThan(0)
      expect(name).toBeTruthy()
    }

    // Outer deduplication filters on sortTime rather than raw created_at
    expect(sql).toContain('WHERE "Item"."sortTime" <')
  })

  test('hasNewNotes checks COALESCE(paidAt, created_at) and subscription bounds for territory and user subs', async () => {
    const queries = []
    const me = {
      id: 1,
      postsSatsFilter: null,
      commentsSatsFilter: null,
      noteAllDescendants: true,
      noteItemSats: false,
      noteMentions: false,
      noteItemMentions: false,
      noteForwardedSats: false,
      noteEarning: false,
      noteDeposits: false,
      noteInvites: false,
      noteWithdrawals: false,
      noteCowboyHat: false,
      checkedNotesAt: new Date('2026-09-14T22:00:00Z'),
      foundNotesAt: null
    }

    const models = {
      $queryRaw: async (query) => {
        queries.push(query.sql)
        return [{ exists: false }]
      },
      $queryRawUnsafe: async () => [{ exists: false }],
      sub: { findFirst: async () => null },
      territoryTransfer: { findFirst: async () => null },
      reminder: { findFirst: async () => null },
      payIn: { findFirst: async () => null }
    }
    const ctx = {
      me: { id: me.id },
      models,
      userLoader: { load: async () => me },
      subLoader: { load: async () => null }
    }

    const result = await userResolver.Query.hasNewNotes(null, {}, ctx)
    expect(result).toBe(false)

    const userSubSql = queries.find(q => q.includes('FROM "UserSubscription"'))
    const subPostSql = queries.find(q => q.includes('FROM "SubSubscription"'))

    expect(userSubSql).toContain('COALESCE("Item"."paidAt", "Item".created_at) >')
    expect(userSubSql).toContain('"Item"."deletedAt" IS NULL')

    expect(subPostSql).toContain('COALESCE("Item"."paidAt", "Item".created_at) >')
    expect(subPostSql).toContain('COALESCE("Item"."paidAt", "Item".created_at) >= "SubSubscription".created_at')
    expect(subPostSql).toContain('"Item"."deletedAt" IS NULL')
  })
})

const testDbUrl = process.env.SN_TEST_DATABASE_URL

describe('notifications postgres integration', { skip: !testDbUrl }, () => {
  let prisma

  before(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: testDbUrl } }
    })
  })

  after(async () => {
    await prisma?.$disconnect()
  })

  test('includes delayed-paidAt territory posts, prevents inner LIMIT starvation, and deduplicates cleanly', async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE "ItemSub", "SubSubscription", "UserSubscription", "ThreadSubscription",
        "Reply", "Mention", "ItemMention", "Mute", "Item", "Sub", "users" RESTART IDENTITY CASCADE
    `)

    const ek = await prisma.user.create({
      data: {
        name: 'ek',
        postsSatsFilter: 50,
        commentsSatsFilter: 1,
        checkedNotesAt: new Date('2026-09-14T22:00:00Z')
      }
    })
    const bot = await prisma.user.create({ data: { name: 'haveibeenpwned_unoff' } })
    const k00b = await prisma.user.create({ data: { name: 'k00b' } })
    const muted = await prisma.user.create({ data: { name: 'muted_stacker' } })

    await prisma.sub.createMany({
      data: [
        { name: 'security', userId: ek.id, status: 'GRACE', rankingType: 'WOT', billingType: 'MONTHLY', billingCost: 50000, baseCost: 100, postsSatsFilter: 100 },
        { name: 'bitdevs', userId: k00b.id, status: 'ACTIVE', rankingType: 'WOT', billingType: 'MONTHLY', billingCost: 50000, baseCost: 10, postsSatsFilter: 10 }
      ]
    })

    await prisma.subSubscription.createMany({
      data: [
        { userId: ek.id, subName: 'security', createdAt: new Date('2024-02-22T00:00:00Z') },
        { userId: ek.id, subName: 'bitdevs', createdAt: new Date('2024-02-22T00:00:00Z') }
      ]
    })
    await prisma.mute.create({ data: { muterId: ek.id, mutedId: muted.id } })

    // 21 valid paid posts in ~bitdevs over the prior 20 hours
    for (let i = 1; i <= 21; i++) {
      const t = new Date(Date.UTC(2026, 8, 14, 22, 30, 0) - i * 30 * 60 * 1000)
      const item = await prisma.item.create({
        data: {
          title: `Bitdevs post ${i}`,
          userId: k00b.id,
          createdAt: t,
          paidAt: t,
          cost: 100,
          netInvestment: 100,
          subNames: ['bitdevs']
        }
      })
      await prisma.itemSub.create({ data: { itemId: item.id, subName: 'bitdevs', createdAt: t } })
    }

    // Delayed-paidAt post in ~security: created 28h earlier on 13 Sep, paid 3m ago on 14 Sep 23:19Z
    const chessCreatedAt = new Date('2026-09-13T19:00:00Z')
    const chessPaidAt = new Date('2026-09-14T23:19:00Z')
    const chess = await prisma.item.create({
      data: {
        title: 'Chess.com (2026) - 4,653,212 breached accounts',
        userId: bot.id,
        createdAt: chessCreatedAt,
        paidAt: chessPaidAt,
        cost: 100,
        netInvestment: 100,
        subNames: ['security']
      }
    })
    await prisma.itemSub.create({ data: { itemId: chess.id, subName: 'security', createdAt: chessCreatedAt } })

    // 25 newer filtered-out items in ~security (unpaid, muted, below sat filter, deleted, stopped)
    for (let i = 1; i <= 25; i++) {
      const t = new Date(Date.UTC(2026, 8, 14, 23, 19, 30) + i * 1000)
      const mode = i % 5
      const item = await prisma.item.create({
        data: {
          title: `Filtered ${i}`,
          userId: mode === 1 ? muted.id : bot.id,
          createdAt: t,
          paidAt: mode === 0 ? null : t,
          cost: mode === 2 ? 10 : 100,
          netInvestment: mode === 2 ? 10 : 100,
          deletedAt: mode === 3 ? t : null,
          status: mode === 4 ? 'STOPPED' : 'ACTIVE',
          subNames: ['security']
        }
      })
      await prisma.itemSub.create({ data: { itemId: item.id, subName: 'security', createdAt: t } })
    }

    const ctx = {
      me: { id: ek.id },
      models: prisma,
      userLoader: { load: async (id) => prisma.user.findUnique({ where: { id } }) },
      subLoader: { load: async (name) => prisma.sub.findUnique({ where: { name } }) }
    }

    // hasNewNotes detects the newly settled post even though created_at < checkedNotesAt
    expect(await userResolver.Query.hasNewNotes(null, {}, ctx)).toBe(true)

    // Page 1 returns all 21 valid notifications with Chess.com at #1 sorted by paidAt
    const page1Cursor = Buffer.from(JSON.stringify({
      offset: 0,
      time: '2026-09-14T23:22:03.000Z'
    })).toString('base64')
    const page1 = await notificationsResolver.Query.notifications(null, { cursor: page1Cursor }, ctx)

    expect(page1.notifications).toHaveLength(21)
    expect(page1.notifications[0].id).toBe(String(chess.id))
    expect(page1.notifications[0].type).toBe('TerritoryPost')
    expect(new Date(page1.notifications[0].sortTime).toISOString()).toBe(chessPaidAt.toISOString())
    expect(page1.cursor).toBeTruthy()

    // Page 2 returns the 21st ~bitdevs post with no duplicates
    const page2 = await notificationsResolver.Query.notifications(null, { cursor: page1.cursor }, ctx)
    expect(page2.notifications).toHaveLength(1)
    const allIds = [...page1.notifications, ...page2.notifications].map(n => n.id)
    expect(new Set(allIds).size).toBe(22)

    // When also subscribed to the author, FollowActivity deduplicates at paidAt without burying Chess.com
    await prisma.userSubscription.create({
      data: {
        followerId: ek.id,
        followeeId: bot.id,
        postsSubscribedAt: new Date('2024-02-22T00:00:00Z')
      }
    })
    const deduped = await notificationsResolver.Query.notifications(null, { cursor: page1Cursor }, ctx)
    expect(deduped.notifications[0].id).toBe(String(chess.id))
    expect(deduped.notifications[0].type).toBe('FollowActivity')
    expect(new Date(deduped.notifications[0].sortTime).toISOString()).toBe(chessPaidAt.toISOString())
  })

  test('preserves Reply, Mention, and ItemMention notifications and ignores filtered items in hasNewNotes', async () => {
    const me = await prisma.user.create({
      data: {
        name: 'alice',
        postsSatsFilter: 50,
        commentsSatsFilter: 1,
        checkedNotesAt: new Date('2026-09-14T22:00:00Z')
      }
    })
    const bob = await prisma.user.create({ data: { name: 'bob' } })

    await prisma.sub.create({
      data: { name: 'cryptography', userId: me.id, status: 'ACTIVE', rankingType: 'WOT', billingType: 'MONTHLY', billingCost: 50000, baseCost: 100, postsSatsFilter: 100 }
    })
    await prisma.subSubscription.create({
      data: { userId: me.id, subName: 'cryptography', createdAt: new Date('2026-09-14T22:30:00Z') }
    })

    const ctx = {
      me: { id: me.id },
      models: prisma,
      userLoader: { load: async (id) => prisma.user.findUnique({ where: { id } }) },
      subLoader: { load: async (name) => prisma.sub.findUnique({ where: { name } }) }
    }

    // Post paid after checkedNotesAt (22:00Z) but BEFORE SubSubscription.created_at (22:30Z) must not trigger hasNewNotes
    const preSubTime = new Date('2026-09-14T22:15:00Z')
    const preSubPost = await prisma.item.create({
      data: {
        title: 'Pre-subscription post',
        userId: bob.id,
        createdAt: preSubTime,
        paidAt: preSubTime,
        cost: 100,
        netInvestment: 100,
        subNames: ['cryptography']
      }
    })
    await prisma.itemSub.create({ data: { itemId: preSubPost.id, subName: 'cryptography', createdAt: preSubTime } })

    // Unpaid and low-investment posts after 22:30Z must also be ignored by hasNewNotes
    const postSubTime = new Date('2026-09-14T22:45:00Z')
    await prisma.item.createMany({
      data: [
        { title: 'Unpaid post', userId: bob.id, createdAt: postSubTime, paidAt: null, cost: 100, netInvestment: 100, subNames: ['cryptography'] },
        { title: 'Low sats post', userId: bob.id, createdAt: postSubTime, paidAt: postSubTime, cost: 10, netInvestment: 10, subNames: ['cryptography'] }
      ]
    })

    expect(await userResolver.Query.hasNewNotes(null, {}, ctx)).toBe(false)

    // Root item owned by alice + subscribed thread
    const rootTime = new Date('2026-09-14T21:00:00Z')
    const rootItem = await prisma.item.create({
      data: { title: 'Alice post', userId: me.id, createdAt: rootTime, paidAt: rootTime, cost: 100, netInvestment: 100 }
    })
    await prisma.threadSubscription.create({
      data: { userId: me.id, itemId: rootItem.id, createdAt: rootTime }
    })

    // Reply, Mention, and ItemMention from bob
    const replyTime = new Date('2026-09-14T23:01:00Z')
    const replyItem = await prisma.item.create({
      data: { text: 'Reply text', parentId: rootItem.id, rootId: rootItem.id, userId: bob.id, createdAt: replyTime, paidAt: replyTime, cost: 1, netInvestment: 1 }
    })
    await prisma.reply.create({
      data: { ancestorId: rootItem.id, ancestorUserId: me.id, itemId: replyItem.id, userId: bob.id, level: 1, createdAt: replyTime }
    })

    const mentionTime = new Date('2026-09-14T23:02:00Z')
    const mentionItem = await prisma.item.create({
      data: { title: 'Mention post', text: '@alice', userId: bob.id, createdAt: mentionTime, paidAt: mentionTime, cost: 100, netInvestment: 100 }
    })
    await prisma.mention.create({
      data: { itemId: mentionItem.id, userId: me.id, createdAt: mentionTime }
    })

    const itemMentionTime = new Date('2026-09-14T23:03:00Z')
    const referrerItem = await prisma.item.create({
      data: { title: 'Referrer post', userId: bob.id, createdAt: itemMentionTime, paidAt: itemMentionTime, cost: 100, netInvestment: 100 }
    })
    await prisma.itemMention.create({
      data: { referrerId: referrerItem.id, refereeId: rootItem.id, refereeUserId: me.id, createdAt: itemMentionTime }
    })

    const cursor = Buffer.from(JSON.stringify({ offset: 0, time: '2026-09-14T23:22:03.000Z' })).toString('base64')
    const feed = await notificationsResolver.Query.notifications(null, { cursor }, ctx)

    expect(feed.notifications.map(n => [n.id, n.type])).toEqual([
      [String(referrerItem.id), 'ItemMention'],
      [String(mentionItem.id), 'Mention'],
      [String(replyItem.id), 'Reply']
    ])
  })
})
