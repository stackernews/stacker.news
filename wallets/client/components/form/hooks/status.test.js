import { describe, test, mock } from 'node:test'
import assert from 'node:assert/strict'
import protocols from '@/wallets/lib/protocols'

mock.module('@/wallets/lib/util', {
  namedExports: {
    isTemplate: (obj) => obj.__typename.endsWith('Template'),
    isWallet: (wallet) => !wallet.__typename.endsWith('Template'),
    protocolKey: ({ name, send }) => `${name}-${send ? 'send' : 'recv'}`,
    protocolFields: ({ name, send }) =>
      protocols.find(p => p.name === name && p.send === send)?.fields || []
  }
})

const { protocolStatus, summarize } = await import('./status')
const { TestStatus } = await import('./tests')

const savedNwcProtocol = {
  id: 10,
  __typename: 'WalletProtocol',
  name: 'NWC',
  send: true,
  enabled: true,
  config: {
    url: 'nostr+walletconnect://saved-pubkey?relay=wss://relay.example&secret=saved-secret'
  }
}

const savedWallet = {
  id: 1,
  __typename: 'Wallet',
  name: 'NWC',
  protocols: [savedNwcProtocol]
}

const templateNwcProtocol = {
  __typename: 'WalletProtocolTemplate',
  name: 'NWC',
  send: true
}

const templateWallet = {
  __typename: 'WalletTemplate',
  name: 'NWC',
  protocols: [templateNwcProtocol]
}

const templateSparkRecvProtocol = {
  __typename: 'WalletProtocolTemplate',
  name: 'SPARK',
  send: false
}

const templateSparkWallet = {
  __typename: 'WalletTemplate',
  name: 'SPARK',
  protocols: [templateSparkRecvProtocol]
}

const savedSparkRecvProtocol = {
  id: 20,
  __typename: 'WalletProtocol',
  name: 'SPARK',
  send: false,
  enabled: true,
  config: {
    identityPubkey: '02' + 'a'.repeat(64)
  }
}

const savedSparkWallet = {
  id: 2,
  __typename: 'Wallet',
  name: 'SPARK',
  protocols: [savedSparkRecvProtocol]
}

describe('protocolStatus when disabling a wallet protocol', () => {
  test('allows disabling a saved protocol when connection details are unchanged', () => {
    const draft = { enabled: false, url: savedNwcProtocol.config.url }
    const cap = protocolStatus(savedWallet, draft, savedNwcProtocol, new Map())
    const summary = summarize([cap])

    assert.equal(cap.status, TestStatus.DISABLED)
    assert.equal(cap.canSave, true)
    assert.equal(summary.canSave, true)
    assert.equal(summary.blocker, null)
  })

  test('blocks saving when disabling a saved protocol with modified connection details', () => {
    const draft = { enabled: false, url: 'nostr+walletconnect://autofilled-by-password-manager' }
    const cap = protocolStatus(savedWallet, draft, savedNwcProtocol, new Map())
    const summary = summarize([cap])

    assert.equal(cap.status, TestStatus.NEEDS_TEST)
    assert.equal(cap.canSave, false)
    assert.equal(summary.canSave, false)
    assert.equal(summary.blocker, 'revert changes or re-enable and test before saving')
  })

  test('allows saving again once modified connection details are reverted to the saved values', () => {
    const dirtyDraft = { enabled: false, url: 'nostr+walletconnect://autofilled' }
    const dirtyCap = protocolStatus(savedWallet, dirtyDraft, savedNwcProtocol, new Map())
    assert.equal(dirtyCap.canSave, false)

    const revertedDraft = { enabled: false, url: savedNwcProtocol.config.url }
    const revertedCap = protocolStatus(savedWallet, revertedDraft, savedNwcProtocol, new Map())
    assert.equal(revertedCap.status, TestStatus.DISABLED)
    assert.equal(revertedCap.canSave, true)
  })

  test('blocks saving an unsaved user-configured protocol as disabled', () => {
    const draft = { enabled: false, url: 'nostr+walletconnect://untested-new-url' }
    const cap = protocolStatus(templateWallet, draft, templateNwcProtocol, new Map())
    const summary = summarize([cap])

    assert.equal(cap.status, TestStatus.NEEDS_TEST)
    assert.equal(cap.canSave, false)
    assert.equal(summary.canSave, false)
  })

  test('keeps generated Spark template capabilities saveable as disabled during initial setup', () => {
    const draft = { enabled: false, identityPubkey: '02' + 'b'.repeat(64) }
    const cap = protocolStatus(templateSparkWallet, draft, templateSparkRecvProtocol, new Map())
    const summary = summarize([cap])

    assert.equal(cap.status, TestStatus.DISABLED)
    assert.equal(cap.canSave, true)
    assert.equal(summary.canSave, true)
  })

  test('blocks saving a saved Spark protocol as disabled if its generated field changed', () => {
    const draft = { enabled: false, identityPubkey: '02' + 'c'.repeat(64) }
    const cap = protocolStatus(savedSparkWallet, draft, savedSparkRecvProtocol, new Map())
    const summary = summarize([cap])

    assert.equal(cap.status, TestStatus.NEEDS_TEST)
    assert.equal(cap.canSave, false)
    assert.equal(summary.canSave, false)
  })
})
