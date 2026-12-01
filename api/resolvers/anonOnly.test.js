import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { enforceAnonOnly, newlyAddedSubNames } from './anonOnly.js'
import { UPSERT_SUB, UNARCHIVE_TERRITORY } from '../../fragments/payIn.js'

function mockModels ({ anonSubs = [], itemsById = {} } = {}) {
  return {
    sub: {
      findMany: async ({ where }) => {
        const requested = where.name.in
        return requested.filter(n => anonSubs.includes(n)).map(name => ({ name }))
      }
    },
    item: {
      findUnique: async ({ where }) => itemsById[where.id] || null
    }
  }
}

describe('enforceAnonOnly (#3145)', () => {
  test('allows anonymous post in an anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { subNames: ['stackerchan'] }, me: null })
    )
  })

  test('rejects logged-in post in an anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    await assert.rejects(
      () => enforceAnonOnly({ models, item: { subNames: ['stackerchan'] }, me: { id: 42 } }),
      /~stackerchan only allows anonymous posts and comments/
    )
  })

  test('allows anonymous comment under a post in an anonOnly territory', async () => {
    const models = mockModels({
      anonSubs: ['stackerchan'],
      itemsById: { 100: { subNames: ['stackerchan'], root: null } }
    })
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { parentId: 100 }, me: null })
    )
  })

  test('rejects logged-in nested comment when root post belongs to an anonOnly territory', async () => {
    const models = mockModels({
      anonSubs: ['stackerchan'],
      itemsById: { 200: { subNames: [], root: { subNames: ['stackerchan'] } } }
    })
    await assert.rejects(
      () => enforceAnonOnly({ models, item: { parentId: '200' }, me: { id: 42 } }),
      /~stackerchan only allows anonymous posts and comments/
    )
  })

  test('allows logged-in post and comment in normal (non-anonOnly) territories', async () => {
    const models = mockModels({
      anonSubs: ['stackerchan'],
      itemsById: { 300: { subNames: ['bitcoin'], root: null } }
    })
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { subNames: ['bitcoin'] }, me: { id: 42 } })
    )
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { parentId: 300 }, me: { id: 42 } })
    )
  })

  test('rejects logged-in cross-post mixing a normal territory and an anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    await assert.rejects(
      () => enforceAnonOnly({ models, item: { subNames: ['bitcoin', 'stackerchan'] }, me: { id: 42 } }),
      /~stackerchan only allows anonymous posts and comments/
    )
  })

  test('rejects edit when logged-in author newly adds an anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    const added = newlyAddedSubNames(['bitcoin'], ['bitcoin', 'stackerchan'])
    assert.deepEqual(added, ['stackerchan'])
    await assert.rejects(
      () => enforceAnonOnly({ models, item: { subNames: added }, me: { id: 42 } }),
      /~stackerchan only allows anonymous posts and comments/
    )
  })

  test('rejects edit when logged-in author moves a normal post into a newly added anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    const added = newlyAddedSubNames(['bitcoin'], ['stackerchan'])
    assert.deepEqual(added, ['stackerchan'])
    await assert.rejects(
      () => enforceAnonOnly({ models, item: { subNames: added }, me: { id: 42 } }),
      /~stackerchan only allows anonymous posts and comments/
    )
  })

  test('allows logged-in author to edit an old post that already sat in a now-anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    const addedSame = newlyAddedSubNames(['stackerchan'], ['stackerchan'])
    assert.deepEqual(addedSame, [])
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { subNames: addedSame }, me: { id: 42 } })
    )

    const addedNormal = newlyAddedSubNames(['stackerchan'], ['stackerchan', 'bitcoin'])
    assert.deepEqual(addedNormal, ['bitcoin'])
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { subNames: addedNormal }, me: { id: 42 } })
    )
  })

  test('allows anonymous author to edit a post adding an anonOnly territory', async () => {
    const models = mockModels({ anonSubs: ['stackerchan'] })
    const added = newlyAddedSubNames(['bitcoin'], ['bitcoin', 'stackerchan'])
    await assert.doesNotReject(() =>
      enforceAnonOnly({ models, item: { subNames: added }, me: null })
    )
  })

  test('UPSERT_SUB and UNARCHIVE_TERRITORY declare $anonOnly: Boolean! and pass anonOnly: $anonOnly', () => {
    for (const [doc, fieldName] of [
      [UPSERT_SUB, 'upsertSub'],
      [UNARCHIVE_TERRITORY, 'unarchiveTerritory']
    ]) {
      const op = doc.definitions.find(d => d.kind === 'OperationDefinition')
      assert.ok(op, `${fieldName} operation definition missing`)
      const varDef = op.variableDefinitions.find(v => v.variable.name.value === 'anonOnly')
      assert.ok(varDef, `${fieldName} missing $anonOnly variable definition`)
      assert.equal(varDef.type.kind, 'NonNullType')
      assert.equal(varDef.type.type.kind, 'NamedType')
      assert.equal(varDef.type.type.name.value, 'Boolean')

      const selection = op.selectionSet.selections.find(s => s.name.value === fieldName)
      assert.ok(selection, `${fieldName} selection missing`)
      const arg = selection.arguments.find(a => a.name.value === 'anonOnly')
      assert.ok(arg, `${fieldName} missing anonOnly argument`)
      assert.equal(arg.value.kind, 'Variable')
      assert.equal(arg.value.name.value, 'anonOnly')
    }
  })
})
