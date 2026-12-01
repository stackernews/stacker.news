import { describe, test, before, after } from 'node:test'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { expect } from 'expect'

let hook
let statusMod
let draftMod
let testsMod

const savedNwc = {
  id: 101,
  __typename: 'WalletProtocol',
  name: 'NWC',
  send: true,
  enabled: true,
  config: { url: 'nostr+walletconnect://saved-pubkey?relay=wss://relay.example&secret=deadbeef' }
}

const savedWallet = {
  id: 1,
  __typename: 'Wallet',
  name: 'NWC',
  protocols: [savedNwc]
}

describe('wallet configure disabling integrity (#3338)', () => {
  before(async () => {
    hook = registerHooks({
      load (url, context, nextLoad) {
        if (url.endsWith('/wallets/lib/wallets.json')) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `export default ${readFileSync(new URL(url), 'utf8')}`
          }
        }
        return nextLoad(url, context)
      }
    })
    statusMod = await import('./status')
    draftMod = await import('./draft')
    testsMod = await import('./tests')
  })

  after(() => {
    hook?.deregister()
  })

  test('allows disabling a saved protocol when connection details are unchanged', () => {
    const { protocolStatus, summarize } = statusMod
    const { TestStatus } = testsMod
    const draft = { enabled: false, url: savedNwc.config.url }
    const status = protocolStatus(savedWallet, draft, savedNwc, new Map())
    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)

    const summary = summarize([status])
    expect(summary.canSave).toBe(true)
    expect(summary.blocker).toBeNull()
    expect(summary.saveable).toHaveLength(1)
  })

  test('blocks disabling a saved protocol when connection details changed (e.g. password manager autofill)', () => {
    const { protocolStatus, summarize } = statusMod
    const { TestStatus } = testsMod
    const draft = { enabled: false, url: 'autofilled-password-manager-value' }
    const status = protocolStatus(savedWallet, draft, savedNwc, new Map())
    expect(status.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(status.canSave).toBe(false)

    const summary = summarize([status])
    expect(summary.canSave).toBe(false)
    expect(summary.blocker).toContain('cannot save changed connection details while disabled')
    expect(summary.saveable).toHaveLength(0)
  })

  test('blocks saving an already-disabled saved protocol if its fields were mutated', () => {
    const { protocolStatus } = statusMod
    const { TestStatus } = testsMod
    const alreadyDisabled = { ...savedNwc, enabled: false }
    const wallet = { ...savedWallet, protocols: [alreadyDisabled] }
    const unchanged = protocolStatus(wallet, { enabled: false, url: alreadyDisabled.config.url }, alreadyDisabled, new Map())
    expect(unchanged.status).toBe(TestStatus.DISABLED)
    expect(unchanged.canSave).toBe(true)

    const mutated = protocolStatus(wallet, { enabled: false, url: 'mutated-secret' }, alreadyDisabled, new Map())
    expect(mutated.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(mutated.canSave).toBe(false)
  })

  test('savedDraft restores persisted config when switching connections with disableSaved', () => {
    const { protocolStatus } = statusMod
    const { savedDraft } = draftMod
    const { TestStatus } = testsMod
    const restored = savedDraft(savedNwc, { enabled: false })
    const status = protocolStatus(savedWallet, restored, savedNwc, new Map())
    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })

  test('blocks disabling an unsaved non-generated template protocol with filled fields', () => {
    const { protocolStatus } = statusMod
    const { TestStatus } = testsMod
    const templateNwc = { __typename: 'WalletProtocolTemplate', name: 'NWC', send: true }
    const templateWallet = { __typename: 'WalletTemplate', name: 'NWC', protocols: [templateNwc] }
    const status = protocolStatus(templateWallet, { enabled: false, url: 'nostr+walletconnect://unsaved' }, templateNwc, new Map())
    expect(status.status).toBe(TestStatus.DISABLED_CHANGED)
    expect(status.canSave).toBe(false)
  })

  test('still allows saving a newly generated Spark template capability disabled', () => {
    const { protocolStatus } = statusMod
    const { TestStatus } = testsMod
    const sparkRecv = { __typename: 'WalletProtocolTemplate', name: 'SPARK', send: false }
    const sparkWallet = { __typename: 'WalletTemplate', name: 'SPARK', protocols: [sparkRecv] }
    const pubkey = '02' + 'a'.repeat(64)
    const status = protocolStatus(sparkWallet, { enabled: false, identityPubkey: pubkey }, sparkRecv, new Map())
    expect(status.status).toBe(TestStatus.DISABLED)
    expect(status.canSave).toBe(true)
  })

  test('preserves WebLN removal behavior when toggled off', () => {
    const { protocolStatuses } = statusMod
    const { TestStatus } = testsMod
    const savedWebln = { id: 202, __typename: 'WalletProtocol', name: 'WEBLN', send: true, enabled: true, config: {} }
    const wallet = { id: 2, __typename: 'Wallet', name: 'ALBY', protocols: [savedWebln] }
    const statuses = protocolStatuses(wallet, { 'WEBLN-send': { enabled: false } }, new Map(), [savedWebln])
    expect(statuses[0].status).toBe(TestStatus.NOT_SET)
    expect(statuses[0].willRemove).toBe(true)
  })
})
