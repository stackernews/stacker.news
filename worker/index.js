// environment variables are loaded from files and imports run before the rest of the code
import './loadenv'
// Validate startup proxy settings and configure gRPC before clients connect.
// Default HTTP stays direct; user-directed HTTP needs an explicit proxy agent.
import '@/lib/egress/bootstrap'
import PgBoss from 'pg-boss'
import createPrisma from '@/lib/create-prisma'
import {
  subscribeToBolt11s,
  checkPendingPayInBolt11s,
  checkPendingPayOutBolt11s,
  checkPayInBolt11,
  checkPayOutBolt11,
  checkPayInInvoiceCreation,
  checkPendingPayInInvoiceCreations
} from './payIn'
import { repin } from './repin'
import { trust } from './trust'
import { earn, earnRefill } from './earn'
import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client'
import { indexItem, indexAllItems } from './search'
import { timestampItem } from './ots'
import { computeStreaks, checkStreak } from './streak'
import { nip57 } from './nostr'
import internalFetch from '@/lib/egress/internal-fetch'
import { authenticatedLndGrpc } from '@/lib/lnd'
import { views, rankViews } from './views'
import { imgproxy } from './imgproxy'
import { embeds } from './embeds'
import { deleteItem } from './ephemeralItems'
import { deleteUnusedImages } from './deleteUnusedImages'
import { territoryBilling } from './territory'
import { ofac } from './ofac'
import { autoWithdraw } from './autowithdraw'
import { saltAndHashEmails } from './saltAndHashEmails'
import { remindUser } from './reminder'
import {
  payInFailedForward, payInForwarded, payInForwarding,
  payInHeld, payInCancel, payInFailed, payInPaid, payInWithdrawalPaid, payInWithdrawalFailed
} from '@/api/payIn/transitions'
import { thisDay } from './thisDay'
import { isServiceEnabled } from '@/lib/sndev'
import { payWeeklyPostBounty, weeklyPost } from './weeklyPosts'
import { autoDropBolt11s } from './autoDropBolt11'
import { postToSocial } from './socialPoster'
import {
  checkPendingExternalTransactions
} from './externalTransactions'
import {
  domainVerification,
  deleteCertificateExternal,
  checkActiveDomainsDNS,
  clearLongHeldDomains
} from './domainVerification.js'
import { untrackOldItems } from './untrackOldItems'
import { isLndMaintenance } from '@/api/lnd/maintenance'

