export const fieldDraftKey = (prefix, name) => prefix ? `${prefix}-${name}` : undefined

// find the minimum array length needed to mount every saved draft entry for `name`
export function getArrayDraftLength (prefix, name, { max } = {}) {
  if (!prefix) return 0
  const arrayPrefix = `${fieldDraftKey(prefix, name)}[`
  let maxIndex = -1
  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i)
    if (!key?.startsWith(arrayPrefix)) continue
    const value = window.localStorage.getItem(key)
    if (value == null || value.trim() === '') continue
    const match = /^(\d+)\](?:$|\.)/.exec(key.slice(arrayPrefix.length))
    if (!match) continue
    const index = Number(match[1])
    if (max !== undefined && index >= max) continue
    if (index > maxIndex) maxIndex = index
  }
  return maxIndex + 1
}

// clear the same draft keys used by inputs and the editor
export function clearFieldDrafts (prefix, values) {
  if (!prefix) return
  const clearArrayEntries = (name) => {
    const arrayPrefix = `${fieldDraftKey(prefix, name)}[`
    const keys = []
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (key?.startsWith(arrayPrefix)) keys.push(key)
    }
    keys.forEach(key => window.localStorage.removeItem(key))
  }
  const clear = (value, name) => {
    window.localStorage.removeItem(fieldDraftKey(prefix, name))
    if (Array.isArray(value)) {
      // array entries use brackets, e.g. 'forward[0]' or 'options[2]'
      clearArrayEntries(name)
      value.forEach((entry, i) => clear(entry, `${name}[${i}]`))
    } else if (value && typeof value === 'object') {
      // nested fields use dots, e.g. 'forward[0].nym'
      Object.entries(value).forEach(([key, entry]) => clear(entry, `${name}.${key}`))
    }
  }
  // top-level fields, e.g. 'title' -> 'discussion-title'
  Object.entries(values).forEach(([name, value]) => clear(value, name))
}
