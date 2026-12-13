# Embeds

A link that stands alone in its paragraph is rendered as an embed when we
support its site. There are two kinds of embeds.

- Iframe embeds (YouTube, Spotify, Rumble, Wavlake, PeerTube) are rendered by
  `components/embed.js` straight from the link. Nothing is fetched or saved on
  our side.
- Card embeds (X and nostr) are fetched on the server, saved with the item, and
  rendered by `EmbedCard` in `components/embed-card.js`.

A text shows at most `MAX_EMBEDS` embeds, cards included, and the links after
that stay plain links.

# Card Embeds

## How a link becomes a card

1. `AutoLinkExtension` in `lib/lexical/exts/autolink.js` calls `parseEmbedUrl`
   from `lib/url.js` on every link that stands alone in its paragraph. For a
   supported link, `parseEmbedUrl` returns its `provider` and `id`, and the link
   is replaced by an `EmbedNode`. The extension runs in the editor and on the
   server. A text shows at most `MAX_EMBED_CARDS` cards, the links after that
   stay plain links.
2. When an item is created or edited, the `embeds` job in `worker/embeds.js`
   fetches the provider data of the first `MAX_EMBED_CARDS` card links in the
   item's text and of the url of a link post, a few at a time, as X or the
   relays return it. It reads the card links from the Lexical state that
   `prepareLexicalState` makes, the same one the page renders, so it saves the
   cards the page shows. It saves the provider data in the `Embed` table, one
   row per provider and id, and links the item to its rows through the
   `ItemEmbed` table.
3. When an item is read, the loader made by `createItemEmbedsLoader` in
   `api/loaders.js` loads the saved provider data of the item and turns it into
   embed data with `normalizeEmbed` from `lib/embeds/index.js`. The
   `lexicalState` and `html` resolvers pass it to `lexicalStateLoader`, and
   `ItemContextExtension` in `lib/lexical/exts/item-context.js` sets it on each
   `EmbedNode`. A link post renders the embed of its url below the text, and
   that embed gets its data from the `urlEmbed` field of the item.
4. `EmbedCard` renders the card from that data. When there is no saved data,
   for example in the editor or on items saved before the job existed, it
   runs the `embed` query to get the data. The query reads the `Embed` row of
   the link if an item has saved one, and fetches the provider data if not.
   If the query returns nothing too, the card shows a plain link.

Until the client renders the card, the server HTML shows a skeleton written by
`EmbedNode.exportDOM`.

## Embed data

Every provider returns the same shape, described by the `EmbedData` typedef in
`lib/embeds/index.js`. A few rules apply to all providers.

- The text is a list of segments: `{ text }` for plain text and
  `{ text, href }` for a link. The card renders them in order. A provider never
  returns HTML.
- Images go through `embedAvatar` and `embedPicture` in `lib/embeds/images.js`.
  They return imgproxy paths without the host, and the card adds the host when
  it renders them. Both return `null` for a url that is not safe to show, and
  the provider then leaves that image out.
- A media item has `src` and `src2x` from `embedPicture`, and can have `width`,
  `height` and `alt`. For a video, the picture is the poster, `video` is the url
  of an mp4 file and `loop` is true for gifs.
- `preview` is a link preview with `href`, `title`, `domain` and `image`.
- A field that a post can have but doesn't have is `null`. A field that a kind
  of post never has is left out.

Some parts of the card are written for X only:

- Only the X provider sets `truncated` and `poll`. When they are true, the card
  adds a "show more on X" or a "see the poll on X" link.
- The card plays `video` in an iframe that sends no referrer, because X rejects
  video requests that have a referrer from another site.

A new provider that needs these has to change the card first.
