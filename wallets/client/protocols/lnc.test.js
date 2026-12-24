import { beforeEach, afterEach, describe, mock, test } from 'node:test'
import { expect } from 'expect'

import { WalletPaymentRejectedError, WalletPermissionsError } from '@/wallets/client/errors'
import { WALLET_SEND_PAYMENT_TIMEOUT_MS } from '@/lib/constants'

const PREIMAGE_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const PREIMAGE_B64 = Buffer.from(PREIMAGE_HEX, 'hex').toString('base64')
const CREDS = { pairingPhrase: 'word1 word2', serverHost: 'mailbox.example.com:443' }

let mockPerms = new Set(['routerrpc.Router.SendPaymentV2'])
let sendPaymentV2Impl = () => {}
let sendPaymentSyncImpl = async () => ({})
let disconnectCalls = 0

class MockLNC {
  constructor ({ credentialStore }) {
    this.credentials = credentialStore
    this.isConnected = false
    this.lnd = {
      router: {
        sendPaymentV2: (request, onMessage, onError) => sendPaymentV2Impl(request, onMessage, onError)
      },
      lightning: {
        sendPaymentSync: (request) => sendPaymentSyncImpl(request)
      }
    }
  }

  async connect () {
    this.isConnected = true
  }

  disconnect () {
    disconnectCalls++
    this.isConnected = false
  }

  hasPerms (perm) {
    return mockPerms.has(perm)
  }
}

mock.module('@lightninglabs/lnc-web', { defaultExport: MockLNC })

const { sendPayment, testSendPayment } = await import('./lnc')

beforeEach(() => {
  globalThis.window = {
    addEventListener: () => {}
  }
  mockPerms = new Set(['routerrpc.Router.SendPaymentV2'])
  sendPaymentV2Impl = () => {}
  sendPaymentSyncImpl = async () => ({})
  disconnectCalls = 0
})

afterEach(() => {
  if (globalThis.window?.snLncKillerTimeout) {
    clearTimeout(globalThis.window.snLncKillerTimeout)
  }
  delete globalThis.window
})

