import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { Formik, useFormikContext } from 'formik'
import { Window } from 'happy-dom'
import useLinkDupes from './use-link-dupes'

before(() => {
  globalThis.window = new Window()
  globalThis.document = window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

after(async () => {
  await window.happyDOM.close()
  delete globalThis.IS_REACT_ACT_ENVIRONMENT
  delete globalThis.document
  delete globalThis.window
})

async function mount (t, shareUrl = '', isEditing = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const client = {
    query: ({ query, variables }) => new Promise(resolve => {
      assert.equal(query.definitions.find(d => d.kind === 'OperationDefinition').name.value, 'Dupes')
      calls.push({ url: variables.url, finish: dupes => resolve({ data: { dupes } }) })
    })
  }
  const root = createRoot(document.createElement('div'))
  t.after(() => act(() => root.unmount()))
  let form, state
  function Observer (props) {
    form = useFormikContext()
    state = useLinkDupes({ ...props, client, isEditing })
    return null
  }
  async function route (url) {
    await act(() => root.render(createElement(Formik, {
      initialValues: { url: shareUrl, title: 'Shared title' },
      onSubmit () {},
      validateOnChange: false
    }, createElement(Observer, { shareUrl: url }))))
  }
  await route(shareUrl)
  return {
    calls,
    route,
    get form () { return form },
    get state () { return state },
    change: value => act(() => form.setFieldValue('url', value)),
    tick: ms => act(() => t.mock.timers.tick(ms))
  }
}

const first = 'https://example.org/one'
const second = 'https://example.org/two'

test('checks the prefilled URL without an input event and displays its matches once', async t => {
  const app = await mount(t, first)
  await app.tick(499)
  assert.equal(app.calls.length, 0)
  await app.tick(1)
  assert.deepEqual(app.calls.map(call => call.url), [first])
  assert.equal(app.state.dupesLoading, true)
  await act(async () => app.calls[0].finish([{ id: '42' }]))
  assert.deepEqual(app.state.dupes, [{ id: '42' }])
  assert.equal(app.state.dupesLoading, false)
  await app.route(first)
  await app.tick(500)
  assert.equal(app.calls.length, 1)
})

test('empty or malformed URLs never start a query', async t => {
  const app = await mount(t)
  for (const value of ['', '   ', 'not-a-domain', 'not a url', 'https://']) {
    await app.change(value)
    await app.tick(500)
  }
  assert.equal(app.calls.length, 0)
})

test('editing skips lookups on mount, route changes and manual changes', async t => {
  const app = await mount(t, first, true)
  await app.tick(500)
  await app.route(second)
  assert.equal(app.form.values.url, first)
  await app.change(second)
  await app.tick(500)
  assert.equal(app.calls.length, 0)
})

test('a restored draft supersedes the prefill and manual changes are debounced', async t => {
  const app = await mount(t, first)
  // Input restores the saved URL with Formik setFieldValue on mount.
  await app.change('example.org/draft')
  await app.tick(500)
  await app.change(first)
  await app.tick(300)
  await app.change(second)
  await app.tick(499)
  assert.equal(app.calls.length, 1)
  await app.tick(1)
  assert.deepEqual(app.calls.map(call => call.url), ['http://example.org/draft', second])
})

test('same-page navigation changes only the URL and ignores earlier responses', async t => {
  const app = await mount(t, first)
  await app.tick(500)
  await act(() => app.form.setFieldValue('title', 'My edits'))
  await app.route(second)
  assert.deepEqual(app.form.values, { url: second, title: 'My edits' })
  await app.tick(500)
  await act(async () => app.calls[1].finish([{ id: 'new' }]))
  await act(async () => app.calls[0].finish([{ id: 'old' }]))
  assert.deepEqual(app.state.dupes, [{ id: 'new' }])
  await app.route('')
  assert.equal(app.form.values.url, '')
  assert.equal(app.state.dupes, undefined)
  assert.deepEqual(app.calls.map(call => call.url), [first, second])
})

test('clearing during a pending lookup hides results and late completions', async t => {
  const app = await mount(t, first)
  await app.tick(500)
  await app.change('')
  assert.equal(app.state.dupesLoading, false)
  await act(async () => app.calls[0].finish([{ id: 'old' }]))
  assert.equal(app.state.dupes, undefined)
  await app.change(second)
  await app.change('')
  await app.tick(500)
  assert.equal(app.calls.length, 1)
})

test('removing the query parameter preserves a URL the user has since entered', async t => {
  const app = await mount(t, first)
  await app.change(second)
  await app.route('')
  await app.tick(500)
  assert.equal(app.form.values.url, second)
  assert.deepEqual(app.calls.map(call => call.url), [second])
})
