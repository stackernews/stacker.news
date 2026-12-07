import { useEffect, useRef, useState } from 'react'
import { useFormikContext } from 'formik'
import { gql } from '@apollo/client'
import { ITEM_FIELDS } from '@/fragments/items'
import { isAbortError } from '@/lib/error'
import { ensureProtocol } from '@/lib/url'

const DUPES = gql`
  ${ITEM_FIELDS}
  query Dupes($url: String!) {
    dupes(url: $url) {
      ...ItemFields
    }
  }`

export function getMeaningfulUrl (value) {
  try {
    const normalized = ensureProtocol(value)
    const url = new URL(normalized)
    return url.hostname.includes('.') || url.hostname === 'localhost' ? normalized : null
  } catch {
    return null
  }
}

export default function useLinkDupes ({ client, isEditing, shareUrl }) {
  const { values, setFieldValue } = useFormikContext()
  const previousShareUrl = useRef(shareUrl)
  const [result, setResult] = useState()
  const url = isEditing ? null : getMeaningfulUrl(values.url)
  const currentUrl = useRef(url)

  // Formik keeps its initial values on same-page navigation. Update only the shared URL.
  useEffect(() => {
    const previous = previousShareUrl.current
    previousShareUrl.current = shareUrl
    currentUrl.current = url
    if (!isEditing && shareUrl !== previous && values.url !== shareUrl && (shareUrl || values.url === previous)) {
      currentUrl.current = null
      setFieldValue('url', shareUrl)
    }
  }, [isEditing, shareUrl, url, values.url, setFieldValue])

  useEffect(() => {
    if (!url) return
    let active = true
    const timer = setTimeout(async () => {
      setResult({ url, loading: true })
      try {
        const { data } = await client.query({ query: DUPES, variables: { url } })
        if (active) setResult({ url, dupes: data?.dupes })
      } catch (err) {
        if (active) {
          setResult(undefined)
          if (!isAbortError(err)) console.error(err)
        }
      }
    }, 500)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [client, url])

  const current = result?.url === url ? result : undefined
  return { url, currentUrl, dupes: current?.dupes, dupesLoading: !!current?.loading }
}
