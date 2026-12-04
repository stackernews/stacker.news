import { $createItemMentionNode } from '@/lib/lexical/nodes/decorative/mentions/item'
import { $createEmbedNode, EmbedNode } from '@/lib/lexical/nodes/content/embed'
import { $createMediaNode } from '@/lib/lexical/nodes/content/media'
import { $replaceNodeWithLink } from '@/lib/lexical/nodes/utils'
import { parseInternalLinks, parseEmbedUrl, ensureProtocol, getLinkAttributes } from '@/lib/url'
import { MAX_EMBEDS, MAX_EMBED_CARDS } from '@/lib/constants'
import { AutoLinkNode, $createLinkNode } from '@lexical/link'
import { $isParagraphNode, $createTextNode, $nodesOfType, defineExtension } from 'lexical'

// check if a bare link is standalone in its own paragraph
function isStandaloneBareLink (node) {
  const parent = node.getParent()
  // must be in a paragraph with no siblings
  return $isParagraphNode(parent) && parent.getChildren()?.length === 1
}

// helper to get embed info from url
function getEmbed (src) {
  const embed = parseEmbedUrl(src)
  return embed ? { ...embed, src } : { provider: null }
}

// tweets and nostr links are embed cards, each card without saved data asks the server for it
const isCard = provider => provider === 'twitter' || provider === 'nostr'

// we limit embeds, so a text full of links can't slow down the page.
// cards have a lower limit, so they can't send too many requests to our server or to X and the relays either
function $embedLimitReached (provider) {
  const embeds = $nodesOfType(EmbedNode)
  if (embeds.length >= MAX_EMBEDS) return true
  if (!isCard(provider)) return false
  return embeds.filter(node => isCard(node.getProvider())).length >= MAX_EMBED_CARDS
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
          // an embed over the limit stays a plain link
          if ($embedLimitReached(embed.provider)) {
            $replaceNodeWithLink(node, url)
            return
          }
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
