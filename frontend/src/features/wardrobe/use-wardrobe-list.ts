import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'
import type { LocationSelection } from './locations/api'
import { useGarmentList } from './garment-list'
import { listFilters, resetExtraFilters, setFilter, setLocation } from './list-filters'

function useNameSearch(query: string, apply: (value: string) => void) {
  const [value, setValue] = useState(query)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(apply)
  latest.current = apply
  useEffect(() => {
    setValue(query)
    return () => clearTimeout(timer.current)
  }, [query])
  return {
    value,
    change(next: string) {
      setValue(next)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => latest.current(next.trim()), next ? 300 : 0)
    },
    clear() {
      clearTimeout(timer.current)
      setValue('')
    },
  }
}

export function useWardrobeList(selecting: boolean) {
  const location = useLocation()
  const showNewest = useNavigationType() === 'PUSH' && location.state?.showNewest === true
  const [search, setSearchParams] = useSearchParams()
  const searchParams = listFilters(search)
  const filters = Object.fromEntries(searchParams)
  const listRef = useRef<HTMLDivElement>(null)
  const positionKey = `wardrobe-scroll:${searchParams.toString()}`
  const positions = useRef<Record<string, number>>({})
  // 录入完成后第一次查看最新单品。从详情返回时仍恢复上次滚动位置。
  useLayoutEffect(() => {
    if (showNewest) sessionStorage.removeItem(positionKey)
  }, [positionKey, showNewest])
  useLayoutEffect(() => {
    const element = listRef.current
    if (!element) return
    element.scrollTop = Number(sessionStorage.getItem(positionKey) ?? 0)
    return () => {
      sessionStorage.setItem(
        positionKey,
        String(positions.current[positionKey] ?? element.scrollTop),
      )
    }
  }, [positionKey])
  const activeFilters = searchParams.size > 0
  const query = useGarmentList(searchParams)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  useLayoutEffect(() => {
    if (!query.isPlaceholderData && items.length && listRef.current) {
      listRef.current.scrollTop =
        positions.current[positionKey] ?? Number(sessionStorage.getItem(positionKey) ?? 0)
    }
  }, [positionKey, query.isPlaceholderData, items.length])
  const applyFilters = (updated: URLSearchParams) => {
    const next = listFilters(updated)
    sessionStorage.removeItem(`wardrobe-scroll:${next.toString()}`)
    positions.current[`wardrobe-scroll:${next.toString()}`] = 0
    if (listRef.current) listRef.current.scrollTop = 0
    setSearchParams(next, {
      replace: true,
      state: { selectClothes: selecting },
    })
  }
  const filter = (key: string, value: string) => applyFilters(setFilter(searchParams, key, value))

  const nameSearch = useNameSearch(filters.q ?? '', (value) => filter('q', value))
  return {
    nameSearch,
    query,
    items,
    activeFilters,
    listRef,
    filters,
    filter,
    onScroll: (top: number) => {
      positions.current[positionKey] = top
    },
    selectLocation: (value: LocationSelection | null) =>
      applyFilters(setLocation(searchParams, value)),
    resetExtra: () => applyFilters(resetExtraFilters(searchParams)),
    resetAll: () => {
      nameSearch.clear()
      applyFilters(new URLSearchParams())
    },
    search: searchParams.toString(),
  }
}
