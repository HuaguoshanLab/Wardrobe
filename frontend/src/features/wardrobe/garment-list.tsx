import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { getGarments, type Garment } from './api'
import { GarmentImage } from './image'
import { garmentSummary } from './garment-summary'

export function useGarmentList(params: URLSearchParams) {
  return useInfiniteQuery({
    queryKey: ['garments', 'infinite', params.toString()],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const next = new URLSearchParams(params)
      if (pageParam) next.set('cursor', pageParam)
      return getGarments(next)
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  })
}

export function SelectCard({
  item,
  fields,
  selected,
  busy,
  toggle,
}: {
  item: Garment
  fields?: Record<string, Record<string, string>>
  selected: Garment[]
  busy: boolean
  toggle: (item: Garment) => void
}) {
  const summary = garmentSummary(item, fields)
  const checked = selected.some((g) => g.id === item.id)
  const ineligible = item.is_demo || item.ownership !== 'owned'
  return (
    <label className="garment-card wardrobe-select-card" data-selected={checked || undefined}>
      <input
        type="checkbox"
        aria-label={`选择：${summary.name}`}
        checked={checked}
        disabled={busy || (!checked && (ineligible || selected.length >= 20))}
        onChange={() => toggle(item)}
      />
      <span className="wardrobe-check" aria-hidden="true">
        {checked && <Check size={16} strokeWidth={3} />}
      </span>
      <GarmentImage key={item.image_url} retry={false} src={item.image_url} alt="" />
      <div>
        <h3>{summary.name}</h3>
        <div className="garment-meta">
          <p
            className={`availability ${summary.state === 'available' ? 'available' : 'unavailable'}`}
          >
            {summary.status}
          </p>
          {!!item.seasons.length && <span>{summary.seasons}</span>}
        </div>
      </div>
    </label>
  )
}
