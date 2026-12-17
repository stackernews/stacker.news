# The Hitchhiker's Guide to Lexical: `extensions`

These are the Lexical Extensions we currently created and registered.

## `AutoLinkExtension`

used by: **SSR Editor; Reader**

This extension intercepts the changes of `AutoLinkNode`s via `registerNodeTransform`  
Its purpose is to replace plain text URLs with Mentions, Embeds or Media.

### Pipeline

happens: **before** the editor state has been applied

When an `AutoLinkNode` is created or modified:

1. Is it an internal link?
    - check if it's an item mention (e.g. https://stacker.news/items/123456)
      - replace `AutoLinkNode` with `ItemMentionNode`
2. Is the `AutoLinkNode` standalone in its own paragraph, outside a table cell?
    - check if it's an embed URL
      - replace the **parent paragraph** of `AutoLinkNode` with `EmbedNode`
        - `EmbedNode` is a `DecoratorBlockNode`, and it shouldn't be inserted in a paragraph
    - create a `MediaNode` signaling that it comes from an `AutoLinkNode`
3. Nothing applies, replace the node with a full `LinkNode`


## `ItemContextExtension`

used by: **SSR Editor**

This extension intercepts the changes of the following nodes via `registerNodeTransform`:

- `AutoLinkNode`
- `LinkNode`
- `MediaNode`
- `EmbedNode`

Its purpose is to receive the context of an item (`imgproxyUrls`, `outlawed`, `rel`) and change nodes' behaviors accordingly.  
This data is received from our resolvers via DataLoader and passed through `prepareLexicalState` (our server-side Lexical state generator) to this extension.

### Pipeline

happens: **before** the editor state has been applied

- `outlawed`
    - transforms `AutoLinkNode`, `LinkNode`, `MediaNode`, `EmbedNode` into `TextNode` with their source URL as text content.
- `rel`
    - sets `LinkNode` `rel` to the `rel` we received from context
      - fallback to `lib/constants.js` `UNKNOWN_LINK_REL`
- `imgproxyUrls`
    - gets the `srcSet` object from `imgproxyUrls[url]` where `url` is the source of a `MediaNode`, computing from it:
      - `srcSet`
      - `bestResSrc`
      - `width`
      - `height`
      - `video` [if imgproxy detected a video (true) or an image (false)]
    - apply the aforementioned values to `MediaNode`

For code clarity, outlawed+rel and imgproxy handling are declared separately, meaning we have to end our `register` function by returning the two distinctive cleanup functions

## `GalleryExtension`

used by: **SSR Editor; Reader**

The `RootNode` transform listener allows us to scan the whole document. This extension uses it to collect adjacent paragraphs containing only **non-autolink** `MediaNode`.

### Pipeline

happens: **after** the editor state has been applied

1. Iterate through all children of the root
2. For each child:
    - skip if it's already a `GalleryNode`
    - skip if it's not a non-autolink `MediaNode` paragraph
3. If a media-only paragraph is found:
    - collect all adjacent media-only paragraphs starting from current position
    - extract all `MediaNode`s from these paragraphs (flattened into a single array)
    - if less than 2 adjacent media nodes found, skip (no gallery needed)
    - otherwise:
        - create a new `GalleryNode`
        - insert it before the first paragraph
        - append all media nodes to the gallery
        - remove all the original paragraphs
    - skip ahead by the number of paragraphs processed

This ensures that multiple consecutive images/videos are automatically grouped into a gallery, while single media items remain as standalone paragraphs.

## `CodeShikiSNExtension`

used by: **Editor; Reader**

Thin wrapper that declares `CodeShikiExtension` (from `@lexical/code-shiki`) as a dependency, pre-configured with our custom tokenizer (`defaultLanguage: 'text'`, `defaultTheme: 'github-dark-default'`).

`CodeShikiExtension` itself pulls in `CodeExtension` and `CodeIndentExtension` automatically, which is where Lexical registers `CodeNode`, `CodeHighlightNode`, the Tab/Shift+Tab indent handlers, and (since 0.44) the `KEY_ENTER_COMMAND` listener that lets the user exit a code block by pressing Enter three times.

We add a `UPDATE_CODE_THEME_COMMAND` listener that:

1. Calls `setTheme(newTheme)` on every existing `CodeNode` so the highlight transform reruns and repaints them.
2. Mutates the `tokenizer` signal on the underlying `CodeShikiExtension` output (`getExtensionDependencyFromEditor(editor, CodeShikiExtension).output.tokenizer.value = ...`) so any new `CodeNode` picks up the new `defaultTheme`. Signal writes are cheap and avoid the unregister / re-register dance the older `registerCodeHighlighting` API required.

It's paired with `CodeThemePlugin` which listens to the `useDarkMode` hook and dispatches `UPDATE_CODE_THEME_COMMAND` with `github-light-default` or `github-dark-default` whenever SN's theme changes.




