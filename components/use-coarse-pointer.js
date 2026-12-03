import { createMediaQueryHook } from './use-media-query'

const useMatches = createMediaQueryHook('(pointer: coarse)')

export default function useCoarsePointer () {
  return useMatches()
}
