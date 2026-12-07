import { isWallet, protocolDisplayName, protocolKey } from '@/wallets/lib/util'
import { DIRTY_TEST_STATUSES, SAVEABLE_TEST_STATUSES, TestStatus } from './tests'
import { draftHash, configHash, isMeaningfulDraft, isSavedProtocol, draftConfig, savedDraft } from './draft'

// One protocolStatus per visible protocol. Saved protocols are always visible
// (you configure from a template), so this covers removals too.
export function protocolStatuses (wallet, values, tests, protocols) {
  return protocols.map(protocol =>
    protocolStatus(wallet, values?.[protocolKey(protocol)] ?? {}, protocol, tests))
}

// protocolStatus is the ONE join: it resolves a protocol against its draft, the
// tests map, and the saved baseline into everything the UI and save path read.
// There is no mirrored copy of the config: a stored test applies only while its
// draftHash still matches the live draft; SAVED is derived straight from
// wallet.protocols.
export function protocolStatus (wallet, draft, protocol, tests) {
  const key = protocolKey(protocol)
  const config = draftConfig(protocol, draft)
  const enabled = draft.enabled
  const meaningful = isMeaningfulDraft(protocol, draft)
  const hash = draftHash(protocol, draft)
  const test = tests.get(key)
  // Baselines the live draft might equal. `tested` is a snapshot frozen in the
  // test map when the user ran a test; `saved` is recomputed from the immutable
  // wallet, since SAVED is never mirrored into the test map.
  const baseline = savedDraftBaseline(wallet, key)
  const tested = test?.draftHash === hash
  const saved = baseline !== undefined && draftHash(protocol, baseline) === hash
  // Disabling a capability skips the test that would validate its connection
  // details, so a draft that differs from the last save may be carrying edits
  // nobody tested — the autofilled credentials of #3338. Only a saved protocol
  // can be stale in this sense: a template has no baseline to differ from. The
  // comparison is on the config alone because a disabling draft always differs
  // in `enabled`.
  const disableChanged = enabled === false && meaningful && isSavedProtocol(protocol) &&
    (baseline === undefined || configHash(protocol, baseline) !== configHash(protocol, draft))

  const status = (() => {
    if (disableChanged) return TestStatus.DISABLE_CHANGED
    if (enabled === false && meaningful) return TestStatus.DISABLED
    if (!meaningful) return TestStatus.NOT_SET
    if (tested && test.outcome === 'testing') return TestStatus.TESTING
    if (saved) return TestStatus.SAVED
    if (tested && test.outcome === 'passed') return TestStatus.TESTED
    if (tested && test.outcome === 'failed') return TestStatus.FAILED
    return TestStatus.NEEDS_TEST
  })()

  return {
    protocol,
    enabled,
    config,
    meaningful,
    status,
    canSave: SAVEABLE_TEST_STATUSES.has(status),
    // Kept independent of the status ladder: a freshly-failed test whose hash
    // matches the saved one derives SAVED, yet its error still surfaces.
    testError: tested && test.outcome === 'failed'
      ? { error: test.error, details: test.details }
      : null,
    isSaved: isSavedProtocol(protocol),
    // A persisted protocol is removed on save when its draft has no meaningful
    // config — cleared via "remove", or a fieldless protocol toggled off. A
    // template protocol is never "removed".
    willRemove: isSavedProtocol(protocol) && !meaningful
  }
}

// Folds the protocolStatuses into the save bar's state and the save payload. The
// single integrity gate: blocks unless every meaningful protocol is saveable,
// and hands back which protocols to upsert (saveable) and which ids to remove,
// so untested drafts living in Formik never reach the payload.
export function summarize (statuses) {
  const meaningful = statuses.filter(s => s.status !== TestStatus.NOT_SET)
  const configured = meaningful.filter(s => s.status !== TestStatus.DISABLED)
  const saved = statuses.filter(s => s.isSaved)
  const pendingRemoval = statuses.filter(s => s.willRemove)
  // Saving deletes the wallet when every persisted protocol is being removed and
  // nothing configured remains. (pendingRemoval ⊆ saved.)
  const willDeleteWallet =
    saved.length > 0 && saved.length === pendingRemoval.length && configured.length === 0

  const blocker = (() => {
    // A capability can't be disabled together with edits to its connection
    // details: there is no test to vouch for them.
    const changed = statuses.find(s => s.status === TestStatus.DISABLE_CHANGED)
    if (changed) return statusBlockerMessage(changed.status, changed.protocol)
    // Any meaningful protocol that isn't saveable is in a dirty test state
    // (NEEDS_TEST/TESTING/FAILED), so the dirty check covers "untested" too.
    const dirty = statuses.find(s => DIRTY_TEST_STATUSES.has(s.status))
    if (dirty) return statusBlockerMessage(dirty.status, dirty.protocol)
    if (meaningful.length === 0 && pendingRemoval.length === 0) {
      return 'configure at least one capability'
    }
    return null
  })()

  const saveStatus = blocker ??
    (willDeleteWallet ? 'saving will delete this wallet because no capabilities remain' : 'ready to save')

  return {
    canSave: !blocker,
    blocker,
    saveable: statuses.filter(s => s.canSave),
    removeIds: pendingRemoval.map(s => s.protocol.id),
    willDeleteWallet,
    saveStatus,
    saveButtonLabel: willDeleteWallet ? 'save and delete wallet' : 'save wallet'
  }
}

// The draft a persisted protocolKey corresponds to, or undefined when there is
// no saved protocol for it (or it holds nothing worth keeping).
function savedDraftBaseline (wallet, key) {
  if (!isWallet(wallet)) return undefined
  const saved = wallet.protocols.find(p => protocolKey(p) === key)
  if (!saved) return undefined
  const draft = savedDraft(saved)
  return isMeaningfulDraft(saved, draft) ? draft : undefined
}

function statusBlockerMessage (status, protocol) {
  if (status === TestStatus.TESTING) return 'wait for test to finish'
  if (status === TestStatus.FAILED) return 'fix failed test before saving'
  if (status === TestStatus.DISABLE_CHANGED) {
    const side = protocol.send ? 'send' : 'receive'
    return `connection details for ${protocolDisplayName(protocol)} ${side} changed since the last save, revert them to disable it`
  }
  return 'run capability tests before saving'
}
