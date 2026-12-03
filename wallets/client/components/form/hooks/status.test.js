import { describe, mock, test } from 'node:test'
import { expect } from 'expect'
import protocols from '@/wallets/lib/protocols'

// Bypass the bare JSON import in wallets/lib/util.js when running under
// native Node ESM while still using real protocol field definitions.
mock.module('@/wallets/lib/util', {
  namedExports: {
    isTemplate: obj => obj.__typename.endsWith('Template'),
    isWallet: obj => !obj.__typename.endsWith('Template'),
    protocolFields: ({ name, send }) =>
      protocols.find(p => p.name === name && p.send === send)?.fields || [],
    protocolKey: ({ name, send }) => `${name}-${send ? 'send' : 'recv'}`
  }
})

const { draftHash, savedProtocolDraft } = await import('./draft')
const { protocolStatus, protocolStatuses, summarize } = await import('./status')
const { TestStatus } = await import('./tests')

const SAVED_URL = 'https://lnbits.example.com'
const SAVED_API_KEY = '0123456789abcdef0123456789abcdef'
const AUTOFILLED_API_KEY = 'fedcba9876543210fedcba9876543210'

function makeSavedLnbitsWallet ({ enabled = true } = {}) {
  const protocol = {
    id: '101',
    __typename: 'WalletProtocol',
    name: 'LNBITS',
    send: true,
    enabled,
    config: {
      url: SAVED_URL,
      apiKey: SAVED_API_KEY
    }
  }
  const wallet = {
    id: '1',
    __typename: 'Wallet',
    name: 'LNBITS',
    protocols: [protocol]
  }
  return { wallet, protocol }
}

function makeTemplateWallet (name, protocolName, send = true) {
  const protocol = {
    id: `${protocolName}-${send ? 'send' : 'recv'}`,
    __typename: 'WalletProtocolTemplate',
    name: protocolName,
    send
  }
  const wallet = {
    id: name,
    __typename: 'WalletTemplate',
    name,
    protocols: [protocol]
  }
  return { wallet, protocol }
}

