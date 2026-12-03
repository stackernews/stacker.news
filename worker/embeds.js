import { extractUrls } from '@/lib/md'
import { fetchableEmbed, getProviderData, normalizeEmbed } from '@/lib/embeds'
import { embedKey } from '@/lib/url'
import { MAX_EMBED_CARDS } from '@/lib/constants'

// links of one item that are fetched at the same time
const BATCH_SIZE = 5

// saves the provider data of the tweets and nostr links in an item, so the item can show them without fetching.
// the data is saved as X or the relays return it, so we can change how embeds are shown without fetching again
export async function embeds ({ data: { id }, models }) {
  const item = await models.item.findUnique({ where: { id }, select: { text: true, url: true } })

  // save only the first MAX_EMBED_CARDS links of the text
  const urls = extractUrls(item.text).filter(url => fetchableEmbed(url)).slice(0, MAX_EMBED_CARDS)
  // the link of a link post is drawn as an embed below the text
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

  // the links are fetched in batches, because relays limit how many lookups one connection can have open.
  // the links of a batch are fetched at the same time, so they share the relay connections
  const failed = []
  const saveLink = async ([key, { url, provider, providerId }]) => {
    try {
      // the saved provider data is kept if the link is not found, has nothing to show anymore
      // (like a tweet X now hides) or the fetch fails
      const providerData = await getProviderData(url)
      if (!providerData) return

      const embedData = normalizeEmbed({ provider, id: providerId }, providerData)
      if (!embedData) return

      await models.embed.upsert({
        where: { provider_providerId: { provider, providerId } },
        create: { provider, providerId, providerData },
        update: { providerData }
      })
    } catch (err) {
      console.error('error fetching embed:', key, err)
      failed.push(key)
    }
  }
  const entries = [...links]
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    await Promise.all(entries.slice(i, i + BATCH_SIZE).map(saveLink))
  }

  // if the item was edited while we fetched, the job of that edit saves the links of the new text
  const current = await models.item.findUnique({ where: { id }, select: { text: true, url: true } })
  if (current.text !== item.text || current.url !== item.url) return

  // link the item to the saved data of each link, whether it was saved now or earlier
  const saved = await models.embed.findMany({
    where: { OR: [...links.values()].map(({ provider, providerId }) => ({ provider, providerId })) },
    select: { id: true }
  })
  await models.$transaction([
    models.itemEmbed.deleteMany({ where: { itemId: id } }),
    models.itemEmbed.createMany({ data: saved.map(embed => ({ itemId: id, embedId: embed.id })) })
  ])

  // the data we got is saved, now throw so the job retries the failed links
  if (failed.length > 0) throw new Error(`embeds not fetched: ${failed.join(', ')}`)
}
