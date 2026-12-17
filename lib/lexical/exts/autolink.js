import { $createItemMentionNode } from '@/lib/lexical/nodes/decorative/mentions/item'
import { $createEmbedNode } from '@/lib/lexical/nodes/content/embed'
import { $createMediaNode } from '@/lib/lexical/nodes/content/media'
import { parseInternalLinks, parseEmbedUrl, ensureProtocol, getLinkAttributes } from '@/lib/url'
import { AutoLinkNode, $createLinkNode } from '@lexical/link'
import { $isTableCellNode } from '@lexical/table'
import { $isParagraphNode, $createTextNode, defineExtension } from 'lexical'

// check if a bare link is standalone in its own paragraph
function isStandaloneBareLink (node) {
  const parent = node.getParent()
  // must be in a paragraph with no siblings and no table cell parent
  return $isParagraphNode(parent) && parent.getChildrenSize() === 1 && !$isTableCellNode(parent.getParent())
}

// helper to get embed info from url
function getEmbed (src) {
  const embed = parseEmbedUrl(src)
  return embed ? { ...embed, src } : { provider: null }
}

// note: this doesn't support formatting, e.g. **https://stacker.news**
// because we're using `MediaNode` as a step for media checks
export const AutoLinkExtension = defineExtension({
  name: 'AutoLinkExtension',
  register: (editor) => {
    return editor.registerNodeTransform(AutoLinkNode, (node) => {
      // ensure protocol to avoid parsing external links as internal ones
      const url = ensureProtocol(node.getURL())

      // step 1: check for item mention
      try {
        const { itemId, commentId } = parseInternalLinks(url)
        if (itemId || commentId) {
          const mentionNode = $createItemMentionNode({
            id: commentId || itemId,
            url
          })
          node.replace(mentionNode)
          mentionNode.selectEnd()
          return
        }
      } catch {}

      // only if the link is standalone in its own paragraph
      // step 2: check for embed
      if (isStandaloneBareLink(node)) {
        const embed = getEmbed(url)
        if (embed.provider) {
          const embedNode = $createEmbedNode({ provider: embed.provider, src: embed.src, id: embed.id, meta: embed.meta })
          // replace the parent paragraph with the embed node
          const parent = node.getParent()
          if (parent.getType() === 'paragraph') {
            parent.replace(embedNode)
            // while live editing, we want to move selection after destroying the previous
            embedNode.selectEnd()
            return
          }
          node.replace(embedNode)
          embedNode.selectEnd()
          return
        }

        // step 3: check for media
        const mediaNode = $createMediaNode({ src: url, autolink: true })
        node.replace(mediaNode)
        mediaNode.selectEnd()
        return
      }

      // step 4: fallback to full link node
      const { target, rel } = getLinkAttributes(url)
      const linkNode = $createLinkNode(url, {
        target,
        rel
      }).append($createTextNode(url))
      node.replace(linkNode)
      linkNode.selectEnd()
    })
  }
})
