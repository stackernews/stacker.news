import { describe, test } from 'node:test'
import { expect } from 'expect'

import { protocolKey } from '@/wallets/lib/util'
import { protocolStatus, protocolStatuses, summarize } from './status.js'
import { initialDrafts, savedDraft } from './draft.js'
import { TestStatus } from './tests.js'

// #3338: disabling a capability skips the test that validates its connection
// details, so a password manager autofilling the fields would persist whatever
// it filled. A disable may only be saved while the details are still the ones
// that were last saved.

const NWC_URL = 'nostr+walletconnect://b889ff5b1513b641e2a139f661a661364979c5beee91842f8f0ef42ab558e9d4?relay=wss%3A%2F%2Frelay.damus.io&secret=71a8c14c1407c113601079c4302dab36460f0ccd0ad506f1f2dc73b5100e4f3c'
const AUTOFILLED_URL = 'nostr+walletconnect://1111111111111111111111111111111111111111111111111111111111111111?relay=wss%3A%2F%2Fautofilled.example&secret=2222222222222222222222222222222222222222222222222222222222222222'
const LNBITS_URL = 'https://lnbits.example.com'
const LNBITS_KEY = '0123456789abcdef0123456789abcdef'

// A protocol as the WALLETS query returns it: `__typename`, id and decrypted
// config. Vault-encrypted fields (NWC send url) are plaintext here, like they
// are for the form after useWalletDecryption.
function savedProtocol ({ name, send, id, enabled = true, config }) {
  return { __typename: 'WalletProtocol', id, name, send, enabled, config }
}

// A template protocol has no persisted identity — no `__typename` — which is
// what makes it un-saved.
function templateProtocol ({ name, send, id = name }) {
  return { id, name, send }
}

function wallet (protocols, { template = false, name = 'NWC' } = {}) {
  return template
    ? { __typename: 'WalletTemplate', id: name, name, protocols }
    : { __typename: 'Wallet', id: '1', name, protocols }
}

const savedNwcSend = savedProtocol({
  name: 'NWC',
  send: true,
  id: '11',
  config: { __typename: 'WalletSendNWC', id: '3', url: NWC_URL }
})

const savedLnbitsRecv = savedProtocol({
  name: 'LNBITS',
  send: false,
  id: '12',
  config: { __typename: 'WalletRecvLNbits', id: '4', url: LNBITS_URL, apiKey: LNBITS_KEY }
})

function statusOf ({ protocols, saved, draft }) {
  const protocol = saved ?? protocols[0]
  return protocolStatus(wallet(protocols), draft, protocol, new Map())
}

describe('disabling a saved capability with unchanged connection details', () => {
  test('the saved draft can be saved disabled', () => {
    const protocols = [savedNwcSend]
    // The form seeds every draft from the saved config, so this is exactly what
    // toggling a freshly loaded wallet off submits.
    const draft = { ...savedDraft(savedNwcSend), enabled: false }
    const status = statusOf({ protocols, draft })

    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
    // the upsert payload is the saved connection details, untouched
    expect(status.config).toEqual({ url: NWC_URL })
  })

  test('a draft that only differs in normalization still counts as unchanged', () => {
    // an unset optional field is '' in a draft but absent from the saved config
    const savedClnRecv = savedProtocol({
      name: 'CLN_REST',
      send: false,
      id: '13',
      config: { __typename: 'WalletRecvCLNRest', id: '5', socket: 'cln.example.com:9736', rune: 'cGxhaW4tdGV4dA==' }
    })
    const draft = { enabled: false, socket: 'cln.example.com:9736', rune: 'cGxhaW4tdGV4dA==', cert: '' }

    const status = statusOf({ protocols: [savedClnRecv], draft })

    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })

  test('an already disabled saved capability keeps its details', () => {
    const disabled = { ...savedNwcSend, enabled: false }
    const draft = { ...savedDraft(disabled), enabled: false }

    const status = statusOf({ protocols: [disabled], draft })

    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })

  test('details shared with the complementary capability do not look edited', () => {
    // the send and receive LNbits capabilities share a url: seeding an empty side
    // from its sibling must not read as an edit
    const savedLnbitsSend = savedProtocol({
      name: 'LNBITS',
      send: true,
      id: '14',
      config: { __typename: 'WalletSendLNbits', id: '6', url: LNBITS_URL, apiKey: LNBITS_KEY }
    })
    const protocols = [savedLnbitsSend, savedLnbitsRecv]
    const initial = initialDrafts(protocols)

    expect(initial[protocolKey(savedLnbitsSend)]).toEqual(savedDraft(savedLnbitsSend))

    const status = protocolStatus(
      wallet(protocols),
      { ...initial[protocolKey(savedLnbitsSend)], enabled: false },
      savedLnbitsSend,
      new Map()
    )

    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })
})

