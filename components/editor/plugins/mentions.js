import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { menuClasses, ListboxOption } from '@/components/ui/menu'
import UserImage from '@/components/user-image'
import { cn } from '@/lib/cn'
import { useApolloClient } from '@apollo/client/react'
import { LexicalTypeaheadMenuPlugin, MenuOption } from '@lexical/react/LexicalTypeaheadMenuPlugin'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import useDebounceCallback from '@/components/use-debounce-callback'
import { USER_SUGGESTIONS } from '@/fragments/users'
import { SUB_SUGGESTIONS } from '@/fragments/subs'
import styles from '@/lib/lexical/theme/editor.module.css'
import { BLUR_COMMAND, COMMAND_PRIORITY_HIGH } from 'lexical'
import { isMarkdownMode } from '@/lib/lexical/commands/utils'
import { $createUserMentionNode } from '@/lib/lexical/nodes/decorative/mentions/user'
import { $createTerritoryMentionNode } from '@/lib/lexical/nodes/decorative/mentions/territory'

/** regex to match \@user or \~sub mentions */
const MENTION_PATTERN = /(^|\s|\()([@~]\w{0,75})$/
const MAX_SUGGESTIONS = 5
const SUGGESTION_DEBOUNCE_MS = 150

function getSuggestionLookup (trigger) {
  switch (trigger) {
    case '@':
      return { query: USER_SUGGESTIONS, itemsField: 'userSuggestions' }
    case '~':
      return { query: SUB_SUGGESTIONS, itemsField: 'subSuggestions' }
    default:
      return null
  }
}

/** takes the full \@user or \~sub and fetches the suggestions */
function useSuggestions ({ query }) {
  const client = useApolloClient()
  const [suggestions, setSuggestions] = useState([])
  const requestIdRef = useRef(0)

  const setCurrentSuggestions = useCallback((requestId, nextSuggestions = []) => {
    if (requestId === requestIdRef.current) {
      setSuggestions(nextSuggestions)
    }
  }, [])

  const fetchSuggestions = useDebounceCallback(async (nextQuery, requestId) => {
    const lookup = getSuggestionLookup(nextQuery[0])

    if (!lookup) {
      setCurrentSuggestions(requestId)
      return
    }

    try {
      const { data } = await client.query({
        query: lookup.query,
        variables: { q: nextQuery.slice(1), limit: MAX_SUGGESTIONS }
      })
      setCurrentSuggestions(requestId, data?.[lookup.itemsField] || [])
    } catch {
      setCurrentSuggestions(requestId)
    }
  }, SUGGESTION_DEBOUNCE_MS, [client, setCurrentSuggestions])

  useEffect(() => {
    if (!query) {
      requestIdRef.current += 1
      fetchSuggestions.cancel()
      setSuggestions([])
      return
    }

    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    fetchSuggestions(query, requestId)

    return () => fetchSuggestions.cancel()
  }, [query, fetchSuggestions])

  return suggestions
}

/** tests if the text is of the form \@user or \~sub via MENTION_PATTERN,
 * and returns the match object for the TypeaheadMenuPlugin */
function testQueryMatch (text) {
  const match = MENTION_PATTERN.exec(text)
  if (match) {
    const leadingWhiteSpace = match[1]
    const fullMention = match[2]

    if (fullMention?.length >= 2) {
      return {
        leadOffset: match.index + leadingWhiteSpace.length,
        matchingString: fullMention,
        replaceableString: fullMention
      }
    }
  }
  return null
}

// custom MenuOption class for LexicalTypeaheadMenuPlugin
class MentionOption extends MenuOption {
  name
  photoId

  constructor (name, photoId) {
    super(name)
    this.name = name
    this.photoId = photoId
  }
}

export default function MentionsPlugin () {
  const [editor] = useLexicalComposerContext()
  const [query, setQuery] = useState(null)
  const suggestions = useSuggestions({ query })

  // close menu on blur
  useEffect(() => {
    return editor.registerCommand(BLUR_COMMAND, () => {
      setQuery(null)
      return false // let other handlers handle the blur
    }, COMMAND_PRIORITY_HIGH)
  }, [editor])

  const options = useMemo(() => {
    if (!suggestions?.length) return []
    return suggestions.map(s => new MentionOption(s.name, s.photoId))
  }, [suggestions])

  const trigger = query?.[0] || '@'

  const onSelect = useCallback((selectedOption, nodeToReplace, closeMenu) => {
    editor.update(() => {
      if (nodeToReplace) {
        const isMarkdown = isMarkdownMode(editor)
        if (isMarkdown) {
          const mention = `${trigger}${selectedOption.key} `
          nodeToReplace.setTextContent(mention)
          nodeToReplace.select()
        } else {
          const mention = trigger === '@'
            ? $createUserMentionNode({ name: selectedOption.key })
            : $createTerritoryMentionNode({ name: selectedOption.key })
          nodeToReplace.replace(mention)
        }
      }
      closeMenu()
    })
  }, [editor, trigger])

  const renderMenu = useCallback((
    anchorElementRef,
    { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }
  ) =>
    anchorElementRef.current
      ? createPortal(
        // plain listbox, lexical owns the keyboard
        <div role='listbox' className={cn(menuClasses(), styles.suggestionsMenu)} onMouseDown={e => e.preventDefault()}>
          {options.map((o, i) => (
            <ListboxOption
              key={o.key}
              highlighted={selectedIndex === i}
              icon={trigger === '@' && <UserImage photoId={o.photoId} />}
              onMouseEnter={() => setHighlightedIndex(i)}
              onClick={() => {
                setHighlightedIndex(i)
                selectOptionAndCleanUp(o)
              }}
            >
              {trigger}{o.name}
            </ListboxOption>
          ))}
        </div>, anchorElementRef.current)
      : null, [options, trigger])

  return (
    <LexicalTypeaheadMenuPlugin
      onQueryChange={setQuery}
      onSelectOption={onSelect}
      triggerFn={testQueryMatch}
      options={options}
      // Lexical only lets arrow keys and Escape through an empty menu when menuRenderFn is unset
      menuRenderFn={options.length ? renderMenu : undefined}
    />
  )
}
