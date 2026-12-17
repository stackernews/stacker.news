import { useCallback, useEffect, useRef, useState } from 'react'
import { quote as quoteMd } from '@/lib/md'
import { getMarkdownFromSelection } from '@/lib/lexical/utils/selection'

const isInMenu = el => !!el?.closest?.('[role="menu"], [data-menu-sheet]')

export function useQuoteReply ({ text, readerRef }) {
  const ref = useRef(null)
  const [quote, setQuote] = useState(null)
  const [selection, setSelection] = useState(null)
  const to = useRef(null)

  const onSelectionChange = useCallback(e => {
    // firefox and safari drop the page selection when a menu or its touch sheet takes focus on open; keep ours for quote reply
    if (isInMenu(document.activeElement)) return
    clearTimeout(to.current)
    const domSelection = window.getSelection()
    const selectedText = domSelection.isCollapsed ? undefined : domSelection.toString()
    const isSelectedTextInTarget = ref?.current?.contains(domSelection.anchorNode)

    if ((domSelection.isCollapsed || !isSelectedTextInTarget || !selectedText)) {
      to.current = setTimeout(() => {
        setSelection(null)
      }, 1000)
      return
    }

    setSelection(selectedText)
  }, [ref?.current, setSelection])

  useEffect(() => {
    // on touch, the tap that opens the sheet can drop the selection before the sheet has focus
    const onFocusIn = e => { if (isInMenu(e.target)) clearTimeout(to.current) }
    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [onSelectionChange])

  const quoteReply = useCallback(({ selectionOnly }) => {
    if (selectionOnly && !selection) return
    let textToQuote = selection || text

    if (selection && readerRef) {
      const markdown = getMarkdownFromSelection(readerRef)
      if (markdown) {
        textToQuote = markdown
      }
    }

    setQuote(quoteMd(textToQuote))
  }, [selection, text, readerRef])

  const cancelQuote = useCallback(() => {
    setQuote(null)
    setSelection(null)
  }, [setQuote, setSelection])

  return { ref, quote, quoteReply, cancelQuote }
}
