import { visit } from 'unist-util-visit'
import { toString } from 'mdast-util-to-string'
import { isMisleadingLink } from '@/lib/url'
import { isImageOnlyLink } from '@/lib/lexical/mdast/shared'

/**
 * a link is misleading if the text is not the same as the URL.
 *
 * this transform replaces the link text with the URL if it is misleading.
 * if the link wraps only an image, the link is removed but the image is kept.
 */
export function misleadingLinkTransform (tree) {
  visit(tree, 'link', (node, index, parent) => {
    // if the link has only an image child, unwrap it (remove the link but keep the image)
    if (isImageOnlyLink(node) && parent && index !== undefined) {
      parent.children[index] = node.children[0]
      return index
    }

    const text = toString(node)
    if (!text) return
    if (!node.url) return

    if (isMisleadingLink(text, node.url)) {
      node.children = [{ type: 'text', value: node.url }]
    }
  })
}

const MAILTO = 'mailto:'

// fediverse and lemmy handles (@nym@instance.tld, !group@instance.tld) contain
// an email-shaped substring, and GFM's email autolink literal links that part,
// stranding the leading @ or ! as plain text. an address directly preceded by
// one of these sigils at a word boundary is a handle, not a mailable address.
const HANDLE_SIGILS = ['@', '!']
const WORD_CHAR = /[\p{L}\p{N}_]/u

// a GFM autolink literal spans exactly its address in the source. explicit
// [text](mailto:...) links and <address> autolinks span more than their text,
// which is how we tell a bare autolink apart from a link someone wrote on
// purpose. trees without position info fall back to the text check below.
function isBareAutolink (node, text) {
  if (!node.position) return true
  return node.position.end.offset - node.position.start.offset === text.length
}

/**
 * undo the mailto: link GFM builds inside a fediverse handle.
 *
 * `@nym@instance.tld` parses as a text node ending in `@` followed by an
 * email autolink. this folds the link back into that text node so the whole
 * handle renders as plain text.
 *
 * only bare autolinks are touched: explicit [text](mailto:...) links and
 * ordinary addresses keep their links.
 */
export function fediverseHandleTransform (tree) {
  visit(tree, 'link', (node, index, parent) => {
    if (!parent || !index) return // index 0 has no preceding sibling to carry a sigil
    if (node.title) return
    if (!node.url?.toLowerCase().startsWith(MAILTO)) return

    // bare autolink only: its text is exactly the address it links to
    const text = toString(node)
    if (text !== node.url.slice(MAILTO.length)) return
    if (!isBareAutolink(node, text)) return

    const previous = parent.children[index - 1]
    if (previous?.type !== 'text') return

    const sigil = previous.value.slice(-1)
    if (!HANDLE_SIGILS.includes(sigil)) return

    // the sigil must start the handle, not end an email local part (x@nym@...)
    const beforeSigil = previous.value.slice(-2, -1)
    if (beforeSigil && WORD_CHAR.test(beforeSigil)) return

    parent.children.splice(index - 1, 2, { type: 'text', value: previous.value + text })
    return index - 1 // continue at the merged text node
  })
}

/** LinkeDOM patch: decodeURI(url) fails on malformed URLs,
 * so we replace the link node with a text node */
export function malformedLinkEncodingTransform (tree) {
  visit(tree, 'link', (node, index, parent) => {
    if (!node.url) return

    try {
      decodeURI(node.url)
    } catch {
      if (parent && index !== undefined) {
        parent.children[index] = { type: 'text', value: node.url }
      } else {
        // note: we should never reach this case, if we do we probably have a RootNode as parent,
        // this might cause double encoding
        node.url = encodeURI(node.url)
      }
    }
  })
}