describe('LNC sendPayment with SendPaymentV2', () => {
  test('streams SendPaymentV2, ignores IN_FLIGHT updates, and returns SETTLED with hex preimage and fee', async () => {
    let capturedRequest = null
    sendPaymentV2Impl = (request, onMessage) => {
      capturedRequest = request
      onMessage({ status: 'IN_FLIGHT', paymentPreimage: '' })
      onMessage({ status: 'SUCCEEDED', paymentPreimage: PREIMAGE_HEX, feeMsat: '2500' })
    }

    const res = await sendPayment('lnbc100n1test', CREDS, { maxFee: 10 })

    expect(capturedRequest).toEqual({
      paymentRequest: 'lnbc100n1test',
      timeoutSeconds: Math.ceil(WALLET_SEND_PAYMENT_TIMEOUT_MS / 1000),
      feeLimitSat: '10',
      noInflightUpdates: true
    })
    expect(res).toEqual({
      status: 'SETTLED',
      preimage: PREIMAGE_HEX,
      actualFeeMsats: 2500n
    })
  })

  test('uses MAX_SAFE_INTEGER feeLimitSat when maxFee is omitted so LND does not default to 0 sats', async () => {
    let capturedRequest = null
    sendPaymentV2Impl = (request, onMessage) => {
      capturedRequest = request
      onMessage({ status: 2, paymentPreimage: '', feeSat: '3' })
    }

    const res = await sendPayment('lnbc100n1nofee', CREDS, {})

    expect(capturedRequest.feeLimitSat).toBe(String(Number.MAX_SAFE_INTEGER))
    expect(capturedRequest.timeoutSeconds).toBeGreaterThan(0)
    expect(res).toEqual({
      status: 'SETTLED',
      actualFeeMsats: 3000n
    })
  })

  test('rejects invalid maxFee before opening a connection', async () => {
    await expect(sendPayment('lnbc100n1test', CREDS, { maxFee: -1 })).rejects.toThrow('invalid maxFee: -1')
    await expect(sendPayment('lnbc100n1test', CREDS, { maxFee: 1.5 })).rejects.toThrow('invalid maxFee: 1.5')
  })

  test('throws WalletPaymentRejectedError with failureReason when SendPaymentV2 emits FAILED', async () => {
    sendPaymentV2Impl = (_request, onMessage) => {
      onMessage({ status: 'FAILED', failureReason: 'FAILURE_REASON_NO_ROUTE' })
    }

    await expect(sendPayment('lnbc100n1fail', CREDS, { maxFee: 5 }))
      .rejects.toThrow(WalletPaymentRejectedError)
    await expect(sendPayment('lnbc100n1fail', CREDS, { maxFee: 5 }))
      .rejects.toThrow('FAILURE_REASON_NO_ROUTE')
  })

  test('returns UNKNOWN on non-terminal SendPaymentV2 stream errors', async () => {
    sendPaymentV2Impl = (_request, _onMessage, onError) => {
      onError(new Error('invoice is already paid'))
    }

    const res = await sendPayment('lnbc100n1dup', CREDS, { maxFee: 5 })
    expect(res).toEqual({
      status: 'UNKNOWN',
      detail: 'invoice is already paid'
    })
  })

  test('aborts in-flight SendPaymentV2 stream and forces disconnect cleanup', async () => {
    const controller = new AbortController()
    sendPaymentV2Impl = () => {
      setTimeout(() => controller.abort(), 10)
    }

    await expect(sendPayment('lnbc100n1abort', CREDS, { maxFee: 5, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(disconnectCalls).toBeGreaterThan(0)
  })

  test('falls back to SendPaymentSync for legacy sessions lacking SendPaymentV2', async () => {
    mockPerms = new Set(['lnrpc.Lightning.SendPaymentSync'])
    let syncRequest = null
    sendPaymentSyncImpl = async (request) => {
      syncRequest = request
      return {
        paymentError: '',
        paymentPreimage: PREIMAGE_B64,
        paymentRoute: { totalFeesMsat: '1500' }
      }
    }

    const res = await sendPayment('lnbc100n1legacy', CREDS, { maxFee: 7 })
    expect(syncRequest).toEqual({
      paymentRequest: 'lnbc100n1legacy',
      feeLimit: { fixed: '7' }
    })
    expect(res).toEqual({
      status: 'SETTLED',
      preimage: PREIMAGE_HEX,
      actualFeeMsats: 1500n
    })
  })
})

describe('LNC testSendPayment permission checks', () => {
  test('accepts SendPaymentV2 permission and legacy SendPaymentSync permission', async () => {
    mockPerms = new Set(['routerrpc.Router.SendPaymentV2'])
    await expect(testSendPayment(CREDS, {})).resolves.toMatchObject({ pairingPhrase: CREDS.pairingPhrase })

    mockPerms = new Set(['lnrpc.Lightning.SendPaymentSync'])
    await expect(testSendPayment(CREDS, {})).resolves.toMatchObject({ pairingPhrase: CREDS.pairingPhrase })
  })

  test('rejects missing send permissions or overly broad SendCoins permission', async () => {
    mockPerms = new Set(['lnrpc.Lightning.ChannelBalance'])
    await expect(testSendPayment(CREDS, {})).rejects.toThrow(WalletPermissionsError)
    await expect(testSendPayment(CREDS, {})).rejects.toThrow('missing permission: routerrpc.Router.SendPaymentV2')

    mockPerms = new Set(['routerrpc.Router.SendPaymentV2', 'lnrpc.Lightning.SendCoins'])
    await expect(testSendPayment(CREDS, {})).rejects.toThrow('too broad permission: lnrpc.Lightning.SendCoins')
  })
})
