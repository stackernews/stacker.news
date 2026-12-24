import { describe, mock, test } from 'node:test'
import { expect } from 'expect'
import protocols from '@/wallets/lib/protocols'

const isTemplate = (obj) => obj.__typename.endsWith('Template')
const isWallet = (wallet) => !isTemplate(wallet)
const protocolKey = ({ name, send }) => `${name}-${send ? 'send' : 'recv'}`
const protocolFields = ({ name, send }) =>
  protocols.find(p => p.name === name && p.send === send)?.fields || []

mock.module('@/wallets/lib/util', {
  namedExports: { isTemplate, isWallet, protocolFields, protocolKey }
})

const { protocolStatus, protocolStatuses, summarize } = await import('./status')
const { draftHash } = await import('./draft')
const { TestStatus } = await import('./tests')

const SAVED_URL = 'nostr+walletconnect://b889ff5b1513b641e2a139f661a661364979c5beee91842f8f0ef42ab558e9d4?relay=wss://relay.example.com&secret=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const AUTOFILLED_URL = 'nostr+walletconnect://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?relay=wss://evil.example.com&secret=fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'

function makeSavedNwc ({ enabled = true, url = SAVED_URL } = {}) {
  const protocol = {
    __typename: 'WalletProtocol',
    id: 42,
    name: 'NWC',
    send: true,
    enabled,
    config: { url }
  }
  const wallet = {
    __typename: 'Wallet',
    id: 7,
    name: 'NWC',
    protocols: [protocol],
    template: {
      __typename: 'WalletTemplate',
      name: 'NWC',
      protocols: []
    }
  }
  return { wallet, protocol }
}

describe('protocolStatus when disabling a wallet capability', () => {
  test('allows disabling a saved protocol when connection config is unchanged', () => {
    const { wallet, protocol } = makeSavedNwc({ enabled: true })
    const result = protocolStatus(wallet, { enabled: false, url: SAVED_URL }, protocol, new Map())

    expect(result.status).toBe(TestStatus.DISABLED)
    expect(result.canSave).toBe(true)
    expect(result.willRemove).toBe(false)
  })

  test('blocks saving a saved protocol disabled with autofilled/modified connection config', () => {
    const { wallet, protocol } = makeSavedNwc({ enabled: true })
    const result = protocolStatus(wallet, { enabled: false, url: AUTOFILLED_URL }, protocol, new Map())

    expect(result.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(result.canSave).toBe(false)
    expect(result.willRemove).toBe(false)

    const summary = summarize([result])
    expect(summary.canSave).toBe(false)
    expect(summary.blocker).toBe('re-enable and test changed connection details before saving')
    expect(summary.saveable).toEqual([])
    expect(summary.removeIds).toEqual([])
    expect(summary.willDeleteWallet).toBe(false)
  })

  test('blocks saving an already-disabled saved protocol if its config was modified', () => {
    const { wallet, protocol } = makeSavedNwc({ enabled: false })
    const result = protocolStatus(wallet, { enabled: false, url: AUTOFILLED_URL }, protocol, new Map())

    expect(result.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(result.canSave).toBe(false)
  })

  test('allows saving again when modified disabled config is reverted to the last saved value', () => {
    const { wallet, protocol } = makeSavedNwc({ enabled: true })
    const dirty = protocolStatus(wallet, { enabled: false, url: AUTOFILLED_URL }, protocol, new Map())
    expect(dirty.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(dirty.canSave).toBe(false)

    const reverted = protocolStatus(wallet, { enabled: false, url: SAVED_URL }, protocol, new Map())
    expect(reverted.status).toBe(TestStatus.DISABLED)
    expect(reverted.canSave).toBe(true)
  })

  test('re-enabling a changed disabled protocol requires testing and becomes saveable once tested', () => {
    const { wallet, protocol } = makeSavedNwc({ enabled: true })
    const reenabledDraft = { enabled: true, url: AUTOFILLED_URL }
    const untested = protocolStatus(wallet, reenabledDraft, protocol, new Map())
    expect(untested.status).toBe(TestStatus.NEEDS_TEST)
    expect(untested.canSave).toBe(false)

    const tests = new Map([
      ['NWC-send', { draftHash: draftHash(protocol, reenabledDraft), outcome: 'passed' }]
    ])
    const tested = protocolStatus(wallet, reenabledDraft, protocol, tests)
    expect(tested.status).toBe(TestStatus.TESTED)
    expect(tested.canSave).toBe(true)
  })

  test('preserves disabling behavior for never-saved template protocols (e.g. Spark setup)', () => {
    const protocol = {
      __typename: 'WalletProtocolTemplate',
      name: 'SPARK',
      send: false
    }
    const wallet = {
      __typename: 'WalletTemplate',
      name: 'SPARK',
      protocols: [protocol]
    }
    const result = protocolStatus(wallet, { enabled: false, identityPubkey: '02abcdef' }, protocol, new Map())

    expect(result.status).toBe(TestStatus.DISABLED)
    expect(result.canSave).toBe(true)
  })

  test('preserves WebLN removal behavior when disabled', () => {
    const protocol = {
      __typename: 'WalletProtocol',
      id: 99,
      name: 'WEBLN',
      send: true,
      enabled: true,
      config: {}
    }
    const wallet = {
      __typename: 'Wallet',
      id: 8,
      name: 'WEBLN',
      protocols: [protocol],
      template: { __typename: 'WalletTemplate', name: 'WEBLN', protocols: [] }
    }
    const result = protocolStatus(wallet, { enabled: false }, protocol, new Map())

    expect(result.status).toBe(TestStatus.NOT_SET)
    expect(result.willRemove).toBe(true)
    expect(result.canSave).toBe(false)
  })

  test('summarize does not treat all-disabled-changed saved protocols as wallet deletion', () => {
    const sendProtocol = {
      __typename: 'WalletProtocol',
      id: 10,
      name: 'NWC',
      send: true,
      enabled: true,
      config: { url: SAVED_URL }
    }
    const recvProtocol = {
      __typename: 'WalletProtocol',
      id: 11,
      name: 'LN_ADDR',
      send: false,
      enabled: true,
      config: { address: 'alice@example.com' }
    }
    const wallet = {
      __typename: 'Wallet',
      id: 9,
      name: 'NWC',
      protocols: [sendProtocol, recvProtocol],
      template: { __typename: 'WalletTemplate', name: 'NWC', protocols: [] }
    }
    const values = {
      'NWC-send': { enabled: false, url: AUTOFILLED_URL },
      'LN_ADDR-recv': { enabled: false, address: 'autofill@example.com' }
    }
    const statuses = protocolStatuses(wallet, values, new Map(), [sendProtocol, recvProtocol])
    const summary = summarize(statuses)

    expect(statuses.every(s => s.status === TestStatus.DISABLED_CHANGED)).toBe(true)
    expect(summary.canSave).toBe(false)
    expect(summary.willDeleteWallet).toBe(false)
    expect(summary.saveable).toEqual([])
    expect(summary.removeIds).toEqual([])
  })
})
