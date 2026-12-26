import { useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { isPastDay, today } from './api'

const locationKey = 'wardrobe.records.location'

// The three old view URLs remain valid. A wear date and the favorite filter can now coexist.
export function recordFilters(params: URLSearchParams) {
  const view = params.get('view')
  const rawDate = params.get('date') ?? ''
  const rawMonth = params.get('month') ?? rawDate.slice(0, 7)
  const current = today()
  const month =
    /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) &&
    rawMonth >= '1900-01' &&
    rawMonth <= current.slice(0, 7)
      ? rawMonth
      : current.slice(0, 7)
  const date =
    view !== 'calendar'
      ? undefined
      : rawDate.startsWith(month + '-') && isPastDay(rawDate)
        ? rawDate
        : month === current.slice(0, 7)
          ? current
          : month + '-01'
  const backfill = params.get('record_on') ?? ''
  return {
    date,
    onlyFavorites: view === 'favorites' || (view === 'calendar' && params.get('favorites') === '1'),
    recordOn: !date && isPastDay(backfill) ? backfill : undefined,
  }
}

export function recordParams({ date, onlyFavorites, recordOn }: ReturnType<typeof recordFilters>) {
  const next = new URLSearchParams()
  next.set('view', date ? 'calendar' : onlyFavorites ? 'favorites' : 'history')
  if (date) {
    next.set('month', date.slice(0, 7))
    next.set('date', date)
    if (onlyFavorites) next.set('favorites', '1')
  } else if (recordOn) next.set('record_on', recordOn)
  return next
}

export function useRecordLocation() {
  const [search, setParams] = useSearchParams()
  // Explicit deep links must never inherit a previous backfill or favorite filter.
  const params = useMemo(
    () =>
      search.toString()
        ? search
        : new URLSearchParams(sessionStorage.getItem(locationKey) || 'view=history'),
    [search],
  )
  useEffect(() => {
    sessionStorage.setItem(locationKey, params.toString())
  }, [params])
  const filters = recordFilters(params)
  const change = (next: typeof filters) => setParams(recordParams(next), { replace: true })
  return {
    ...filters,
    returnTo: '/collections?' + params,
    scrollKey: 'wardrobe.records.scroll:' + params,
    setDate: (date?: string) => change({ ...filters, date, recordOn: undefined }),
    toggleFavorites: () => change({ ...filters, onlyFavorites: !filters.onlyFavorites }),
    afterWear: (day: string) => {
      if (!filters.recordOn && (!filters.date || day === filters.date)) return
      return '/collections?' + recordParams({ ...filters, date: day, recordOn: undefined })
    },
    backfillTo:
      '/collections?' + recordParams({ ...filters, recordOn: filters.date, date: undefined }),
  }
}

export function dateLabel(day: string) {
  const [year, month, date] = day.split('-')
  return (
    (year === today().slice(0, 4) ? '' : year + '年') + Number(month) + '月' + Number(date) + '日'
  )
}
