import { prepareLexicalState } from '@/lib/lexical/server/interpolator'
import { fetchableEmbed, getProviderData, normalizeEmbed } from '@/lib/embeds'
import { embedKey } from '@/lib/url'

// links of one item that are fetched at the same time
const BATCH_SIZE = 5

// saves the provider data of the tweets and nostr links in an item, so the item can show them without fetching.
// the data is saved as X or the relays return it, so we can change how embeds are shown without fetching again
export async function embeds ({ data: { id }, models }) {
  const item = await models.item.findUnique({ where: { id }, select: { text: true, url: true } })

  const urls = embedUrls(item.text)
  // the link of a link post is shown as a card below the text
  if (item.url) urls.push(item.url)

  const links = new Map()
  for (const url of urls) {
    const embed = fetchableEmbed(url)
    if (embed) links.set(embedKey(embed), { url, provider: embed.provider, providerId: embed.id })
  }

  // an edit can remove the last link, so clear the old rows
  if (links.size === 0) {
    await models.itemEmbed.deleteMany({ where: { itemId: id } })
    return
  }

  // a saved link is never fetched again, so its data can't be replaced by a worse answer,
  // like a note without its author's profile
  const where = { OR: [...links.values()].map(({ provider, providerId }) => ({ provider, providerId })) }
  const saved = await models.embed.findMany({ where, select: { provider: true, providerId: true } })
  const savedKeys = new Set(saved.map(({ provider, providerId }) => embedKey({ provider, id: providerId })))
  const missing = [...links].filter(([key]) => !savedKeys.has(key))

  const failed = []
  const saveLink = async ([key, { url, provider, providerId }]) => {
    try {
      // a link that is not found or has nothing to show (like a tweet X hides) is not saved
      const providerData = await getProviderData(url)
      if (!providerData) return

      const embedData = normalizeEmbed({ provider, id: providerId }, providerData)
      if (!embedData) return

      // another job can save the same link while we fetch, the empty update keeps its data
      await models.embed.upsert({
        where: { provider_providerId: { provider, providerId } },
        create: { provider, providerId, providerData },
        update: {}
      })
    } catch (err) {
      console.error('error fetching embed:', key, err)
      failed.push(key)
    }
  }

  // the links are fetched in batches, because relays limit how many lookups one connection can have open.
  // the links of a batch are fetched at the same time, so they share the relay connections
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    await Promise.all(missing.slice(i, i + BATCH_SIZE).map(saveLink))
  }

  // if the item was edited while we fetched, the job of that edit saves the links of the new text
  const current = await models.item.findUnique({ where: { id }, select: { text: true, url: true } })
  if (current.text !== item.text || current.url !== item.url) return

  // link the item to the saved data of each link, whether it was saved now or earlier
  const rows = await models.embed.findMany({ where, select: { id: true } })
  await models.$transaction([
    models.itemEmbed.deleteMany({ where: { itemId: id } }),
    models.itemEmbed.createMany({ data: rows.map(row => ({ itemId: id, embedId: row.id })) })
  ])

  // the data we got is saved, now throw so the job retries the failed links
  if (failed.length > 0) throw new Error(`embeds not fetched: ${failed.join(', ')}`)
}

// returns the urls of the embeds a text shows, read from the same lexical state the page renders.
// lexical already leaves the links over MAX_EMBEDS and MAX_EMBED_CARDS as plain links
function embedUrls (text) {
  const lexicalState = prepareLexicalState({ text })
  // an item without text, like a link post
  if (!lexicalState) return []

  const urls = []
  const visit = node => {
    if (node.type === 'embed') urls.push(node.src)
    node.children?.forEach(visit)
  }
  visit(JSON.parse(lexicalState).root)
  return urls
}
