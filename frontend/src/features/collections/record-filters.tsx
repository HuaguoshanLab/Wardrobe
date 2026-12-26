import { useEffect, useRef, useState } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { CalendarDays, ChevronDown, Heart, X } from 'lucide-react'
import { Sheet } from '../../components/ui/sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { getMonthWears, today, type Favorite } from './api'
import { RecordCalendar } from './calendar'
import { dateLabel, type useRecordLocation } from './record-location'

export function useWearMonth(month: string) {
  return useQuery({
    queryKey: ['wears', month],
    queryFn: () => getMonthWears(month),
    enabled: !!month,
    staleTime: 30_000,
  })
}

type Filters = ReturnType<typeof useRecordLocation>

function DatePicker({
  date,
  favorites,
  onSelect,
}: {
  date?: string
  favorites?: UseQueryResult<Favorite[]>
  onSelect: (date: string) => void
}) {
  // Browsing another month must not change the list or the date on a new wear.
  const [month, setMonth] = useState((date ?? today()).slice(0, 7))
  const wears = useWearMonth(month)
  const saved = favorites && new Set(favorites.data?.map((f) => f.revision_id))
  const retry = wears.isError ? wears.refetch : favorites?.isError ? favorites.refetch : undefined
  return (
    <RecordCalendar
      month={month}
      date={date}
      items={
        saved
          ? (wears.data ?? []).filter((wear) => saved.has(wear.revision_id))
          : (wears.data ?? [])
      }
      onlyFavorites={!!favorites}
      loading={wears.isPending || !!favorites?.isPending}
      retry={retry ? () => void retry() : undefined}
      onMonth={setMonth}
      onDate={onSelect}
    />
  )
}

export function RecordFilters({
  filters,
  favorites,
}: {
  filters: Filters
  favorites: UseQueryResult<Favorite[]>
}) {
  const { date, onlyFavorites, recordOn, toggleFavorites, setDate } = filters
  const [open, setOpen] = useState(false)
  const chosen = useRef<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open || !chosen.current) return
    const value = chosen.current
    chosen.current = null
    // The sheet owns a temporary browser history entry until its close POP completes.
    void waitForSheetCleanup().then(() => setDate(value))
  }, [open, setDate])
  return (
    <div className="record-filters" role="group" aria-label="筛选穿搭记录">
      {recordOn ? (
        <button
          className="record-backfill"
          aria-label={'结束补记，返回 ' + recordOn + ' 的穿着'}
          onClick={() => setDate(recordOn)}
        >
          补记 {dateLabel(recordOn)}
          <X size={16} aria-hidden="true" />
        </button>
      ) : (
        <div className="record-date-filter" data-active={!!date || undefined}>
          <Sheet
            title={onlyFavorites ? '收藏搭配的穿着日历' : '穿着日历'}
            open={open}
            onOpenChange={setOpen}
            trigger={
              <button ref={trigger} aria-label={date ? '穿着日历，当前 ' + date : '穿着日历'}>
                <CalendarDays size={18} aria-hidden="true" />
                {date ? dateLabel(date) : '穿着日历'}
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            }
          >
            <DatePicker
              favorites={onlyFavorites ? favorites : undefined}
              date={date}
              onSelect={(value) => {
                chosen.current = value
                setOpen(false)
              }}
            />
          </Sheet>
          {date && (
            <button
              className="record-clear-date"
              aria-label="清除穿着日期"
              onClick={() => {
                trigger.current?.focus()
                setDate()
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      <button className="record-favorites" aria-pressed={onlyFavorites} onClick={toggleFavorites}>
        <Heart size={17} fill={onlyFavorites ? 'currentColor' : 'none'} aria-hidden="true" />
        只看收藏
      </button>
    </div>
  )
}
