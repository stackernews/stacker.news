import { useSyncExternalStore } from 'react'

// subscribe and getSnapshot are made once per query: useSyncExternalStore resubscribes when they change
export function createMediaQueryHook (query) {
  const subscribe = callback => {
    const media = window.matchMedia(query)
    media.addEventListener('change', callback)
    return () => media.removeEventListener('change', callback)
  }
  const getSnapshot = () => window.matchMedia(query).matches
  const getServerSnapshot = () => false

  return () => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
