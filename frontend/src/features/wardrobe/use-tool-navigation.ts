import { useCallback } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { wardrobeReturn as returnPath } from './return-context'

// The wardrobe keeps independent scroll positions for each filter URL.
export function useWardrobeReturn() {
  return returnPath(useLocation().state) ?? '/wardrobe'
}

export function useToolNavigation() {
  const wardrobeReturn = useWardrobeReturn()
  const [params, setSearchParams] = useSearchParams()
  const setParams = useCallback<typeof setSearchParams>(
    (next, options) => setSearchParams(next, { ...options, state: { wardrobeReturn } }),
    [setSearchParams, wardrobeReturn],
  )
  return { params, setParams, wardrobeReturn }
}