describe('protocolStatus and summarize when disabling wallet connections', () => {
  test('allows disabling a saved protocol when connection details are unchanged', () => {
    const { wallet, protocol } = makeSavedLnbitsWallet({ enabled: true })
    const draft = { enabled: false, url: SAVED_URL, apiKey: SAVED_API_KEY }

    const status = protocolStatus(wallet, draft, protocol, new Map())
    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)

    const summary = summarize([status])
    expect(summary.canSave).toBe(true)
    expect(summary.blocker).toBeNull()
    expect(summary.saveable).toHaveLength(1)
  })

  test('blocks disabling a saved protocol when credentials changed since last save', () => {
    const { wallet, protocol } = makeSavedLnbitsWallet({ enabled: true })
    const autofilledDraft = { enabled: false, url: SAVED_URL, apiKey: AUTOFILLED_API_KEY }
    const editedUrlDraft = { enabled: false, url: 'https://other.example.com', apiKey: SAVED_API_KEY }

    for (const draft of [autofilledDraft, editedUrlDraft]) {
      // Even if a test record exists for this disabled draft hash, modified credentials must be blocked.
      const tests = new Map([
        ['LNBITS-send', { draftHash: draftHash(protocol, draft), outcome: 'passed' }]
      ])
      const status = protocolStatus(wallet, draft, protocol, tests)
      expect(status.status).toBe(TestStatus.NEEDS_TEST)
      expect(status.canSave).toBe(false)

      const summary = summarize([status])
      expect(summary.canSave).toBe(false)
      expect(summary.saveable).toHaveLength(0)
      expect(summary.blocker).toBe('connection details changed since last save')
    }
  })

  test('keeps an already-disabled saved protocol saveable only while unchanged', () => {
    const { wallet, protocol } = makeSavedLnbitsWallet({ enabled: false })

    const unchanged = protocolStatus(
      wallet,
      { enabled: false, url: SAVED_URL, apiKey: SAVED_API_KEY },
      protocol,
      new Map()
    )
    expect(unchanged.status).toBe(TestStatus.DISABLED)
    expect(unchanged.canSave).toBe(true)

    const mutated = protocolStatus(
      wallet,
      { enabled: false, url: SAVED_URL, apiKey: AUTOFILLED_API_KEY },
      protocol,
      new Map()
    )
    expect(mutated.status).toBe(TestStatus.NEEDS_TEST)
    expect(mutated.canSave).toBe(false)
    expect(summarize([mutated]).blocker).toBe('connection details changed since last save')
  })

  test('savedProtocolDraft restores persisted credentials so disabling succeeds cleanly', () => {
    const { wallet, protocol } = makeSavedLnbitsWallet({ enabled: true })
    const revertedDraft = savedProtocolDraft(protocol, { enabled: false })

    expect(revertedDraft).toEqual({
      enabled: false,
      url: SAVED_URL,
      apiKey: SAVED_API_KEY
    })

    const statuses = protocolStatuses(wallet, { 'LNBITS-send': revertedDraft }, new Map(), [protocol])
    expect(statuses[0].status).toBe(TestStatus.DISABLED)
    expect(summarize(statuses).canSave).toBe(true)
  })

  test('prevents unsaved non-generated template protocols from bypassing testing when disabled', () => {
    const { wallet, protocol } = makeTemplateWallet('LNBITS', 'LNBITS', true)
    const draft = { enabled: false, url: SAVED_URL, apiKey: SAVED_API_KEY }

    const status = protocolStatus(wallet, draft, protocol, new Map())
    expect(status.status).toBe(TestStatus.NEEDS_TEST)
    expect(status.canSave).toBe(false)
    expect(summarize([status]).canSave).toBe(false)
  })

  test('allows disabling generated Spark capabilities during template setup, but guards saved Spark wallets', () => {
    const { wallet: templateWallet, protocol: templateSparkRecv } = makeTemplateWallet('SPARK', 'SPARK', false)
    const generatedPubkey = '02' + 'a'.repeat(64)

    const templateStatus = protocolStatus(
      templateWallet,
      { enabled: false, identityPubkey: generatedPubkey },
      templateSparkRecv,
      new Map()
    )
    expect(templateStatus.status).toBe(TestStatus.DISABLED)
    expect(templateStatus.canSave).toBe(true)

    const savedSparkRecv = {
      id: '202',
      __typename: 'WalletProtocol',
      name: 'SPARK',
      send: false,
      enabled: true,
      config: { identityPubkey: generatedPubkey }
    }
    const savedWallet = {
      id: '2',
      __typename: 'Wallet',
      name: 'SPARK',
      protocols: [savedSparkRecv]
    }

    const unchangedSaved = protocolStatus(
      savedWallet,
      { enabled: false, identityPubkey: generatedPubkey },
      savedSparkRecv,
      new Map()
    )
    expect(unchangedSaved.status).toBe(TestStatus.DISABLED)
    expect(unchangedSaved.canSave).toBe(true)

    const modifiedSaved = protocolStatus(
      savedWallet,
      { enabled: false, identityPubkey: '03' + 'b'.repeat(64) },
      savedSparkRecv,
      new Map()
    )
    expect(modifiedSaved.status).toBe(TestStatus.NEEDS_TEST)
    expect(modifiedSaved.canSave).toBe(false)
  })

  test('preserves fieldless WebLN removal when enabled is false', () => {
    const webln = {
      id: '303',
      __typename: 'WalletProtocol',
      name: 'WEBLN',
      send: true,
      enabled: true,
      config: {}
    }
    const wallet = {
      id: '3',
      __typename: 'Wallet',
      name: 'ALBY',
      protocols: [webln]
    }

    const status = protocolStatus(wallet, { enabled: false }, webln, new Map())
    expect(status.status).toBe(TestStatus.NOT_SET)
    expect(status.willRemove).toBe(true)
    expect(summarize([status]).removeIds).toEqual(['303'])
  })
})
