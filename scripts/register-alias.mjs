// resolve hook so `node --test` resolves imports with @ aliases, and load hook so
// the JSON data modules the app imports (.json, no import attribute since the
// bundler doesn't need one) load as ESM in node

import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

const ROOT = new URL('../', import.meta.url)
const EXTENSIONS = ['.js', '.mjs', '.cjs']
const SUFFIXES = [...EXTENSIONS, ...EXTENSIONS.map(ext => `/index${ext}`)]
// builtins and bare package roots ('pkg', '@scope/pkg') are left to node
const PACKAGE_ROOT = /^(@[^/]+\/)?[^/]+$/
const PROBE_ERRORS = ['ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT', 'ERR_PACKAGE_PATH_NOT_EXPORTED']

registerHooks({
  resolve (specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2), ROOT).href
    try {
      return nextResolve(specifier, context)
    } catch (err) {
      if (!PROBE_ERRORS.includes(err.code) || specifier.startsWith('node:') || (!specifier.startsWith('.') && PACKAGE_ROOT.test(specifier))) throw err
      for (const suffix of SUFFIXES) {
        try { return nextResolve(specifier + suffix, context) } catch {}
      }
      throw err
    }
  },
  load (url, context, nextLoad) {
    const file = new URL(url)
    // a required JSON file (package.json, vendors.json, ...) arrives with the
    // attribute node needs, and only this repo's own data modules are imported
    // bare, so scope the conversion to those.
    if (!file.pathname.endsWith('.json') ||
        context.importAttributes?.type === 'json' ||
        !file.href.startsWith(ROOT.href)) {
      return nextLoad(url, context)
    }
    return {
      format: 'module',
      source: `export default ${readFileSync(file, 'utf8')}`,
      shortCircuit: true
    }
  }
})