describe('disabling a saved capability with changed connection details', () => {
  test('an autofilled encrypted field blocks the save', () => {
    const status = statusOf({
      protocols: [savedNwcSend],
      draft: { enabled: false, url: AUTOFILLED_URL }
    })

    expect(status.status).toBe(TestStatus.DISABLE_CHANGED)
    expect(status.canSave).toBe(false)
  })

  test('nothing is saveable while a disable carries autofilled details', () => {
    const protocols = [savedNwcSend]
    const values = { [protocolKey(savedNwcSend)]: { enabled: false, url: AUTOFILLED_URL } }
    const summary = summarize(protocolStatuses(wallet(protocols), values, new Map(), protocols))

    // the mutation payload is built from `saveable`, so autofilled credentials
    // never reach it
    expect(summary.saveable).toEqual([])
    expect(summary.canSave).toBe(false)
  })

  test('an autofilled plaintext receive field blocks the save', () => {
    const status = statusOf({
      protocols: [savedLnbitsRecv],
      draft: { enabled: false, url: LNBITS_URL, apiKey: 'fedcba9876543210fedcba9876543210' }
    })

    expect(status.status).toBe(TestStatus.DISABLE_CHANGED)
    expect(status.canSave).toBe(false)
  })

  test('a field added while disabling blocks the save', () => {
    const saved = savedProtocol({
      name: 'CLN_REST',
      send: false,
      id: '13',
      config: { __typename: 'WalletRecvCLNRest', id: '5', socket: 'cln.example.com:9736', rune: 'cGxhaW4tdGV4dA==' }
    })
    const draft = { enabled: false, socket: 'cln.example.com:9736', rune: 'cGxhaW4tdGV4dA==', cert: 'autofilled-cert' }

    const status = statusOf({ protocols: [saved], draft })

    expect(status.status).toBe(TestStatus.DISABLE_CHANGED)
    expect(status.canSave).toBe(false)
  })

  test('editing a saved capability that stays enabled still asks for a test', () => {
    const status = statusOf({
      protocols: [savedNwcSend],
      draft: { enabled: true, url: AUTOFILLED_URL }
    })

    expect(status.status).toBe(TestStatus.NEEDS_TEST)
  })

  test('the wallet cannot be saved and is not deleted', () => {
    const protocols = [savedNwcSend, savedLnbitsRecv]
    const values = {
      [protocolKey(savedNwcSend)]: { enabled: false, url: AUTOFILLED_URL },
      [protocolKey(savedLnbitsRecv)]: { ...savedDraft(savedLnbitsRecv), enabled: true }
    }
    const summary = summarize(protocolStatuses(wallet(protocols), values, new Map(), protocols))

    expect(summary.canSave).toBe(false)
    expect(summary.saveable.map(s => s.protocol.name)).toEqual(['LNBITS'])
    expect(summary.removeIds).toEqual([])
    expect(summary.willDeleteWallet).toBe(false)
    expect(summary.blocker).toMatch(/Nostr Wallet Connect send/)
    expect(summary.blocker).toMatch(/changed since the last save/)
  })

  test('a changed capability does not block while the save bar has a test to run', () => {
    // blockers are reported one at a time and the changed disable is the one the
    // user has to act on, so it wins over an untested capability
    const protocols = [savedNwcSend, savedLnbitsRecv]
    const values = {
      [protocolKey(savedNwcSend)]: { enabled: false, url: AUTOFILLED_URL },
      [protocolKey(savedLnbitsRecv)]: { enabled: true, url: LNBITS_URL, apiKey: 'autofilled-autofilled-autofilled' }
    }
    const summary = summarize(protocolStatuses(wallet(protocols), values, new Map(), protocols))

    expect(summary.blocker).toMatch(/changed since the last save/)
  })
})

describe('reverting a changed disable', () => {
  test('revert restores exactly the draft the form started with', () => {
    const protocol = savedNwcSend
    const initial = initialDrafts([protocol])[protocolKey(protocol)]

    expect(savedDraft(protocol)).toEqual(initial)
  })

  test('the reverted draft is saveable disabled again', () => {
    const protocols = [savedNwcSend]
    const status = statusOf({
      protocols,
      draft: { ...savedDraft(savedNwcSend), enabled: false }
    })

    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })
})

describe('capabilities without a saved baseline', () => {
  test('a new capability can be saved disabled', () => {
    // Spark saves either generated capability disabled when its test service is
    // unavailable, and a template has nothing to compare against
    const sparkSend = templateProtocol({ name: 'SPARK', send: true })
    const protocol = protocolStatus(
      wallet([sparkSend], { template: true, name: 'SPARK' }),
      { enabled: false, mnemonic: 'abandon ability able about above absent absorb abstract absurd abuse access accident' },
      sparkSend,
      new Map()
    )

    expect(protocol.status).toBe(TestStatus.DISABLED)
    expect(protocol.canSave).toBe(true)
  })

  test('a disabled saved capability is not re-upserted from a hidden edited draft', () => {
    // switching connection disables the previous saved capability but leaves its
    // draft in the form, so an autofilled edit must not ride along either
    const protocols = [savedNwcSend]
    const status = protocolStatus(
      wallet(protocols),
      { enabled: false, url: AUTOFILLED_URL },
      savedNwcSend,
      new Map()
    )

    expect(status.status).toBe(TestStatus.DISABLE_CHANGED)
    expect(status.willRemove).toBe(false)
  })
})