async function work () {
  const boss = new PgBoss(process.env.DATABASE_URL)
  const models = createPrisma({
    connectionParams: { connection_limit: process.env.DB_WORKER_CONNECTION_LIMIT }
  })

  const apollo = new ApolloClient({
    link: new HttpLink({
      uri: `${process.env.SELF_URL}/api/graphql`,
      fetch: internalFetch
    }),
    cache: new InMemoryCache(),
    defaultOptions: {
      watchQuery: {
        fetchPolicy: 'no-cache',
        nextFetchPolicy: 'no-cache'
      },
      query: {
        fetchPolicy: 'no-cache',
        nextFetchPolicy: 'no-cache'
      }
    }
  })

  const lndMaintenance = isLndMaintenance()
  const lnd = lndMaintenance
    ? undefined
    : authenticatedLndGrpc({
      cert: process.env.LND_CERT,
      macaroon: process.env.LND_MACAROON,
      socket: process.env.LND_SOCKET
    }).lnd

  const args = { boss, models, apollo, lnd }

  boss.on('error', error => console.error(error))

  function jobWrapper (fn) {
    return async function (job) {
      console.log(`running ${job.name} with args`, job.data)
      if (job.retrycount > 0) {
        console.log(`  ... retry #${job.retrycount}/${job.retrylimit}`)
      }
      try {
        await fn({ ...job, ...args })
      } catch (error) {
        console.error(`error running ${job.name}`, error)
        throw error
      }
      console.log(`finished ${job.name}`)
    }
  }

  await boss.start()

  if (!lndMaintenance) {
    // Do not register platform LND handlers during maintenance. pg-boss leaves their
    // jobs queued with the original payloads until a worker registers them again.
    await boss.work('checkPayInInvoiceCreation', jobWrapper(checkPayInInvoiceCreation))
    await boss.work('payInForwarding', jobWrapper(payInForwarding))
    await boss.work('payInForwarded', jobWrapper(payInForwarded))
    await boss.work('payInFailedForward', jobWrapper(payInFailedForward))
    await boss.work('payInHeld', jobWrapper(payInHeld))
    await boss.work('payInFailed', jobWrapper(payInFailed))
    await boss.work('payInPaid', jobWrapper(payInPaid))
    await boss.work('payInCancel', jobWrapper(payInCancel))
    await boss.work('payInWithdrawalPaid', jobWrapper(payInWithdrawalPaid))
    await boss.work('payInWithdrawalFailed', jobWrapper(payInWithdrawalFailed))
  }

  if (isServiceEnabled('payments')) {
    if (!lndMaintenance) {
      // platform LND jobs, subscriptions, and reconciliation
      await boss.work('autoDropBolt11s', jobWrapper(autoDropBolt11s))
      await boss.work('autoWithdraw', jobWrapper(autoWithdraw))
      await subscribeToBolt11s(args)
      await boss.work('checkPendingPayInInvoiceCreations', jobWrapper(checkPendingPayInInvoiceCreations))
      await boss.work('checkPendingPayInBolt11s', jobWrapper(checkPendingPayInBolt11s))
      await boss.work('checkPendingPayOutBolt11s', jobWrapper(checkPendingPayOutBolt11s))
      await boss.work('checkPayInBolt11', jobWrapper(checkPayInBolt11))
      await boss.work('checkPayOutBolt11', jobWrapper(checkPayOutBolt11))
    }

    // customer-owned wallet reconciliation does not depend on the platform LND
    await boss.work('checkPendingExternalTransactions', jobWrapper(checkPendingExternalTransactions))
  }
  if (isServiceEnabled('search')) {
    await boss.work('indexItem', jobWrapper(indexItem))
    await boss.work('indexAllItems', jobWrapper(indexAllItems))
  }
  if (isServiceEnabled('images')) {
    await boss.work('imgproxy', jobWrapper(imgproxy))
    await boss.work('deleteUnusedImages', jobWrapper(deleteUnusedImages))
  }
  if (isServiceEnabled('domains')) {
    await boss.work('domainVerification', jobWrapper(domainVerification))
    await boss.work('deleteDomainCertificate', jobWrapper(deleteCertificateExternal))
    await boss.work('checkActiveDomainsDNS', jobWrapper(checkActiveDomainsDNS))
    await boss.work('clearLongHeldDomains', jobWrapper(clearLongHeldDomains))
  }
  await boss.work('weeklyPost-*', jobWrapper(weeklyPost))
  await boss.work('payWeeklyPostBounty', jobWrapper(payWeeklyPostBounty))
  await boss.work('repin-*', jobWrapper(repin))
  await boss.work('trust', jobWrapper(trust))
  await boss.work('timestampItem', { includeMetadata: true }, jobWrapper(timestampItem))
  await boss.work('earn', jobWrapper(earn))
  await boss.work('earnRefill', jobWrapper(earnRefill))
  await boss.work('streak', jobWrapper(computeStreaks))
  await boss.work('checkStreak', jobWrapper(checkStreak))
  await boss.work('nip57', jobWrapper(nip57))
  await boss.work('views-*', jobWrapper(views))
  await boss.work('rankViews', jobWrapper(rankViews))
  await boss.work('deleteItem', jobWrapper(deleteItem))
  await boss.work('embeds', jobWrapper(embeds))
  await boss.work('territoryBilling', jobWrapper(territoryBilling))
  await boss.work('ofac', jobWrapper(ofac))
  await boss.work('saltAndHashEmails', jobWrapper(saltAndHashEmails))
  await boss.work('reminder', jobWrapper(remindUser))
  await boss.work('thisDay', jobWrapper(thisDay))
  await boss.work('socialPoster', jobWrapper(postToSocial))
  await boss.work('untrackOldItems', jobWrapper(untrackOldItems))

  console.log('working jobs')
}

work()
