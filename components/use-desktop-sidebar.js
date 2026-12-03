import { createMediaQueryHook } from './use-media-query'

const useMatches = createMediaQueryHook('(min-width: 768px)')

export default function useDesktopSidebar () {
  return useMatches()
}
